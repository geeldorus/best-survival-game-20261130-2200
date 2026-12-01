// The screens and overlays: title, pause, game over / victory, and the crafting,
// bestiary and jobs panels. All drawing is in the 1280x720 view space (the caller
// sets the transform). Every button drawn here is also recorded on `ui` with its
// view-space rectangle, so the main loop can hit-test mouse clicks against it.

import { ENEMIES, JOBS, MEDALS, PALETTE, RECIPES, VIEW } from './config.js';
import { canCraft, CONSUMABLE_SLOTS, jobProgress, medalDef } from './crafting.js';
import { panel, roundRect } from './draw.js';

function button(ctx, label, x, y, w, h, ui, id, enabled = true) {
  ctx.fillStyle = enabled ? '#e8b64c' : '#5a5348';
  roundRect(ctx, x, y, w, h, 8);
  ctx.fill();
  ctx.fillStyle = enabled ? '#10141c' : '#c9c2b2';
  ctx.font = 'bold 16px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + w / 2, y + h / 2 + 1);
  ui.buttons.push({ id, x, y, w, h, enabled });
}

function costText(recipe) {
  return Object.entries(recipe.cost).map(([res, n]) => `${n} ${res}`).join(' + ');
}

function drawTitle(ctx, text, state, ui) {
  ui.buttons = [];
  ctx.fillStyle = 'rgba(8, 12, 24, 0.55)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  text('EMBERWICK', VIEW.width / 2, 150, 64, PALETTE.gold, 'center', 'alphabetic', 'bold');
  text('The Last Lantern', VIEW.width / 2, 205, 30, PALETTE.text, 'center');
  text('Wren the Lantern-Keeper is stranded in the Vale. Gather, craft, survive the nights,', VIEW.width / 2, 258, 16, PALETTE.muted, 'center');
  text('and light the Great Beacon on the hilltop — before hunger, cold or teeth take you.', VIEW.width / 2, 282, 16, PALETTE.muted, 'center');
  const bx = VIEW.width / 2 - 130;
  button(ctx, 'Begin the Story', bx, 320, 260, 48, ui, 'start-story');
  button(ctx, 'Free Roam', bx, 380, 260, 48, ui, 'start-free');
  if (ui.hasSave) button(ctx, 'Continue Camp', bx, 440, 260, 48, ui, 'continue-camp');
  button(ctx, 'How to Play', bx, ui.hasSave ? 500 : 440, 260, 48, ui, 'help');
  if (ui.best > 0) text(`Best run: ${ui.best} day${ui.best === 1 ? '' : 's'} survived`, VIEW.width / 2, ui.hasSave ? 566 : 506, 14, PALETTE.muted, 'center');
  text(`Medals: ${ui.medalsEarned.length}/8  ·  12 jobs  ·  19 craftables  ·  4 named creatures`, VIEW.width / 2, 600, 14, PALETTE.muted, 'center');
  text('WASD move · Mouse aim · Click / Space attack · E gather & interact · C craft · Q tool · 1–4 use food & bandages', VIEW.width / 2, 630, 13, PALETTE.muted, 'center');
}

function drawPaused(ctx, text, state, ui) {
  ui.buttons = [];
  ctx.fillStyle = 'rgba(8, 12, 24, 0.6)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  panel(ctx, VIEW.width / 2 - 260, 180, 520, 340, 'rgba(16,20,28,0.95)');
  text('Paused', VIEW.width / 2, 240, 40, PALETTE.text, 'center', 'alphabetic', 'bold');
  text(`Day ${state.day} · ${state.counters.gathered} gathered · ${state.counters.kills} creatures felled`, VIEW.width / 2, 280, 15, PALETTE.muted, 'center');
  const bx = VIEW.width / 2 - 110;
  button(ctx, 'Resume', bx, 310, 220, 44, ui, 'resume');
  button(ctx, 'Save Camp', bx, 364, 220, 44, ui, 'save-camp');
  button(ctx, 'Quit to Title', bx, 418, 220, 44, ui, 'quit-title');
  text(ui.muted ? 'Sound: muted (M)' : 'Sound: on (M)', VIEW.width / 2, 492, 13, PALETTE.muted, 'center');
}

