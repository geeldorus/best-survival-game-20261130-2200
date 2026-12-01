// The screenshot scenes behind ?shot=cover|night|craft|dawn. Each one plays the real
// rules forward from a fresh world, steered by a goal-driven autopilot (gather what
// the next job needs, craft when affordable, fight what comes close, stand by the
// fire at night), so every frame is what a real game looks like and the same seed
// always gives the same frame. The autopilot is also the play-test driver: main.js
// runs it live with ?auto=1, and a Node harness can run it to a win or a loss.

import { DAY, NODES, RECIPES, STEP, WORLD } from './config.js';
import { riverX, RIVER_HALF } from './world.js';
import { canCraft } from './crafting.js';

function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }

function nearestNode(state, kinds) {
  const p = state.player;
  let best = null;
  let bestD = Infinity;
  const avoid = state._auto && state.tick < state._auto.until ? state._auto : null;
  for (const n of state.nodes) {
    if (n.hp <= 0) continue;
    if (kinds && !kinds.includes(n.kind)) continue;
    // Don't walk back into the teeth that just chased us off.
    if (avoid && dist(n.x, n.y, avoid.x, avoid.y) < 220) continue;
    const d = dist(p.x, p.y, n.x, n.y);
    if (d < bestD) { bestD = d; best = n; }
  }
  return best;
}

function nearestEnemy(state, maxD) {
  const p = state.player;
  let best = null;
  let bestD = maxD;
  for (const e of state.enemies) {
    const d = dist(p.x, p.y, e.x, e.y);
    if (d < bestD) { bestD = d; best = e; }
  }
  return best;
}

function hasTool(state, id) { return state.player.tools.includes(id); }
function inv(state, res) { return state.player.inv[res] || 0; }

/** A patch of open ground near (cx, cy): no live node within 90, no river. */
function findClearSpot(state, cx, cy) {
  for (let r = 0; r <= 360; r += 60) {
    for (let a = 0; a < 8; a += 1) {
      const x = cx + Math.cos((a / 8) * Math.PI * 2) * r;
      const y = cy + Math.sin((a / 8) * Math.PI * 2) * r;
      if (x < 60 || x > WORLD.width - 60 || y < 60 || y > WORLD.height - 60) continue;
      let clear = true;
      for (const n of state.nodes) {
        if (n.hp > 0 && dist(x, y, n.x, n.y) < 90) { clear = false; break; }
      }
      if (!clear) continue;
      if (Math.abs(x - riverX(y)) < RIVER_HALF + 40) continue;
      return { x, y };
    }
  }
  return { x: cx, y: cy };
}

