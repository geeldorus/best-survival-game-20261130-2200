// Crafting, cooking, using consumables, the job chain and the medals. Every rule
// here reads and writes the world's state only, so the same calls work in live play,
// in the autopilot and in a replay.

import { JOBS, MEDALS, RAW_FOOD, RECIPES } from './config.js';

export const CONSUMABLE_SLOTS = ['bandage', 'roastHare', 'roastFish', 'stew', 'herbalTea'];

function nearFire(state, x, y) {
  for (const s of state.structures) {
    if ((s.kind === 'campfire' || s.kind === 'hearth') && Math.hypot(x - s.x, y - s.y) < 260) return s;
  }
  return null;
}

function hasTool(state, id) { return state.player.tools.includes(id); }

function inHollow(state) {
  return Math.hypot(state.player.x - 320, state.player.y - 1330) < 250;
}

/** What is missing for this recipe, or null when it can be made right now. */
export function canCraft(state, recipe) {
  const p = state.player;
  if (recipe.needs && !hasTool(state, recipe.needs)) {
    const need = RECIPES.find((r) => r.id === recipe.needs);
    return { ok: false, missing: `needs ${need ? need.name : recipe.needs}` };
  }
  if (recipe.at === 'fire' && !nearFire(state, p.x, p.y)) {
    return { ok: false, missing: 'needs a campfire nearby' };
  }
  for (const [res, n] of Object.entries(recipe.cost)) {
    if ((p.inv[res] || 0) < n) return { ok: false, missing: `needs ${n} ${res}` };
  }
  if (recipe.kind === 'tool' && recipe.id !== 'snare' && hasTool(state, recipe.id)) {
    return { ok: false, missing: 'already owned' };
  }
  return { ok: true, missing: null };
}

/** Pay the cost and make the thing. Place-kind recipes enter placement mode. */
export function applyCraft(state, recipeId) {
  const recipe = RECIPES.find((r) => r.id === recipeId);
  if (!recipe) return { ok: false, message: 'Unknown recipe.' };
  const check = canCraft(state, recipe);
  if (!check.ok) return { ok: false, message: `Cannot craft ${recipe.name}: ${check.missing}.` };
  const p = state.player;
  for (const [res, n] of Object.entries(recipe.cost)) p.inv[res] -= n;
  state.counters.crafted += 1;

  if (recipe.kind === 'tool') {
    if (recipe.id === 'snare') {
      p.snares += 1;
      return { ok: true, message: `Snare ready. Press E on open ground to set it.` };
    }
    if (recipe.id === 'beaconKit') {
      p.beaconKit = true;
      return { ok: true, message: 'Beacon Kit ready. Carry it to the hilltop and press E.' };
    }
    p.tools.push(recipe.id);
    p.tool = recipe.id;
    if (recipe.id === 'ironAxe' || recipe.id === 'ironSpear') state.counters.ironTools += 1;
    return { ok: true, message: `${recipe.name} crafted and equipped.` };
  }
  if (recipe.kind === 'place') {
    state.placement = { recipeId };
    return { ok: true, message: `${recipe.name}: press E where you want it (Esc to cancel).` };
  }
  // kind 'use': a consumable, cooked at a fire or bandaged anywhere.
  p.consumables[recipe.id] = (p.consumables[recipe.id] || 0) + 1;
  if (recipe.at === 'fire') {
    state.counters.mealsCooked += 1;
    state.counters.cooked += 1;
  }
  return { ok: true, message: `${recipe.name} ready — use it from the toolbelt (1–4) or click it.` };
}

/** Use a consumable from the toolbelt slot (0-based into CONSUMABLE_SLOTS). */
export function applyUse(state, slot) {
  const p = state.player;
  const id = CONSUMABLE_SLOTS[slot];
  if (!id) return { ok: false, message: '' };
  if ((p.consumables[id] || 0) <= 0) return { ok: false, message: `No ${id} in the toolbelt.` };
  const recipe = RECIPES.find((r) => r.id === id);
  p.consumables[id] -= 1;
  if (recipe.food) {
    p.hunger = Math.min(100, p.hunger + recipe.food);
    state.counters.eaten += 1;
  }
  if (recipe.heal) p.hp = Math.min(100, p.hp + recipe.heal);
  if (recipe.warmth) p.warmth = Math.min(100, p.warmth + recipe.warmth);
  return { ok: true, message: `${recipe.name} used.` };
}

