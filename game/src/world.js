// Emberwick: the world's rules and state, with no drawing and no browser in it:
// the player, the resource nodes, the day/night cycle, weather, hunger, warmth and
// health, gathering, combat, structures and the job chain. step() advances one fixed
// step and returns what happened as bit flags, so the caller can react without the
// world knowing about screens or sound. All randomness flows from the seeded RNG,
// so the same seed and the same inputs replay exactly.

import { DAY, ENEMIES, JOBS, MEDALS, NODES, PLAYER, RAW_FOOD, RECIPES, RESOURCES, STEP, WORLD } from './config.js';
import { createRandom, forkRandom } from './random.js';
import { spawnInitialEnemies, updateEnemy, spawnNightEnemies } from './enemies.js';
import { applyCraft, applyUse, canCraft, checkJobs, checkMedals, startPlacement } from './crafting.js';

export const EVENT_HIT = 1;
export const EVENT_PICKUP = 2;
export const EVENT_CRAFT = 4;
export const EVENT_JOB = 8;
export const EVENT_ENEMY_DIE = 16;
export const EVENT_OVER = 32;
export const EVENT_EAT = 64;
export const EVENT_GATHER = 128;
export const EVENT_MEDAL = 256;
export const EVENT_DAWN = 512;
export const EVENT_NIGHT = 1024;

const TWO_PI = Math.PI * 2;

function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

/** The river runs north-south, meandering: its centre x at a given y. */
export function riverX(y) { return 1980 + Math.sin(y / 420) * 90; }
export const RIVER_HALF = 70;
export const HILLTOP = { x: 1280, y: 190, r: 130 };
export const HOLLOW = { x: 320, y: 1330, r: 250 };
export const CAMP = { x: 1280, y: 940 };

function inRiver(x, y) { return Math.abs(x - riverX(y)) < RIVER_HALF; }
function inHollow(x, y) { return dist(x, y, HOLLOW.x, HOLLOW.y) < HOLLOW.r; }
function onHilltop(x, y) { return dist(x, y, HILLTOP.x, HILLTOP.y) < HILLTOP.r; }