function drawOver(ctx, text, state, ui) {
  ui.buttons = [];
  const win = state.over === 'win';
  ctx.fillStyle = win ? 'rgba(20, 30, 10, 0.6)' : 'rgba(24, 8, 8, 0.6)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  panel(ctx, VIEW.width / 2 - 300, 130, 600, 440, 'rgba(16,20,28,0.95)');
  text(win ? 'THE BEACON BURNS!' : 'The Vale Claims Another', VIEW.width / 2, 196, 36, win ? PALETTE.gold : '#e5534b', 'center', 'alphabetic', 'bold');
  text(state.overReason || '', VIEW.width / 2, 232, 15, PALETTE.muted, 'center');
  const c = state.counters;
  const lines = [
    `Days survived: ${state.day}   ·   Nights: ${c.nights}`,
    `Resources gathered: ${c.gathered}   ·   Creatures felled: ${c.kills}`,
    `Meals cooked: ${c.mealsCooked}   ·   Jobs finished: ${state.jobs.index}/12`,
    `Medals this run: ${state.medals.length}/8 — ${state.medals.map((m) => medalDef(m).name).join(', ') || 'none yet'}`,
  ];
  lines.forEach((line, i) => text(line, VIEW.width / 2, 272 + i * 26, 15, PALETTE.text, 'center'));
  if (ui.best > 0) text(`Best run: ${ui.best} days`, VIEW.width / 2, 392, 14, PALETTE.muted, 'center');
  const bx = VIEW.width / 2 - 130;
  button(ctx, 'Watch Replay', bx, 420, 260, 46, ui, 'replay', ui.replayAvailable);
  button(ctx, 'Play Again', bx, 476, 260, 46, ui, 'again');
  text('Click Watch Replay to see your run played back from the seed.', VIEW.width / 2, 546, 13, PALETTE.muted, 'center');
}

function drawCraft(ctx, text, state, ui) {
  ui.buttons = [];
  ui.craftButtons = [];
  panel(ctx, 140, 70, 1000, 580, 'rgba(16,20,28,0.96)');
  text('Crafting — what you make decides what you survive', 170, 108, 22, PALETTE.gold, 'left', 'alphabetic', 'bold');
  text('Click a recipe to craft it. Tools are equipped at once. Cook only beside a lit fire. Esc closes.', 170, 134, 13, PALETTE.muted, 'left');
  const colW = 480;
  const rowH = 46;
  RECIPES.forEach((recipe, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = 160 + col * colW;
    const y = 150 + row * rowH;
    const check = canCraft(state, recipe);
    const owned = recipe.kind === 'tool' && recipe.id !== 'snare' && state.player.tools.includes(recipe.id);
    ctx.fillStyle = check.ok ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.02)';
    roundRect(ctx, x, y, colW - 20, rowH - 8, 8);
    ctx.fill();
    text(recipe.name, x + 12, y + 16, 15, owned ? PALETTE.muted : PALETTE.text, 'left', 'alphabetic', 'bold');
    text(recipe.desc, x + 12, y + 32, 11, PALETTE.muted, 'left');
    text(costText(recipe), x + colW - 130, y + 16, 12, check.ok ? '#7fbf6a' : '#e5534b', 'right');
    const label = owned ? 'OWNED' : check.ok ? 'CRAFT' : check.missing || '—';
    ctx.fillStyle = owned ? '#3a4152' : check.ok ? '#e8b64c' : '#3a4152';
    roundRect(ctx, x + colW - 130, y + 22, 110, 18, 6);
    ctx.fill();
    text(label, x + colW - 75, y + 31, 10, owned || !check.ok ? '#c9c2b2' : '#10141c', 'center', 'alphabetic', 'bold');
    if (!owned) ui.craftButtons.push({ id: recipe.id, x, y, w: colW - 20, h: rowH - 8, enabled: check.ok });
  });
  button(ctx, 'Close', VIEW.width / 2 - 80, 612, 160, 34, ui, 'close-panel');
}

function drawBestiary(ctx, text, state, ui) {
  ui.buttons = [];
  panel(ctx, 240, 90, 800, 540, 'rgba(16,20,28,0.96)');
  text('Bestiary — read their mood before they read yours', 270, 130, 22, PALETTE.gold, 'left', 'alphabetic', 'bold');
  let y = 160;
  for (const [type, def] of Object.entries(ENEMIES)) {
    text(`${def.name} ${def.title}`, 270, y, 18, PALETTE.text, 'left', 'alphabetic', 'bold');
    text(def.desc, 270, y + 22, 13, PALETTE.muted, 'left');
    text(`HP ${def.hp} · Damage ${def.damage} · Drops ${Object.entries(def.loot).map(([r, n]) => `${n} ${r}`).join(', ')}`, 270, y + 42, 12, PALETTE.muted, 'left');
    let sx = 270;
    for (const s of def.states) {
      const color = def.stateColors[s];
      ctx.fillStyle = color;
      roundRect(ctx, sx, y + 54, 92, 20, 8);
      ctx.fill();
      text(s, sx + 46, y + 64, 10, '#10141c', 'center', 'alphabetic', 'bold');
      sx += 100;
    }
    y += 104;
  }
  text('The coloured tag above each creature shows its state, live: PATROL is calm, CHASE and LUNGE mean run or fight.', 270, y + 6, 13, PALETTE.muted, 'left');
  button(ctx, 'Close', VIEW.width / 2 - 80, 580, 160, 34, ui, 'close-panel');
}

