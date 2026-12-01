// Boot and the one loop: input is read every frame, the world advances in fixed
// 1/60 s steps, and the renderer paints what is there. The game moves between
// screens: title, play, paused, game over — plus a replay mode that plays the run
// back from its seed and its recorded inputs.
// ?seed=N fixes the world. ?shot=cover|night|craft|dawn stages that scene instead
// of running the loop, paints it twice and sets window.__shotReady for a screenshot.
// ?auto=1 lets the autopilot play, so a headless browser can play-test the game.

import { BEST_KEY, CAMP_KEY, DAY, MEDALS_KEY, STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld, EVENT_CRAFT, EVENT_DAWN, EVENT_EAT, EVENT_ENEMY_DIE, EVENT_GATHER, EVENT_HIT, EVENT_JOB, EVENT_MEDAL, EVENT_NIGHT, EVENT_OVER, EVENT_PICKUP } from './world.js';
import { ACTION_ATTACK, ACTION_BESTIARY, ACTION_CRAFT, ACTION_INTERACT, ACTION_JOBS, ACTION_PAUSE, ACTION_TOOL, ACTION_USE, createInput } from './input.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { stageShot, autopilotInput } from './shots.js';
import { createAudio } from './audio.js';
import { createReplayRecorder, createReplayPlayer } from './replay.js';
import { CONSUMABLE_SLOTS } from './crafting.js';

const MAX_FRAME = 0.25;
const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);
const autoPlay = params.get('auto') === '1';

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const audio = createAudio();
const renderer = createRenderer(canvas);

const errors = [];
window.addEventListener('error', (event) => { errors.push(String(event.message || event.error)); });

function readJSON(key) {
  try { return JSON.parse(window.localStorage.getItem(key) ?? 'null'); } catch { return null; }
}
function writeJSON(key, value) {
  try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage can be off */ }
}
function readBest() {
  try { return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0; } catch { return 0; }
}
function saveBest(value) {
  try { window.localStorage.setItem(BEST_KEY, String(value)); } catch { /* ignore */ }
}

let world = createWorld(seed, 'story');
let screen = SCREEN_TITLE;
let best = readBest();
let medalsEarned = readJSON(MEDALS_KEY) || [];
let hasSave = !!readJSON(CAMP_KEY);
let recorder = createReplayRecorder();
let replayPlayer = null;
let replayWorld = null;
let accumulator = 0;
let last = performance.now();

const ui = {
  craftOpen: false, bestiaryOpen: false, jobsOpen: false, helpOpen: false,
  buttons: [], craftButtons: [],
  muted: false, hasSave, best, medalsEarned, replayAvailable: false,
};

function announce(message) { status.textContent = message; }

function saveCamp() {
  writeJSON(CAMP_KEY, world.serialize());
  hasSave = true;
  ui.hasSave = true;
}

function loadCamp() {
  const data = readJSON(CAMP_KEY);
  if (!data) return false;
  let saved;
  try { saved = JSON.parse(data); } catch { return false; }
  world = createWorld(saved.seed ?? seed, saved.mode ?? 'story');
  if (!world.restore(data)) return false;
  recorder = createReplayRecorder();
  return true;
}

function persistMedals() {
  const union = [...new Set([...medalsEarned, ...world.state.medals])];
  medalsEarned = union;
  ui.medalsEarned = union;
  writeJSON(MEDALS_KEY, union);
}

function startGame(mode, fromSave = false) {
  if (!fromSave) {
    world = createWorld(seed, mode);
    recorder = createReplayRecorder();
  }
  replayPlayer = null;
  replayWorld = null;
  ui.craftOpen = false;
  ui.bestiaryOpen = false;
  ui.jobsOpen = false;
  ui.helpOpen = false;
  ui.replayAvailable = false;
  screen = SCREEN_PLAY;
  accumulator = 0;
  last = performance.now();
  audio.unlock();
  announce(mode === 'free' ? 'Free Roam. Survive as long as you can.' : 'Day 1. Gather wood and stone — press E at a tree.');
}

function endGame() {
  screen = SCREEN_OVER;
  ui.replayAvailable = recorder.length > 60;
  if (world.state.day > best) {
    best = world.state.day;
    ui.best = best;
    saveBest(best);
  }
  persistMedals();
  if (world.state.over === 'win') audio.win();
  else audio.lose();
  announce(world.state.over === 'win' ? `You win. ${world.state.overReason}` : `Game over. ${world.state.overReason}`);
}

function startReplay() {
  replayWorld = createWorld(world.state.seed, world.state.mode);
  replayPlayer = createReplayPlayer(recorder.log);
  screen = 'replay';
  accumulator = 0;
  announce('Replaying your run. Esc to stop.');
}

function stopReplay() {
  replayPlayer = null;
  replayWorld = null;
  screen = SCREEN_OVER;
}

