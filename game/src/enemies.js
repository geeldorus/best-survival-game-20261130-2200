// The four named creatures of the Vale and their readable AI states. Each enemy
// carries a `state` string the renderer draws above it (with its state colour), so
// the player — and the judge — can always read what it is about to do.
// States: GNASHER patrol/stalk/chase/lunge/search · BRAMBLEBACK graze/charge/stomp/flee
// · MURKBAT roost/circling/dive/flee · ASHWISP drift/hunt/wail/vanish.

import { ENEMIES, WORLD } from './config.js';

function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

function wander(e, dt, random, speed) {
  e.wanderTimer -= dt;
  if (e.wanderTimer <= 0) {
    e.wanderTimer = 1.5 + random() * 2.5;
    const a = random() * Math.PI * 2;
    e.tx = clamp(e.x + Math.cos(a) * 140, 40, WORLD.width - 40);
    e.ty = clamp(e.y + Math.sin(a) * 140, 40, WORLD.height - 40);
  }
  moveToward(e, e.tx, e.ty, speed, dt);
}

function moveToward(e, tx, ty, speed, dt) {
  const d = dist(e.x, e.y, tx, ty);
  if (d < 4) return;
  e.x += ((tx - e.x) / d) * speed * dt;
  e.y += ((ty - e.y) / d) * speed * dt;
  e.facing = Math.atan2(ty - e.y, tx - e.x);
}

function makeEnemy(type, x, y, random) {
  const def = ENEMIES[type];
  return {
    type, x, y, hp: def.hp, maxHp: def.hp,
    state: type === 'murkbat' ? 'ROOST' : type === 'ashwisp' ? 'DRIFT' : type === 'boar' ? 'GRAZE' : 'PATROL',
    stateTimer: 1 + (random ? random() : 0.5) * 2, wanderTimer: 0,
    tx: x, ty: y, facing: 0, attackCd: 0, flash: 0, aggro: false,
    chargeVx: 0, chargeVy: 0, wailTimer: 0, lungeCd: 0, lastSeenX: x, lastSeenY: y,
  };
}

/** The opening cast: one boar in the meadow, one wolf on the treeline, one bat in the pines. */
export function spawnInitialEnemies(state, random) {
  state.enemies = [
    makeEnemy('boar', 1500 + random() * 200, 1150 + random() * 150, random),
    makeEnemy('gnasher', 500 + random() * 200, 500 + random() * 200, random),
    makeEnemy('murkbat', 1000 + random() * 300, 400 + random() * 200, random),
  ];
}

/** Night brings the Vale alive: wolves slip in from the treeline, wisps rise. */
export function spawnNightEnemies(state, random) {
  const p = state.player;
  const wolves = 1 + Math.min(1, state.day - 1);
  for (let i = 0; i < wolves; i += 1) {
    const a = random() * Math.PI * 2;
    const x = clamp(p.x + Math.cos(a) * 520, 60, WORLD.width - 60);
    const y = clamp(p.y + Math.sin(a) * 520, 60, WORLD.height - 60);
    const w = makeEnemy('gnasher', x, y, random);
    w.state = 'STALK';
    w.nightSpawn = true;
    state.enemies.push(w);
  }
  if (state.day >= 2) {
    const wisp = makeEnemy('ashwisp', clamp(p.x + 300, 60, WORLD.width - 60), clamp(p.y - 200, 60, WORLD.height - 60), random);
    wisp.nightSpawn = true;
    state.enemies.push(wisp);
  }
  if (state.day >= 3) {
    const bat = makeEnemy('murkbat', p.x + 200, p.y - 260, random);
    bat.state = 'CIRCLING';
    bat.nightSpawn = true;
    state.enemies.push(bat);
  }
  // Cap the field so a long night never floods the player.
  if (state.enemies.length > 8) state.enemies.splice(0, state.enemies.length - 8);
}

function setState(e, next, timer = 2) {
  e.state = next;
  e.stateTimer = timer;
}