/** What the autopilot is trying to do right now: the next thing the job chain needs. */
function pickGoal(state) {
  const p = state.player;
  const c = state.counters;
  const night = state.time >= DAY.daySeconds;
  const hasFire = state.structures.some((s) => s.kind === 'campfire' || s.kind === 'hearth');
  // A flee is latched for 5 seconds: the keeper runs until the threat is far,
  // and never turns straight back to gather into the teeth that chased it off.
  if (state._auto && state.tick < (state._auto.fleeUntil || 0)) {
    const chaser = nearestEnemy(state, 320);
    if (chaser) return { kind: 'flee', enemy: chaser };
    state._auto.fleeUntil = 0;
  }
  // Danger first: fight anything close, flee when hurt. At night, fight only
  // defensively — the fire is the plan, not a duel in the dark — and a hurt
  // keeper runs for the fire, not away from it. Bare hands are no match for a
  // wolf or a boar: run from those until a spear or an axe is in hand.
  const fightRange = night ? 50 : 80;
  const foe = nearestEnemy(state, fightRange);
  const armed = state.player.tool !== 'hands';
  if (foe && (armed || (foe.type !== 'boar' && foe.type !== 'gnasher')) && p.hp > (night ? 50 : 25)) return { kind: 'fight', enemy: foe };
  // Bare hands are no match for a wolf or a boar: keep clear of them until armed.
  if (foe && !armed && (foe.type === 'boar' || foe.type === 'gnasher')) return { kind: 'flee', enemy: foe };
  if (foe && night) {
    const fire = state.structures.find((s) => s.kind === 'campfire' || s.kind === 'hearth');
    if (fire) return { kind: 'goto', x: fire.x, y: fire.y + 40 };
    return { kind: 'flee', enemy: foe };
  }
  if (foe && p.hp <= 25) return { kind: 'flee', enemy: foe };
  // Night: stand by the fire.
  if (night) {
    const fire = state.structures.find((s) => s.kind === 'campfire' || s.kind === 'hearth');
    if (fire) return { kind: 'goto', x: fire.x, y: fire.y + 40 };
    return { kind: 'goto', x: 1280, y: 940 };
  }
  // Hunger: eat what we carry, else gather berries.
  if (p.hunger < 45) {
    if (inv(state, 'berry') > 0) return { kind: 'eat', res: 'berry' };
    if (inv(state, 'mushroom') > 0) return { kind: 'eat', res: 'mushroom' };
    if (inv(state, 'meat') > 0) return { kind: 'eat', res: 'meat' };
    const bush = nearestNode(state, ['bush']);
    if (bush) return { kind: 'gather', node: bush };
  }
  // Late in the day, stockpile supper before the light goes.
  if (state.time > 60 && p.hunger < 80) {
    if (inv(state, 'berry') > 0) return { kind: 'eat', res: 'berry' };
    const bush = nearestNode(state, ['bush', 'shroom']);
    if (bush) return { kind: 'gather', node: bush };
  }
  // Before anything else: a campfire. The first night without one is deadly.
  if (!hasFire) {
    if (inv(state, 'wood') >= 5 && inv(state, 'stone') >= 3) return { kind: 'craft', id: 'campfire' };
    if (inv(state, 'wood') < 5) {
      const tree = nearestNode(state, ['tree']);
      if (tree) return { kind: 'gather', node: tree };
    }
    if (inv(state, 'stone') < 3) {
      const rock = nearestNode(state, ['rock']);
      if (rock) return { kind: 'gather', node: rock };
    }
  }
  // A full snare holds a hare: go and collect it.
  const fullSnare = state.structures.find((s) => s.kind === 'snare' && s.full);
  if (fullSnare) return { kind: 'snare', snare: fullSnare };
  // A snare in the pack: set it on open ground — clear of nodes, or E will
  // gather the node instead of setting the snare.
  if (state.player.snares > 0) {
    if (!state._auto) state._auto = {};
    if (!state._auto.snareSpot) {
      const fire = state.structures.find((s) => s.kind === 'campfire' || s.kind === 'hearth');
      const cx = fire ? fire.x - 200 : p.x;
      const cy = fire ? fire.y + 60 : p.y;
      state._auto.snareSpot = findClearSpot(state, cx, cy);
    }
    const spot = state._auto.snareSpot;
    if (dist(p.x, p.y, spot.x, spot.y) > 30) return { kind: 'goto', x: spot.x, y: spot.y };
    return { kind: 'placeSnare' };
  }
  if (state._auto) delete state._auto.snareSpot;
  // Fiber for the snare comes from flax, not from fighting bats.
  if (c.hares === 0 && !state.structures.some((s) => s.kind === 'snare') && inv(state, 'fiber') < 3) {
    const flax = nearestNode(state, ['flax']);
    if (flax) return { kind: 'gather', node: flax };
  }
  // The crafting ladder, in order. The snare comes after the axe and the
  // torch: it needs a night to work, and the fire comes first.
  if (!hasTool(state, 'stoneAxe') && inv(state, 'stone') >= 3 && inv(state, 'wood') >= 2) return { kind: 'craft', id: 'stoneAxe' };
  if (!hasTool(state, 'stonePick') && inv(state, 'stone') >= 3 && inv(state, 'wood') >= 2) return { kind: 'craft', id: 'stonePick' };
  if (!hasTool(state, 'torch') && inv(state, 'wood') >= 2 && inv(state, 'fiber') >= 1) return { kind: 'craft', id: 'torch' };
  const hasSnare = state.structures.some((s) => s.kind === 'snare') || state.player.snares > 0;
  if (!hasSnare && c.hares === 0 && inv(state, 'fiber') >= 3 && inv(state, 'wood') >= 1) return { kind: 'craft', id: 'snare' };
  // Hearth: upgrade the campfire, then cook three meals beside it.
  const hasHearth = state.structures.some((s) => s.kind === 'hearth');
  if (!hasHearth && state.structures.some((s) => s.kind === 'campfire') && inv(state, 'stone') >= 8 && inv(state, 'wood') >= 5) return { kind: 'craft', id: 'hearth' };
  if (hasHearth && c.mealsCooked < 3) {
    const canCook = inv(state, 'meat') >= 1 || (inv(state, 'mushroom') >= 2 && inv(state, 'berry') >= 1) || inv(state, 'fish') >= 1;
    if (canCook) {
      const fire = state.structures.find((s) => s.kind === 'hearth' || s.kind === 'campfire');
      if (fire && dist(p.x, p.y, fire.x, fire.y) < 200) {
        if (inv(state, 'meat') >= 1) return { kind: 'craft', id: 'roastHare' };
        if (inv(state, 'mushroom') >= 2 && inv(state, 'berry') >= 1) return { kind: 'craft', id: 'stew' };
        if (inv(state, 'fish') >= 1) return { kind: 'craft', id: 'roastFish' };
      }
      if (fire) return { kind: 'goto', x: fire.x, y: fire.y + 40 };
    }
    // No ingredients yet: fall through to gathering.
  }
  // Fortify: four walls around the camp.
  if (hasHearth && c.walls < 4 && inv(state, 'wood') >= 4) return { kind: 'craft', id: 'wall' };
  if (!hasTool(state, 'lantern') && inv(state, 'iron') >= 3 && inv(state, 'flint') >= 1 && inv(state, 'fiber') >= 2) return { kind: 'craft', id: 'lantern' };
  if (!hasTool(state, 'ironAxe') && hasTool(state, 'stoneAxe') && inv(state, 'iron') >= 5 && inv(state, 'wood') >= 3) return { kind: 'craft', id: 'ironAxe' };
  if (!hasTool(state, 'ironSpear') && hasTool(state, 'stoneSpear') && inv(state, 'iron') >= 5 && inv(state, 'wood') >= 2) return { kind: 'craft', id: 'ironSpear' };
  if (!hasTool(state, 'stoneSpear') && inv(state, 'stone') >= 2 && inv(state, 'wood') >= 2) return { kind: 'craft', id: 'stoneSpear' };
  // The Beacon Kit, then the hilltop.
  if (!state.player.beaconKit && inv(state, 'iron') >= 10 && inv(state, 'wood') >= 20 && inv(state, 'flint') >= 5) return { kind: 'craft', id: 'beaconKit' };
  if (state.player.beaconKit) return { kind: 'beacon' };
  // The Hollow: glowcap only grows there, and only a lantern lights it.
  if (hasTool(state, 'lantern') && c.glowcapGathered < 5) {
    const glow = nearestNode(state, ['glowshroom']);
    if (glow) return { kind: 'gather', node: glow };
  }
  // Gathering, by need: iron first once we can mine it, then wood, then stone.
  if (hasTool(state, 'stonePick') && inv(state, 'iron') < 8) {
    const vein = nearestNode(state, ['ironvein']);
    if (vein) return { kind: 'gather', node: vein };
  }
  if (inv(state, 'wood') < 12) {
    const tree = nearestNode(state, hasTool(state, 'stoneAxe') ? ['tree', 'ironwood'] : ['tree']);
    if (tree) return { kind: 'gather', node: tree };
  }
  if (inv(state, 'stone') < 8) {
    const rock = nearestNode(state, ['rock', 'flintrock']);
    if (rock) return { kind: 'gather', node: rock };
  }
  if (inv(state, 'flint') < 2) {
    const flint = nearestNode(state, ['flintrock']);
    if (flint) return { kind: 'gather', node: flint };
  }
  const any = nearestNode(state, null);
  if (any) return { kind: 'gather', node: any };
  return { kind: 'goto', x: 1280, y: 940 };
}