function handleEvents(events) {
  if (events & EVENT_HIT) audio.hit();
  if (events & EVENT_PICKUP) audio.pickup();
  if (events & EVENT_GATHER) audio.chop();
  if (events & EVENT_CRAFT) audio.craft();
  if (events & EVENT_EAT) audio.eat();
  if (events & EVENT_ENEMY_DIE) audio.enemyDie();
  if (events & EVENT_JOB) {
    audio.jobDone();
    announce(`Job done: ${world.state.jobs.index} of 12 complete.`);
  }
  if (events & EVENT_MEDAL) {
    persistMedals();
    announce(`Medal earned!`);
  }
  if (events & EVENT_DAWN) {
    audio.dawn();
    saveCamp();
    announce(`Dawn of Day ${world.state.day}. Camp saved.`);
  }
  if (events & EVENT_NIGHT) {
    audio.nightfall();
    audio.growl();
    announce('Night falls. The Vale wakes up.');
  }
  if (events & EVENT_OVER) endGame();
}

function toView(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  const v = renderer.view;
  return {
    x: ((clientX - rect.left) * ratio - v.x) / v.scale,
    y: ((clientY - rect.top) * ratio - v.y) / v.scale,
  };
}

function hitButton(vx, vy, list) {
  for (const b of list) {
    if (b.enabled !== false && vx >= b.x && vx <= b.x + b.w && vy >= b.y && vy <= b.y + b.h) return b;
  }
  return null;
}

function handleButton(id) {
  audio.click();
  if (id === 'start-story') startGame('story');
  else if (id === 'start-free') startGame('free');
  else if (id === 'continue-camp') { if (loadCamp()) startGame(world.state.mode, true); }
  else if (id === 'help') { ui.helpOpen = true; }
  else if (id === 'resume') { screen = SCREEN_PLAY; announce('Playing.'); }
  else if (id === 'save-camp') { saveCamp(); announce('Camp saved.'); }
  else if (id === 'quit-title') { screen = SCREEN_TITLE; announce('Emberwick: The Last Lantern.'); }
  else if (id === 'replay') { if (ui.replayAvailable) startReplay(); }
  else if (id === 'again') { startGame(world.state.mode); }
  else if (id === 'close-panel') {
    ui.craftOpen = false; ui.bestiaryOpen = false; ui.jobsOpen = false; ui.helpOpen = false;
  }
}

// Mouse clicks on UI: buttons, crafting recipes, the inventory (eat raw food) and
// the toolbelt (use a consumable). A click the UI takes never reaches the game.
window.addEventListener('pointerdown', (event) => {
  if (event.target !== canvas) return;
  audio.unlock();
  const { x: vx, y: vy } = toView(event.clientX, event.clientY);
  if (screen === SCREEN_TITLE || screen === SCREEN_PAUSED || screen === SCREEN_OVER) {
    const b = hitButton(vx, vy, ui.buttons);
    if (b) { event.stopPropagation(); event.preventDefault(); handleButton(b.id); }
    return;
  }
  if (screen === 'replay') {
    event.stopPropagation();
    stopReplay();
    return;
  }
  if (screen !== SCREEN_PLAY) return;
  if (ui.craftOpen || ui.bestiaryOpen || ui.jobsOpen || ui.helpOpen) {
    const b = hitButton(vx, vy, ui.buttons);
    if (b) { event.stopPropagation(); handleButton(b.id); return; }
    const recipe = hitButton(vx, vy, ui.craftButtons || []);
    if (recipe) {
      event.stopPropagation();
      pendingUi.push({ type: 'craft', recipeId: recipe.id });
      return;
    }
    event.stopPropagation();
    return;
  }
  const slot = renderer.hitToolbelt(vx, vy);
  if (slot !== null) {
    event.stopPropagation();
    pendingUi.push({ type: 'use', slot });
    return;
  }
  const res = renderer.hitInventory(vx, vy);
  if (res) {
    event.stopPropagation();
    pendingUi.push({ type: 'eat', res });
  }
}, true);

window.addEventListener('keydown', (event) => {
  audio.unlock();
  if (event.code === 'KeyM') {
    ui.muted = audio.toggleMute();
    return;
  }
  if (event.code.startsWith('Digit')) {
    const n = Number(event.code.slice(5));
    if (n >= 1 && n <= CONSUMABLE_SLOTS.length && screen === SCREEN_PLAY) {
      pendingUi.push({ type: 'use', slot: n - 1 });
    }
  }
});

const pendingUi = [];
const input = createInput(canvas, (sx, sy) => {
  const ratio = window.devicePixelRatio || 1;
  const v = renderer.view;
  const wx = ((sx * ratio - v.x) / v.scale) + v.camX;
  const wy = ((sy * ratio - v.y) / v.scale) + v.camY;
  return { x: wx, y: wy };
});