function drawJobs(ctx, text, state, ui) {
  ui.buttons = [];
  panel(ctx, 290, 80, 700, 560, 'rgba(16,20,28,0.96)');
  text('Jobs — the road to the Great Beacon', 320, 118, 22, PALETTE.gold, 'left', 'alphabetic', 'bold');
  JOBS.forEach((job, i) => {
    const y = 140 + i * 34;
    const done = i < state.jobs.index;
    const current = i === state.jobs.index;
    ctx.fillStyle = done ? '#7fbf6a' : current ? '#e8b64c' : '#5a5348';
    ctx.beginPath();
    ctx.arc(336, y + 8, 7, 0, Math.PI * 2);
    ctx.fill();
    text(`${i + 1}. ${job.name}`, 356, y + 13, 15, done ? PALETTE.muted : PALETTE.text, 'left', 'alphabetic', current ? 'bold' : '');
    text(job.text, 560, y + 13, 13, PALETTE.muted, 'left');
    if (done) text('DONE', 930, y + 13, 12, '#7fbf6a', 'right', 'alphabetic', 'bold');
    else if (current) {
      const prog = jobProgress(state);
      text(`${Math.floor(prog.done)}/${prog.total}`, 930, y + 13, 12, PALETTE.gold, 'right', 'alphabetic', 'bold');
    }
  });
  text('Finish all 12 to light the beacon. Free Roam (title screen) plays without jobs.', 320, 612, 13, PALETTE.muted, 'left');
  button(ctx, 'Close', VIEW.width / 2 - 80, 600 - 34, 160, 34, ui, 'close-panel');
}

function drawHelp(ctx, text, state, ui) {
  ui.buttons = [];
  panel(ctx, 340, 130, 600, 440, 'rgba(16,20,28,0.96)');
  text('How to Play', VIEW.width / 2, 176, 28, PALETTE.gold, 'center', 'alphabetic', 'bold');
  const lines = [
    ['Move', 'WASD / Arrow keys (Shift to sprint)'],
    ['Aim & attack', 'Mouse — click or Space to swing your tool'],
    ['Gather', 'Walk to a tree, rock or bush — press E, hold still'],
    ['Fish', 'Fishing Rod + E at the riverbank'],
    ['Craft', 'C — recipes, costs and what each tool unlocks'],
    ['Use food & bandages', 'Keys 1–4, or click the toolbelt'],
    ['Switch tool', 'Q cycles your tools (axe chops, spear fights)'],
    ['Place structures', 'Craft a Campfire / Wall / Snare, then E to set it'],
    ['Jobs / Bestiary', 'J opens jobs, B opens the bestiary'],
    ['Pause / mute', 'P pauses, M mutes'],
    ['Win', 'Craft the Beacon Kit, carry it to the hilltop, press E'],
    ['Lose', 'Health, hunger or warmth hits zero — or teeth do'],
  ];
  lines.forEach(([k, v], i) => {
    text(k, 380, 214 + i * 26, 14, PALETTE.text, 'left', 'alphabetic', 'bold');
    text(v, 560, 214 + i * 26, 14, PALETTE.muted, 'left');
  });
  button(ctx, 'Close', VIEW.width / 2 - 80, 520, 160, 36, ui, 'close-panel');
}

/** Draw the screen the game is on, plus any open overlay panel. Called after the
 *  world and HUD, in the 1280x720 view space. */
export function drawPanels(ctx, text, state, screen, ui) {
  ui.buttons = ui.buttons || [];
  if (screen === 'title') { drawTitle(ctx, text, state, ui); return; }
  if (screen === 'paused') { drawPaused(ctx, text, state, ui); return; }
  if (screen === 'over') { drawOver(ctx, text, state, ui); return; }
  if (ui.craftOpen) { drawCraft(ctx, text, state, ui); return; }
  if (ui.bestiaryOpen) { drawBestiary(ctx, text, state, ui); return; }
  if (ui.jobsOpen) { drawJobs(ctx, text, state, ui); return; }
  if (ui.helpOpen) { drawHelp(ctx, text, state, ui); }
}