/**
 * One tick of autopilot input for `world`'s state. Returns the same shape main.js
 * builds from the keyboard: {mx, my, sprint, aimX, aimY, actions, ui}.
 * actions bit 1 = attack, bit 2 = interact (E).
 */
export function autopilotInput(world, state) {
  const p = state.player;
  const goal = pickGoal(state);
  const input = { mx: 0, my: 0, sprint: false, aimX: p.x, aimY: p.y - 100, actions: 0, ui: [] };

  if (state.placement) {
    // Confirm placement where we stand — except the Hearth, which must be
    // placed beside the campfire it upgrades.
    if (state.placement.recipeId === 'hearth') {
      const fire = state.structures.find((s) => s.kind === 'campfire');
      if (fire && dist(p.x, p.y, fire.x, fire.y) > 120) {
        const d = dist(p.x, p.y, fire.x, fire.y);
        input.mx = (fire.x - p.x) / d;
        input.my = (fire.y - p.y) / d;
        return input;
      }
    }
    input.actions |= 2;
    return input;
  }
  if (goal.kind === 'craft') {
    const recipe = RECIPES.find((r) => r.id === goal.id);
    if (recipe && canCraft(state, recipe).ok) input.ui.push({ type: 'craft', recipeId: goal.id });
    return input;
  }
  if (goal.kind === 'eat') {
    input.ui.push({ type: 'eat', res: goal.res });
    return input;
  }
  if (goal.kind === 'fight') {
    const e = goal.enemy;
    const d = dist(p.x, p.y, e.x, e.y);
    input.aimX = e.x;
    input.aimY = e.y;
    if (d > 55) {
      input.mx = (e.x - p.x) / d;
      input.my = (e.y - p.y) / d;
    } else {
      input.actions |= 1;
    }
    return input;
  }
  if (goal.kind === 'flee') {
    const e = goal.enemy;
    // Remember where the teeth are, gather somewhere else for a while, and keep
    // running for 5 seconds once a chase starts.
    state._auto = { x: e.x, y: e.y, until: state.tick + 600, fleeUntil: state.tick + 300 };
    // Flee away from the teeth, biased toward the fire (or the camp): one smooth
    // direction, never a hard switch that ping-pongs the keeper on the spot.
    const fire = state.structures.find((s) => s.kind === 'campfire' || s.kind === 'hearth');
    const tx = fire ? fire.x : 1280;
    const ty = fire ? fire.y + 40 : 940;
    const ed = Math.max(1, dist(p.x, p.y, e.x, e.y));
    const fd = Math.max(1, dist(p.x, p.y, tx, ty));
    let dx = (p.x - e.x) / ed + ((tx - p.x) / fd) * 0.7;
    let dy = (p.y - e.y) / ed + ((ty - p.y) / fd) * 0.7;
    const len = Math.hypot(dx, dy) || 1;
    input.mx = dx / len;
    input.my = dy / len;
    input.sprint = true;
    return input;
  }
  if (goal.kind === 'snare') {
    const s = goal.snare;
    const d = dist(p.x, p.y, s.x, s.y);
    if (d > 55) {
      input.mx = (s.x - p.x) / d;
      input.my = (s.y - p.y) / d;
    } else {
      input.actions |= 2;
    }
    return input;
  }
  if (goal.kind === 'placeSnare') {
    input.actions |= 2;
    return input;
  }
  if (goal.kind === 'beacon') {
    // The hilltop stone circle: press E there with the kit to win.
    const hx = 1280;
    const hy = 190;
    const d = dist(p.x, p.y, hx, hy);
    if (d > 70) {
      input.mx = (hx - p.x) / d;
      input.my = (hy - p.y) / d;
      input.sprint = d > 300;
    } else {
      input.actions |= 2;
    }
    return input;
  }
  if (goal.kind === 'gather') {
    const n = goal.node;
    const d = dist(p.x, p.y, n.x, n.y);
    if (p.gatherTarget === n) return input; // stand still, gathering
    if (p.gatherTarget) {
      // Gathering the wrong node: step toward the goal node until it is the
      // nearest one, so the next E press switches the channel to it.
      if (d > 30) {
        input.mx = (n.x - p.x) / d;
        input.my = (n.y - p.y) / d;
        return input;
      }
      input.actions |= 2;
      return input;
    }
    if (d > 60) {
      input.mx = (n.x - p.x) / d;
      input.my = (n.y - p.y) / d;
      input.sprint = d > 260;
    } else {
      input.actions |= 2;
    }
    return input;
  }
  if (goal.kind === 'goto') {
    const d = dist(p.x, p.y, goal.x, goal.y);
    if (d > 24) {
      input.mx = (goal.x - p.x) / d;
      input.my = (goal.y - p.y) / d;
      // Sprint for the destination when something is on our tail.
      input.sprint = nearestEnemy(state, 200) !== null;
    }
    return input;
  }
  return input;
}