export function createWorld(seed, mode = 'story') {
  const random = createRandom(seed);
  const gen = forkRandom(random);

  // ---- terrain decoration: deterministic scatter, drawn but never simulated ----
  const decor = [];
  const decorKinds = ['pine', 'pine', 'pine', 'bush', 'flower', 'rock', 'grass'];
  for (let i = 0; i < 520; i += 1) {
    const x = 60 + gen() * (WORLD.width - 120);
    const y = 60 + gen() * (WORLD.height - 120);
    if (inRiver(x, y) || onHilltop(x, y) || dist(x, y, CAMP.x, CAMP.y) < 120) continue;
    const kind = decorKinds[Math.floor(gen() * decorKinds.length)];
    decor.push({ kind, x, y, s: 0.7 + gen() * 0.7, hue: gen() });
  }

  // ---- resource nodes ----
  const nodes = [];
  function scatter(kind, count, area) {
    let placed = 0;
    let tries = 0;
    while (placed < count && tries < count * 40) {
      tries += 1;
      const x = area.x + (gen() * 2 - 1) * area.rx;
      const y = area.y + (gen() * 2 - 1) * area.ry;
      if (x < 50 || x > WORLD.width - 50 || y < 50 || y > WORLD.height - 50) continue;
      if (inRiver(x, y) || onHilltop(x, y)) continue;
      if (dist(x, y, CAMP.x, CAMP.y) < 130) continue;
      if (NODES[kind].hollowOnly && !inHollow(x, y)) continue;
      if (!NODES[kind].hollowOnly && inHollow(x, y) && kind !== 'glowshroom') continue;
      let ok = true;
      for (const n of nodes) if (dist(x, y, n.x, n.y) < 70) { ok = false; break; }
      if (!ok) continue;
      nodes.push({ kind, x, y, hp: NODES[kind].hp, maxHp: NODES[kind].hp, amount: NODES[kind].yield, regrow: 0 });
      placed += 1;
    }
  }
  const whole = { x: WORLD.width / 2, y: WORLD.height / 2, rx: 1200, ry: 740 };
  scatter('tree', 46, whole);
  scatter('ironwood', 8, { x: 700, y: 320, rx: 320, ry: 220 });
  scatter('rock', 26, whole);
  scatter('ironvein', 10, { x: 620, y: 620, rx: 420, ry: 300 });
  scatter('bush', 22, whole);
  scatter('shroom', 18, whole);
  scatter('flintrock', 12, whole);
  scatter('herbplant', 14, whole);
  scatter('flax', 18, whole);
  scatter('glowshroom', 10, { x: HOLLOW.x, y: HOLLOW.y, rx: 200, ry: 180 });

  const state = {
    seed, mode, tick: 0,
    time: 20, // seconds into the day cycle; day starts at 20 s in
    day: 1,
    weather: 'clear', weatherTimer: 40 + gen() * 40,
    player: {
      x: CAMP.x, y: CAMP.y, facing: -Math.PI / 2, aimX: CAMP.x, aimY: CAMP.y - 100,
      hp: PLAYER.maxHealth, hunger: 85, warmth: 90,
      tool: 'hands', tools: ['hands'],
      inv: { wood: 0, stone: 0, fiber: 4, berry: 3, mushroom: 0, flint: 0, iron: 0, herb: 0, meat: 0, fish: 0, glowcap: 0 },
      consumables: { bandage: 0, roastHare: 0, roastFish: 0, stew: 0, herbalTea: 0 },
      snares: 0, beaconKit: false,
      attackCd: 0, attackAnim: 0, gatherTarget: null, gatherProgress: 0,
      fishing: 0, frozen: 0, hurtFlash: 0, invuln: 0, moving: false, sprinting: false,
    },
    nodes, decor,
    enemies: [],
    structures: [],
    particles: [],
    jobs: { index: 0, progress: 0 },
    counters: {
      gathered: 0, woodGathered: 0, stoneGathered: 0, ironMined: 0, glowcapGathered: 0,
      eaten: 0, cooked: 0, crafted: 0, kills: 0, hares: 0, walls: 0, nights: 0,
      damageTakenTonight: 0, ironTools: 0, fishCaught: 0, mealsCooked: 0,
    },
    medals: [],
    placement: null, // {recipeId} while choosing where a structure goes
    over: null, overReason: '',
    message: '', messageTimer: 0,
    best: 0,
  };

  spawnInitialEnemies(state, random);

  function say(text, seconds = 3) {
    state.message = text;
    state.messageTimer = seconds;
  }

  function addParticles(x, y, kind, count, color) {
    for (let i = 0; i < count; i += 1) {
      state.particles.push({
        x, y, kind, color,
        vx: (Math.random() - 0.5) * 90, vy: -30 - Math.random() * 70,
        life: 0.5 + Math.random() * 0.5, max: 1,
      });
    }
    if (state.particles.length > 220) state.particles.splice(0, state.particles.length - 220);
  }

  function isNight() { return state.time >= DAY.daySeconds; }
  function dayProgress() { return state.time / (DAY.daySeconds + DAY.nightSeconds); }
  function nearFire(x, y) {
    for (const s of state.structures) {
      if ((s.kind === 'campfire' || s.kind === 'hearth') && dist(x, y, s.x, s.y) < (s.kind === 'hearth' ? 220 : 160)) return s;
    }
    return null;
  }
  function hasTool(id) { return state.player.tools.includes(id); }
  function toolDamage() {
    const t = state.player.tool;
    if (t === 'ironSpear') return 28;
    if (t === 'stoneSpear') return 14;
    if (t === 'ironAxe') return 16;
    if (t === 'stoneAxe') return 10;
    if (t === 'torch') return 8;
    return 6;
  }
  function gatherSpeed() {
    const t = state.player.tool;
    if (t === 'ironAxe') return 3;
    if (t === 'stoneAxe') return 2;
    return 1;
  }

  function nearestNode(x, y, maxDist) {
    let bestNode = null;
    let bestD = maxDist;
    for (const n of state.nodes) {
      if (n.hp <= 0) continue;
      const d = dist(x, y, n.x, n.y);
      if (d < bestD) { bestD = d; bestNode = n; }
    }
    return bestNode;
  }

  function gatherTick(node, dt) {
    const def = NODES[node.kind];
    if (def.needs && !hasTool(def.needs)) {
      say(`Needs a ${def.needs === 'stoneAxe' ? 'Stone Axe' : 'Stone Pickaxe'} — craft one first (C).`);
      state.player.gatherTarget = null;
      return 0;
    }
    state.player.gatherProgress += dt * gatherSpeed();
    if (state.player.gatherProgress >= PLAYER.gatherTime) {
      state.player.gatherProgress = 0;
      node.hp -= 1;
      const res = def.gives;
      state.player.inv[res] = (state.player.inv[res] || 0) + 1;
      state.counters.gathered += 1;
      if (res === 'wood') state.counters.woodGathered += 1;
      if (res === 'stone') state.counters.stoneGathered += 1;
      if (res === 'iron') state.counters.ironMined += 1;
      if (res === 'glowcap') state.counters.glowcapGathered += 1;
      addParticles(node.x, node.y - 10, 'gather', 6, def.color);
      if (node.hp <= 0) {
        node.regrow = def.regrow;
        state.player.gatherTarget = null;
      }
      return EVENT_GATHER | EVENT_PICKUP;
    }
    return 0;
  }

  function attackTick(input) {
    const p = state.player;
    if (p.attackCd > 0) return 0;
    p.attackCd = PLAYER.attackCooldown;
    p.attackAnim = 0.25;
    const ax = p.aimX - p.x;
    const ay = p.aimY - p.y;
    const aimAngle = Math.atan2(ay, ax);
    p.facing = aimAngle;
    let events = 0;
    const range = PLAYER.attackRange + (p.tool === 'stoneSpear' || p.tool === 'ironSpear' ? 26 : 0);
    for (const e of state.enemies) {
      const d = dist(p.x, p.y, e.x, e.y);
      if (d > range + 20) continue;
      const ang = Math.atan2(e.y - p.y, e.x - p.x);
      let diff = Math.abs(ang - aimAngle);
      if (diff > Math.PI) diff = TWO_PI - diff;
      if (diff < PLAYER.attackArc / 2 + 0.3) {
        e.hp -= toolDamage();
        e.flash = 0.15;
        e.aggro = true;
        addParticles(e.x, e.y, 'hit', 8, '#e5534b');
        events |= EVENT_HIT;
        if (e.hp <= 0) {
          state.counters.kills += 1;
          const loot = ENEMIES[e.type].loot;
          for (const [res, n] of Object.entries(loot)) state.player.inv[res] = (state.player.inv[res] || 0) + n;
          addParticles(e.x, e.y, 'die', 16, ENEMIES[e.type].color);
          events |= EVENT_ENEMY_DIE;
        }
      }
    }
    // Chop a node in the swing's arc too (axes hit trees and rocks).
    const node = nearestNode(p.x + Math.cos(aimAngle) * 50, p.y + Math.sin(aimAngle) * 50, 70);
    if (node && (p.tool === 'stoneAxe' || p.tool === 'ironAxe' || p.tool === 'hands')) {
      const def = NODES[node.kind];
      if (!def.needs || hasTool(def.needs)) {
        node.hp -= 1;
        const res = def.gives;
        state.player.inv[res] = (state.player.inv[res] || 0) + 1;
        state.counters.gathered += 1;
        if (res === 'wood') state.counters.woodGathered += 1;
        if (res === 'iron') state.counters.ironMined += 1;
        addParticles(node.x, node.y - 10, 'gather', 6, def.color);
        if (node.hp <= 0) node.regrow = def.regrow;
        events |= EVENT_GATHER | EVENT_PICKUP;
      }
    }
    return events;
  }

  function eatRaw(res) {
    const p = state.player;
    if ((p.inv[res] || 0) <= 0) return false;
    p.inv[res] -= 1;
    p.hunger = clamp(p.hunger + RAW_FOOD[res], 0, 100);
    p.hp = clamp(p.hp + 2, 0, PLAYER.maxHealth);
    state.counters.eaten += 1;
    addParticles(p.x, p.y - 14, 'eat', 5, '#7fbf6a');
    return true;
  }

  function damagePlayer(amount, source, enemyHit = false) {
    const p = state.player;
    if (p.hp <= 0) return EVENT_OVER;
    // A short invulnerability window after a creature's hit: a swarm cannot
    // land five bites in the same instant.
    if (enemyHit && p.invuln > 0) return 0;
    if (enemyHit) p.invuln = 0.6;
    p.hp = Math.max(0, p.hp - amount);
    p.hurtFlash = 0.3;
    state.counters.damageTakenTonight += isNight() ? amount : 0;
    if (p.hp <= 0) {
      state.over = 'lose';
      state.overReason = source;
      return EVENT_OVER;
    }
    return EVENT_HIT;
  }

  function step(dt, input) {
    const p = state.player;
    let events = 0;
    state.tick += 1;

    if (state.over) return events;

    // ---- clock, weather, day/night edges ----
    const wasNight = isNight();
    state.time += dt;
    const cycle = DAY.daySeconds + DAY.nightSeconds;
    if (state.time >= cycle) {
      state.time -= cycle;
      state.day += 1;
      state.counters.nights += 1;
      events |= EVENT_DAWN;
      if (state.mode === 'story' && state.day === 2) { /* first night survived */ }
      // Overnight: snares may catch a hare; the night's creatures melt away.
      for (const s of state.structures) {
        if (s.kind === 'snare' && !s.full && random() < 0.6) { s.full = true; }
      }
      for (let i = state.enemies.length - 1; i >= 0; i -= 1) {
        if (state.enemies[i].nightSpawn) state.enemies.splice(i, 1);
      }
      // Untouched-night medal: no damage taken during the night just ended.
      if (state.day > 1 && state.counters.damageTakenTonight === 0) {
        state.counters.cleanNight = true;
      }
      state.counters.damageTakenTonight = 0;
    }
    if (!wasNight && isNight()) {
      events |= EVENT_NIGHT;
      spawnNightEnemies(state, random);
    }
    state.weatherTimer -= dt;
    if (state.weatherTimer <= 0) {
      state.weatherTimer = 50 + random() * 60;
      const roll = random();
      state.weather = roll < 0.55 ? 'clear' : roll < 0.75 ? 'rain' : roll < 0.9 ? 'ashfall' : 'wind';
    }

    // ---- UI events queued for this tick (craft, use, place, eat) ----
    for (const ev of input.ui || []) {
      if (ev.type === 'craft') {
        const r = applyCraft(state, ev.recipeId);
        if (r.ok) events |= EVENT_CRAFT;
        else if (r.message) say(r.message);
      } else if (ev.type === 'use') {
        const r = applyUse(state, ev.slot);
        if (r.ok) events |= EVENT_EAT;
        else if (r.message) say(r.message);
      } else if (ev.type === 'eat') {
        if (eatRaw(ev.res)) events |= EVENT_EAT;
      } else if (ev.type === 'place') {
        const r = startPlacement(state, ev.recipeId);
        if (!r.ok && r.message) say(r.message);
      } else if (ev.type === 'tool') {
        cycleTool();
      }
    }

    // ---- movement ----
    const speed = PLAYER.speed * (input.sprint && p.hunger > 10 ? 1.35 : 1) * (p.frozen > 0 ? 0 : 1);
    const mx = input.mx || 0;
    const my = input.my || 0;
    p.moving = mx !== 0 || my !== 0;
    p.sprinting = !!input.sprint && p.moving;
    if (p.frozen > 0) p.frozen -= dt;
    let nx = p.x + mx * speed * dt;
    let ny = p.y + my * speed * dt;
    nx = clamp(nx, 24, WORLD.width - 24);
    ny = clamp(ny, 24, WORLD.height - 24);
    if (!inRiver(nx, p.y)) p.x = nx;
    if (!inRiver(p.x, ny)) p.y = ny;
    // Walls and structures block the player softly.
    for (const s of state.structures) {
      if ((s.kind === 'wall' || s.kind === 'palisade') && dist(p.x, p.y, s.x, s.y) < 34) {
        const push = 34 - dist(p.x, p.y, s.x, s.y);
        const a = Math.atan2(p.y - s.y, p.x - s.x);
        p.x += Math.cos(a) * push;
        p.y += Math.sin(a) * push;
      }
    }
    if (input.aimX !== undefined) { p.aimX = input.aimX; p.aimY = input.aimY; }
    if (p.moving) p.facing = Math.atan2(my, mx);
    if (p.attackCd > 0) p.attackCd -= dt;
    if (p.attackAnim > 0) p.attackAnim -= dt;
    if (p.hurtFlash > 0) p.hurtFlash -= dt;
    if (p.invuln > 0) p.invuln -= dt;
    if (state.messageTimer > 0) state.messageTimer -= dt;

    // ---- attack ----
    if (input.actions & 1) events |= attackTick(input);

    // ---- gathering: E near a node starts a channel; moving cancels it ----
    const node = nearestNode(p.x, p.y, PLAYER.gatherRange);
    if (input.actions & 2) {
      if (state.placement) {
        // E confirms placement.
        placeStructure();
      } else if (node) {
        // Start (or keep) gathering the nearest node. Re-pressing E on the
        // same node must not reset the progress already made on it.
        if (state.player.gatherTarget !== node) {
          state.player.gatherTarget = node;
          state.player.gatherProgress = 0;
        }
      } else if (inRiver(p.x + 40, p.y) || inRiver(p.x - 40, p.y) || inRiver(p.x, p.y + 40) || inRiver(p.x, p.y - 40)) {
        if (hasTool('fishingRod')) state.player.fishing = 2.5;
        else say('The river is full of fish. A Fishing Rod would help.');
      } else {
        // Interact with structures: collect a full snare, light the beacon, upgrade fire.
        const snare = state.structures.find((s) => s.kind === 'snare' && s.full && dist(p.x, p.y, s.x, s.y) < 70);
        if (snare) {
          snare.full = false;
          state.player.inv.meat = (state.player.inv.meat || 0) + 2;
          state.counters.hares += 1;
          state.counters.gathered += 2;
          events |= EVENT_PICKUP;
          say('A hare! +2 Meat from the snare.');
        } else if (onHilltop(p.x, p.y) && state.player.beaconKit) {
          state.over = 'win';
          state.overReason = 'The Great Beacon burns. Ships will see it. You are saved.';
          events |= EVENT_OVER;
        } else if (onHilltop(p.x, p.y)) {
          say('The Great Beacon stands cold. It needs the Beacon Kit (craft it with C).');
        } else if (state.player.snares > 0) {
          // A snare in the pack: set it here, on open ground. This comes before
          // the campfire message, or a snare could never be set near your fire.
          state.player.snares -= 1;
          state.structures.push({ kind: 'snare', x: p.x + 30, y: p.y + 20, full: false });
          say('Snare set. Check it after dark — hares come out at night.');
          events |= EVENT_PICKUP;
        } else if (nearFire(p.x, p.y)) {
          say('The fire crackles. Cook with C while you stand by it.');
        }
      }
    }
    if (state.player.gatherTarget) {
      const t = state.player.gatherTarget;
      if (t.hp <= 0 || dist(p.x, p.y, t.x, t.y) > PLAYER.gatherRange + 10 || p.moving) {
        state.player.gatherTarget = null;
        state.player.gatherProgress = 0;
      } else {
        events |= gatherTick(t, dt);
      }
    }
    if (state.player.fishing > 0) {
      state.player.fishing -= dt;
      if (p.moving) state.player.fishing = 0;
      else if (state.player.fishing <= 0) {
        state.player.inv.fish = (state.player.inv.fish || 0) + 1;
        state.counters.fishCaught += 1;
        state.counters.gathered += 1;
        events |= EVENT_PICKUP;
        say('Caught a fish! Cook it at a fire.');
      }
    }

    // ---- placement ghost follows the player; Esc cancels (handled by caller) ----
    // (placement is confirmed with E above)

    // ---- meters: hunger, warmth, health ----
    p.hunger = clamp(p.hunger - PLAYER.hungerDrain * dt * (p.sprinting ? 1.5 : 1), 0, 100);
    let warmthDrain = isNight() ? PLAYER.warmthDrainNight : PLAYER.warmthDrainDay;
    if (state.weather === 'rain') warmthDrain += PLAYER.warmthDrainRain;
    if (nearFire(p.x, p.y)) {
      p.warmth = clamp(p.warmth + 14 * dt, 0, 100);
    } else {
      const hasLight = hasTool('torch') || hasTool('lantern');
      p.warmth = clamp(p.warmth - warmthDrain * dt * (hasLight ? 0.55 : 1), 0, 100);
    }
    if (p.hunger <= 0) events |= damagePlayer(PLAYER.starveDamage * dt, 'Hunger took you. The Vale is quiet again.');
    if (p.warmth <= 0) events |= damagePlayer(PLAYER.freezeDamage * dt, 'The cold took you. The lantern gutters out.');
    if (p.hunger > 50 && p.warmth > 50 && p.hp > 0) {
      p.hp = clamp(p.hp + PLAYER.healthRegen * dt, 0, PLAYER.maxHealth);
    }

    // ---- nodes regrow ----
    for (const n of state.nodes) {
      if (n.hp <= 0) {
        n.regrow -= dt;
        if (n.regrow <= 0) { n.hp = n.maxHp; }
      }
    }

    // ---- enemies ----
    for (let i = state.enemies.length - 1; i >= 0; i -= 1) {
      const e = state.enemies[i];
      const ev = updateEnemy(state, e, dt, random);
      events |= ev;
      if (e.hp <= 0) {
        state.enemies.splice(i, 1);
        continue;
      }
      // Enemy touches the player: its attack.
      if (e.attackCd <= 0 && dist(p.x, p.y, e.x, e.y) < 30) {
        e.attackCd = 1.1;
        events |= damagePlayer(ENEMIES[e.type].damage, `A ${ENEMIES[e.type].name} got you.`, true);
      }
      if (e.attackCd > 0) e.attackCd -= dt;
    }

    // ---- structures: snares tick, fires burn down slowly ----
    for (const s of state.structures) {
      if (s.kind === 'campfire' || s.kind === 'hearth') {
        s.fuel -= dt;
        if (s.fuel <= 0) {
          // The fire dies; it can be rekindled with 2 wood (E by the fire).
          s.lit = false;
        }
      }
    }

    // ---- particles ----
    for (let i = state.particles.length - 1; i >= 0; i -= 1) {
      const pt = state.particles[i];
      pt.life -= dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      if (pt.life <= 0) state.particles.splice(i, 1);
    }

    // ---- jobs and medals ----
    const jobDone = checkJobs(state);
    if (jobDone) events |= EVENT_JOB;
    const newMedals = checkMedals(state);
    if (newMedals.length > 0) events |= EVENT_MEDAL;

    return events;
  }

  function cycleTool() {
    const tools = state.player.tools;
    if (tools.length <= 1) return;
    const idx = tools.indexOf(state.player.tool);
    state.player.tool = tools[(idx + 1) % tools.length];
    say(`Equipped ${toolName(state.player.tool)}.`);
  }

  function toolName(id) {
    if (id === 'hands') return 'Bare Hands';
    const r = RECIPES.find((x) => x.id === id);
    return r ? r.name : id;
  }

  function placeStructure() {
    const p = state.player;
    const placement = state.placement;
    if (!placement) return;
    const recipe = RECIPES.find((r) => r.id === placement.recipeId);
    state.placement = null;
    if (!recipe) return;
    if (recipe.id === 'hearth') {
      const fire = nearFire(p.x, p.y);
      if (!fire || fire.kind !== 'campfire') { say('A Hearth upgrades a Campfire — stand by yours.'); return; }
      fire.kind = 'hearth';
      fire.fuel = 300;
      state.counters.crafted += 1;
      say('Your campfire is now a Stone Hearth.');
      return;
    }
    if (recipe.id === 'snare') {
      if (state.player.snares <= 0) return;
      state.player.snares -= 1;
      state.structures.push({ kind: 'snare', x: p.x + 30, y: p.y + 20, full: false });
      say('Snare set. Check it after dark — hares come out at night.');
      return;
    }
    if (recipe.id === 'campfire') {
      state.structures.push({ kind: 'campfire', x: p.x + 40, y: p.y, fuel: 240, lit: true });
      say('Campfire lit. Warmth and cooking, right here.');
      return;
    }
    // walls
    state.structures.push({ kind: recipe.id, x: p.x + 44, y: p.y, hp: recipe.id === 'palisade' ? 200 : 80, maxHp: recipe.id === 'palisade' ? 200 : 80 });
    state.counters.walls += 1;
    say(`${recipe.name} raised.`);
  }

  function serialize() {
    return JSON.stringify({
      seed, mode: state.mode, day: state.day, time: state.time, weather: state.weather,
      player: state.player,
      nodes: state.nodes.map((n) => ({ kind: n.kind, x: n.x, y: n.y, hp: n.hp, regrow: n.regrow })),
      structures: state.structures,
      jobs: state.jobs, counters: state.counters, medals: state.medals,
    });
  }

  function restore(data) {
    try {
      const d = JSON.parse(data);
      state.day = d.day; state.time = d.time; state.weather = d.weather || 'clear';
      Object.assign(state.player, d.player);
      if (typeof state.player.invuln !== 'number') state.player.invuln = 0;
      if (typeof state.player.frozen !== 'number') state.player.frozen = 0;
      for (let i = 0; i < state.nodes.length && i < d.nodes.length; i += 1) {
        state.nodes[i].hp = d.nodes[i].hp;
        state.nodes[i].regrow = d.nodes[i].regrow;
      }
      state.structures = d.structures || [];
      state.jobs = d.jobs || { index: 0, progress: 0 };
      state.counters = d.counters || state.counters;
      state.medals = d.medals || [];
      state.enemies = [];
      state.over = null;
      spawnInitialEnemies(state, random);
      return true;
    } catch {
      return false;
    }
  }

  return {
    state, step, say, isNight, dayProgress, nearFire, hasTool, toolDamage,
    eatRaw, damagePlayer, cycleTool, placeStructure, serialize, restore,
    riverX, inRiver, inHollow, onHilltop,
  };
}
