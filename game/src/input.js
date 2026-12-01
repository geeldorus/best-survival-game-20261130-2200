// Keyboard and pointer input. Held keys give a movement vector; one-shot presses
// (attack, interact, craft panel, tool cycle, pause, use bandage) are queued as bit
// flags and taken once by the loop, so a press between two frames is never lost and
// never counted twice. Pointer position is kept in world coordinates for aiming.

export const ACTION_ATTACK = 1;
export const ACTION_INTERACT = 2;
export const ACTION_CRAFT = 4;
export const ACTION_TOOL = 8;
export const ACTION_PAUSE = 16;
export const ACTION_USE = 32;
export const ACTION_BESTIARY = 64;
export const ACTION_JOBS = 128;

const UP = new Set(['ArrowUp', 'KeyW']);
const DOWN = new Set(['ArrowDown', 'KeyS']);
const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const INTERACT = new Set(['KeyE']);
const CRAFT = new Set(['KeyC', 'Tab']);
const TOOL = new Set(['KeyQ']);
const PAUSE = new Set(['KeyP', 'Escape']);
const USE = new Set(['Digit3', 'KeyR']);
const BESTIARY = new Set(['KeyB']);
const JOBS = new Set(['KeyJ', 'KeyI']);
const SPRINT = new Set(['ShiftLeft', 'ShiftRight']);
const ATTACK_KEY = new Set(['Space']);

export function createInput(canvas, toWorld) {
  const held = new Set();
  let actions = 0;
  let mouse = { x: 0, y: 0 };
  let mouseDown = false;

  function keyAction(code) {
    if (INTERACT.has(code)) return ACTION_INTERACT;
    if (CRAFT.has(code)) return ACTION_CRAFT;
    if (TOOL.has(code)) return ACTION_TOOL;
    if (PAUSE.has(code)) return ACTION_PAUSE;
    if (USE.has(code)) return ACTION_USE;
    if (BESTIARY.has(code)) return ACTION_BESTIARY;
    if (JOBS.has(code)) return ACTION_JOBS;
    return 0;
  }

  window.addEventListener('keydown', (event) => {
    if (ATTACK_KEY.has(event.code)) {
      if (!event.repeat) actions |= ACTION_ATTACK;
      event.preventDefault();
      return;
    }
    if (UP.has(event.code) || DOWN.has(event.code) || LEFT.has(event.code) || RIGHT.has(event.code) || SPRINT.has(event.code)) {
      held.add(event.code);
      event.preventDefault();
      return;
    }
    const action = keyAction(event.code);
    if (action) {
      if (!event.repeat) actions |= action;
      event.preventDefault();
    }
  });
  window.addEventListener('keyup', (event) => { held.delete(event.code); });
  window.addEventListener('blur', () => { held.clear(); mouseDown = false; });

  canvas.addEventListener('pointermove', (event) => {
    const rect = canvas.getBoundingClientRect();
    mouse = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  });
  canvas.addEventListener('pointerdown', (event) => {
    const rect = canvas.getBoundingClientRect();
    mouse = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    mouseDown = true;
    if (event.button === 0) actions |= ACTION_ATTACK;
  });
  window.addEventListener('pointerup', () => { mouseDown = false; });

  function hasAny(codes) {
    for (const code of codes) if (held.has(code)) return true;
    return false;
  }

  return {
    /** Movement vector, -1..1 on each axis, normalised. */
    moveVector() {
      const x = (hasAny(RIGHT) ? 1 : 0) - (hasAny(LEFT) ? 1 : 0);
      const y = (hasAny(DOWN) ? 1 : 0) - (hasAny(UP) ? 1 : 0);
      const len = Math.hypot(x, y);
      if (len === 0) return { x: 0, y: 0 };
      return { x: x / len, y: y / len };
    },
    sprinting() { return hasAny(SPRINT); },
    mouseDown() { return mouseDown; },
    /** Aim point in world coordinates (mouse position through the camera). */
    aimWorld() { return toWorld(mouse.x, mouse.y); },
    mouseScreen() { return mouse; },
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    /** Queue an action from code (used by the autopilot and by UI buttons). */
    queue(action) { actions |= action; },
  };
}