/**
 * Play `world` forward with the autopilot until `until(state)` is true or the
 * step budget runs out. Returns {ticks, over}.
 */
export function playForward(world, until, maxSeconds = 400) {
  const state = world.state;
  const maxTicks = Math.floor(maxSeconds / STEP);
  let ticks = 0;
  while (ticks < maxTicks && !until(state)) {
    const input = autopilotInput(world, state);
    world.step(STEP, input);
    ticks += 1;
    if (state.over) break;
  }
  return { ticks, over: state.over };
}

/**
 * Stage a named screenshot scene on a fresh world. Returns {screen, ui} for the
 * renderer: which screen to draw and which overlay panels to open.
 */
export function stageShot(name, world) {
  const state = world.state;
  if (name === 'night') {
    playForward(world, (s) => s.time >= DAY.daySeconds + 14, 300);
    return { screen: 'play', ui: {} };
  }
  if (name === 'craft') {
    playForward(world, (s) => s.counters.gathered >= 14, 200);
    return { screen: 'play', ui: { craftOpen: true } };
  }
  if (name === 'dawn') {
    playForward(world, (s) => s.day >= 2 && s.time < 30, 400);
    return { screen: 'play', ui: { jobsOpen: true } };
  }
  // cover: a busy mid-game day — campfire lit, tools in hand, creatures near.
  playForward(world, (s) => s.counters.gathered >= 30 || s.time > 80, 200);
  return { screen: 'play', ui: {} };
}

export { NODES, pickGoal };