/** Enter placement mode for a place-kind recipe (the E key confirms it). */
export function startPlacement(state, recipeId) {
  const recipe = RECIPES.find((r) => r.id === recipeId);
  if (!recipe || recipe.kind !== 'place') return { ok: false, message: 'Nothing to place.' };
  return applyCraft(state, recipeId);
}

/** Progress of the current job, for the HUD: {done, total, text}. */
export function jobProgress(state) {
  const job = JOBS[state.jobs.index];
  if (!job) return null;
  const c = state.counters;
  const p = state.player;
  switch (job.id) {
    case 'firstWood': return { done: Math.min(c.woodGathered, 5), total: 5, text: job.text };
    case 'stoneTools': return { done: (c.stoneGathered >= 5 ? 0.5 : 0) + (hasTool(state, 'stoneAxe') ? 0.5 : 0), total: 1, text: job.text };
    case 'fullBelly': return { done: Math.min(c.eaten, 3), total: 3, text: job.text };
    case 'firstFire': return { done: (hasTool(state, 'torch') ? 0.5 : 0) + (state.structures.some((s) => s.kind === 'campfire' || s.kind === 'hearth') ? 0.5 : 0), total: 1, text: job.text };
    case 'firstNight': return { done: state.day >= 2 ? 1 : 0, total: 1, text: job.text };
    case 'snareSetter': return { done: Math.min(c.hares, 1), total: 1, text: job.text };
    case 'ironHills': return { done: Math.min(c.ironMined, 5), total: 5, text: job.text };
    case 'ironTools': return { done: Math.min(c.ironTools, 2), total: 2, text: job.text };
    case 'hollowLight': return { done: Math.min(c.glowcapGathered, 5), total: 5, text: job.text };
    case 'heartyMeals': return { done: Math.min(c.mealsCooked, 3), total: 3, text: job.text };
    case 'fortify': return { done: Math.min(c.walls, 4), total: 4, text: job.text };
    case 'greatBeacon': return { done: state.over === 'win' ? 1 : 0, total: 1, text: job.text };
    default: return { done: 0, total: 1, text: job.text };
  }
}

/** Advance the job chain when the current job's conditions are met. Returns the
 *  finished job's id, or null. Free mode has no jobs. */
export function checkJobs(state) {
  if (state.mode !== 'story' || state.jobs.index >= JOBS.length) return null;
  const job = JOBS[state.jobs.index];
  const c = state.counters;
  const p = state.player;
  let done = false;
  switch (job.id) {
    case 'firstWood': done = c.woodGathered >= 5; break;
    case 'stoneTools': done = c.stoneGathered >= 5 && hasTool(state, 'stoneAxe'); break;
    case 'fullBelly': done = c.eaten >= 3; break;
    case 'firstFire': done = hasTool(state, 'torch') && state.structures.some((s) => s.kind === 'campfire' || s.kind === 'hearth'); break;
    case 'firstNight': done = state.day >= 2; break;
    case 'snareSetter': done = c.hares >= 1; break;
    case 'ironHills': done = c.ironMined >= 5; break;
    case 'ironTools': done = c.ironTools >= 2; break;
    case 'hollowLight': done = c.glowcapGathered >= 5 && hasTool(state, 'lantern'); break;
    case 'heartyMeals': done = state.structures.some((s) => s.kind === 'hearth') && c.mealsCooked >= 3; break;
    case 'fortify': done = c.walls >= 4; break;
    case 'greatBeacon': done = state.over === 'win'; break;
    default: break;
  }
  if (!done) return null;
  state.jobs.index += 1;
  state.jobs.progress = 0;
  return job.id;
}

/** Award any medals newly earned. Returns their ids. */
export function checkMedals(state) {
  const earned = [];
  const c = state.counters;
  const p = state.player;
  function grant(id) {
    if (!state.medals.includes(id)) {
      state.medals.push(id);
      earned.push(id);
    }
  }
  if (state.day >= 2) grant('firstDawn');
  if (c.eaten >= 10) grant('fullBelly10');
  if (hasTool(state, 'ironAxe') || hasTool(state, 'ironSpear')) grant('ironWill');
  if (hasTool(state, 'lantern') && inHollow(state)) grant('hollowLight');
  if (c.gathered >= 100) grant('masterForager');
  if (c.nights >= 3) grant('nightOwl');
  if (c.cleanNight) grant('untouchable');
  if (state.over === 'win') grant('beaconLit');
  return earned;
}

export function medalDef(id) {
  return MEDALS.find((m) => m.id === id) || { id, name: id, text: '' };
}

export { RAW_FOOD };