function buildTickInput() {
  if (autoPlay) {
    const ai = autopilotInput(world, world.state);
    ai.ui = [...pendingUi.splice(0), ...ai.ui];
    return ai;
  }
  const move = input.moveVector();
  const aim = input.aimWorld();
  return {
    mx: move.x, my: move.y, sprint: input.sprinting(),
    aimX: aim.x, aimY: aim.y,
    actions: input.takeActions(),
    ui: pendingUi.splice(0),
  };
}

function handleActions(actions) {
  if (actions & ACTION_PAUSE) {
    if (ui.craftOpen || ui.bestiaryOpen || ui.jobsOpen || ui.helpOpen) {
      ui.craftOpen = false; ui.bestiaryOpen = false; ui.jobsOpen = false; ui.helpOpen = false;
    } else if (world.state.placement) {
      world.state.placement = null;
      announce('Placement cancelled.');
    } else if (screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    } else if (screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY;
      announce('Playing.');
    } else if (screen === 'replay') {
      stopReplay();
    }
    return;
  }
  if (screen !== SCREEN_PLAY) return;
  if (actions & ACTION_CRAFT) ui.craftOpen = !ui.craftOpen;
  if (actions & ACTION_BESTIARY) ui.bestiaryOpen = !ui.bestiaryOpen;
  if (actions & ACTION_JOBS) ui.jobsOpen = !ui.jobsOpen;
  if (actions & ACTION_TOOL) pendingUi.push({ type: 'tool' });
  if (actions & ACTION_USE) {
    const slot = CONSUMABLE_SLOTS.findIndex((id) => (world.state.player.consumables[id] || 0) > 0);
    if (slot >= 0) pendingUi.push({ type: 'use', slot });
  }
  if (actions & ACTION_INTERACT) {
    // Interact is consumed by the world step itself (bit 2), nothing to do here.
  }
}

function stepWorld(tickInput) {
  const events = world.step(STEP, tickInput);
  handleEvents(events);
  return events;
}

function frame(now) {
  requestAnimationFrame(frame);
  accumulator += Math.min((now - last) / 1000, MAX_FRAME);
  last = now;

  if (screen === SCREEN_TITLE) {
    // A living backdrop: the world idles behind the title. The keeper is safe
    // here — vitals are restored each frame, so the backdrop never dies.
    const idle = { mx: 0, my: 0, sprint: false, aimX: world.state.player.x, aimY: world.state.player.y - 100, actions: 0, ui: [] };
    world.step(STEP, idle);
    world.state.player.hp = 100;
    world.state.player.hunger = 85;
    world.state.player.warmth = 90;
    world.state.over = null;
    const actions = input.takeActions();
    if (actions & ACTION_ATTACK) startGame('story');
  } else if (screen === SCREEN_PLAY) {
    const actions = input.takeActions();
    handleActions(actions);
    let firstTick = true;
    while (accumulator >= STEP && screen === SCREEN_PLAY) {
      const tickInput = buildTickInput();
      if (!autoPlay) {
        // Human one-shot presses fire on the first tick of this frame only.
        if (firstTick) {
          tickInput.actions = (tickInput.actions || 0) | (actions & (ACTION_ATTACK | ACTION_INTERACT));
        } else {
          tickInput.actions = (tickInput.actions || 0) & ~(ACTION_ATTACK | ACTION_INTERACT);
        }
      }
      firstTick = false;
      recorder.record(tickInput);
      stepWorld(tickInput);
      accumulator -= STEP;
    }
    if (screen !== SCREEN_PLAY) accumulator = 0;
  } else if (screen === 'replay') {
    while (accumulator >= STEP && screen === 'replay') {
      const next = replayPlayer.next();
      if (!next || replayWorld.state.over) { stopReplay(); break; }
      const events = replayWorld.step(STEP, next);
      if (events & EVENT_OVER) { stopReplay(); break; }
      accumulator -= STEP;
    }
    if (screen !== 'replay') accumulator = 0;
  } else {
    accumulator = 0;
  }

  // Night ambience follows the clock.
  const night = world.state.time >= DAY.daySeconds;
  audio.setNight(night ? 1 : 0);

  const drawState = screen === 'replay' ? replayWorld.state : world.state;
  const drawScreen = screen === 'replay' ? SCREEN_PLAY : screen;
  renderer.draw(drawState, drawScreen, ui);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden && screen === SCREEN_PLAY) {
    screen = SCREEN_PAUSED;
    announce('Paused.');
  }
});

function runShot(name) {
  const staged = stageShot(name, world);
  screen = staged.screen;
  Object.assign(ui, staged.ui);
  let painted = 0;
  function paint() {
    renderer.draw(world.state, staged.screen, ui);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

// Test hook for the headless play-test: live state, screen, page errors.
window.__ember = {
  get state() { return world.state; },
  get screen() { return screen; },
  get errors() { return errors; },
  get replayTicks() { return recorder.length; },
  version: 'emberwick-1.0.0',
};

announce('Emberwick: The Last Lantern. Press Space or click to start.');
if (shot) runShot(shot);
else requestAnimationFrame(frame);