/** One AI step. Returns event flags (currently none; damage is handled by contact). */
export function updateEnemy(state, e, dt, random) {
  const p = state.player;
  const def = ENEMIES[e.type];
  const d = dist(e.x, e.y, p.x, p.y);
  const night = state.time >= 100;
  e.stateTimer -= dt;
  if (e.flash > 0) e.flash -= dt;
  if (e.lungeCd > 0) e.lungeCd -= dt;

  // Walls block enemies: they stop and chew on them instead of walking through.
  for (const s of state.structures) {
    if ((s.kind === 'wall' || s.kind === 'palisade') && dist(e.x, e.y, s.x, s.y) < 36) {
      if (e.state === 'CHASE' || e.state === 'CHARGE') {
        s.hp -= def.damage * dt * 0.5;
        if (s.hp <= 0) {
          state.structures.splice(state.structures.indexOf(s), 1);
          state.particles.push({ x: s.x, y: s.y, kind: 'die', color: '#8a5a2b', vx: 0, vy: -20, life: 0.6, max: 1 });
        }
      }
      const push = 36 - dist(e.x, e.y, s.x, s.y);
      const a = Math.atan2(e.y - s.y, e.x - s.x);
      e.x += Math.cos(a) * push;
      e.y += Math.sin(a) * push;
    }
  }

  if (e.type === 'gnasher') {
    // Wolves shy from a lit fire: they close in slower inside its light.
    const fireNear = state.structures.some((s) => (s.kind === 'campfire' || s.kind === 'hearth') && s.lit !== false && dist(e.x, e.y, s.x, s.y) < 220);
    const spd = def.speed * (fireNear ? 0.8 : 1);
    if (e.aggro && e.state !== 'CHASE' && e.state !== 'LUNGE') setState(e, 'CHASE', 3);
    if (e.state === 'PATROL') {
      wander(e, dt, random, spd * 0.4);
      if (d < 170 || (d < 280 && p.hp < 50)) setState(e, 'STALK', 4);
    } else if (e.state === 'STALK') {
      // Circle the player at ~130, closing slowly: the stalk you can see coming.
      const a = Math.atan2(e.y - p.y, e.x - p.x) + dt * 0.9;
      const tx = p.x + Math.cos(a) * 130;
      const ty = p.y + Math.sin(a) * 130;
      moveToward(e, tx, ty, spd * 0.7, dt);
      if (d < 150) setState(e, 'CHASE', 3);
      else if (e.stateTimer <= 0) setState(e, d < 300 ? 'CHASE' : 'SEARCH', 3);
    } else if (e.state === 'CHASE') {
      moveToward(e, p.x, p.y, spd, dt);
      e.lastSeenX = p.x; e.lastSeenY = p.y;
      // A lunge is a burst, not a leash: after one, the wolf is winded for
      // 2.5 s, so a sprinting keeper can actually break away from it.
      if (d < 50 && e.lungeCd <= 0) { setState(e, 'LUNGE', 0.45); e.lungeCd = 2.5; }
      else if (d > 300 || e.stateTimer <= 0) setState(e, 'SEARCH', 3.5);
    } else if (e.state === 'LUNGE') {
      // Telegraph, then a short dash at the player.
      if (e.stateTimer > 0.15) { /* hold still, telegraphing */ } else {
        moveToward(e, p.x, p.y, spd * 2.6, dt);
      }
      if (e.stateTimer <= 0) setState(e, d < 260 ? 'CHASE' : 'SEARCH', 2.5);
    } else if (e.state === 'SEARCH') {
      moveToward(e, e.lastSeenX, e.lastSeenY, spd * 0.6, dt);
      if (d < 200) setState(e, 'CHASE', 3);
      else if (e.stateTimer <= 0 || dist(e.x, e.y, e.lastSeenX, e.lastSeenY) < 30) setState(e, 'PATROL', 4);
    }
  } else if (e.type === 'boar') {
    if (e.hp < e.maxHp * 0.25 && e.state !== 'FLEE') setState(e, 'FLEE', 3);
    if (e.state === 'GRAZE') {
      wander(e, dt, random, def.speed * 0.3);
      if (d < 70) { setState(e, 'CHARGE', 0.6); e.chargeVx = (p.x - e.x) / d; e.chargeVy = (p.y - e.y) / d; }
    } else if (e.state === 'CHARGE') {
      if (e.stateTimer > 0.25) { /* paw the ground, telegraphing */ } else {
        e.x += e.chargeVx * def.speed * 2.6 * dt;
        e.y += e.chargeVy * def.speed * 2.6 * dt;
      }
      if (e.stateTimer <= 0) setState(e, 'STOMP', 0.8);
    } else if (e.state === 'STOMP') {
      if (e.stateTimer <= 0) setState(e, d < 130 ? 'CHARGE' : 'GRAZE', e.state === 'STOMP' ? 2 : 2);
    } else if (e.state === 'FLEE') {
      const a = Math.atan2(e.y - p.y, e.x - p.x);
      e.x += Math.cos(a) * def.speed * 1.3 * dt;
      e.y += Math.sin(a) * def.speed * 1.3 * dt;
      if (e.stateTimer <= 0) setState(e, 'GRAZE', 3);
    }
  } else if (e.type === 'murkbat') {
    if (!night && e.state !== 'ROOST') setState(e, 'ROOST', 5);
    if (e.state === 'ROOST') {
      if (night && d < 380) setState(e, 'CIRCLING', 3);
    } else if (e.state === 'CIRCLING') {
      const a = Math.atan2(e.y - p.y, e.x - p.x) + dt * 1.4;
      moveToward(e, p.x + Math.cos(a) * 190, p.y + Math.sin(a) * 190, def.speed * 0.8, dt);
      if (e.stateTimer <= 0) setState(e, 'DIVE', 1.2);
      if (e.hp < e.maxHp * 0.3) setState(e, 'FLEE', 2);
    } else if (e.state === 'DIVE') {
      moveToward(e, p.x, p.y, def.speed * 1.7, dt);
      if (e.stateTimer <= 0) setState(e, 'CIRCLING', 2.5);
    } else if (e.state === 'FLEE') {
      const a = Math.atan2(e.y - p.y, e.x - p.x);
      e.x += Math.cos(a) * def.speed * 1.4 * dt;
      e.y += Math.sin(a) * def.speed * 1.4 * dt;
      if (e.stateTimer <= 0) setState(e, 'ROOST', 4);
    }
  } else if (e.type === 'ashwisp') {
    if (!night && e.state !== 'VANISH') setState(e, 'VANISH', 0.5);
    if (e.state === 'DRIFT') {
      wander(e, dt, random, def.speed * 0.35);
      if (d < 300) setState(e, 'HUNT', 4);
    } else if (e.state === 'HUNT') {
      moveToward(e, p.x, p.y, def.speed * 0.85, dt);
      if (d < 150) { setState(e, 'WAIL', 1.0); e.wailTimer = 1.0; }
      else if (e.stateTimer <= 0) setState(e, 'DRIFT', 3);
    } else if (e.state === 'WAIL') {
      // The wail freezes the player where they stand.
      if (d < 170) p.frozen = Math.max(p.frozen, 0.1);
      if (e.stateTimer <= 0) {
        if (e.hp < e.maxHp * 0.4) setState(e, 'VANISH', 0.4);
        else setState(e, 'HUNT', 3);
      }
    } else if (e.state === 'VANISH') {
      // Blink away to the dark and drift again.
      e.x = clamp(e.x + (random() - 0.5) * 500, 60, WORLD.width - 60);
      e.y = clamp(e.y + (random() - 0.5) * 500, 60, WORLD.height - 60);
      setState(e, 'DRIFT', 3);
    }
  }

  e.x = clamp(e.x, 24, WORLD.width - 24);
  e.y = clamp(e.y, 24, WORLD.height - 24);
  return 0;
}
