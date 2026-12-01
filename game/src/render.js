// Drawing only: the world and the HUD in, pixels out. The camera follows the
// player across the 2560x1600 Vale; the 1280x720 window is scaled to the browser
// window. Day and night are a darkness layer with light punched out around fires,
// torches and the lantern; enemies always show their AI state above their heads.

import { DAY, ENEMIES, JOBS, NODES, PALETTE, PLAYER, RESOURCE_COLORS, RESOURCE_NAMES, RESOURCES, VIEW, WORLD } from './config.js';
import { HILLTOP, HOLLOW, riverX, RIVER_HALF } from './world.js';
import { makeText, meter, panel, roundRect } from './draw.js';
import { jobProgress, CONSUMABLE_SLOTS } from './crafting.js';
import { drawPanels } from './panels.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

const WEATHER_ICON = { clear: '☀', rain: '🌧', ashfall: '🌫', wind: '🍃' };

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const text = makeText(ctx);
  const view = { scale: 1, x: 0, y: 0, camX: 0, camY: 0 };
  const dark = document.createElement('canvas');
  dark.width = VIEW.width;
  dark.height = VIEW.height;
  const dctx = dark.getContext('2d');

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * ratio);
    canvas.height = Math.round(window.innerHeight * ratio);
    view.scale = Math.min(canvas.width / VIEW.width, canvas.height / VIEW.height);
    view.x = (canvas.width - VIEW.width * view.scale) / 2;
    view.y = (canvas.height - VIEW.height * view.scale) / 2;
  }
  window.addEventListener('resize', resize);
  resize();

  function screenToWorld(sx, sy) {
    return { x: (sx - view.x) / view.scale + view.camX, y: (sy - view.y) / view.scale + view.camY };
  }

  function drawGround(state) {
    // Grass, with large soft patches so the Vale reads as meadow, not flat green.
    ctx.fillStyle = PALETTE.grass;
    ctx.fillRect(0, 0, WORLD.width, WORLD.height);
    for (let i = 0; i < state.decor.length; i += 1) {
      const d = state.decor[i];
      if (d.kind !== 'grass') continue;
      ctx.fillStyle = d.hue > 0.5 ? PALETTE.grassDark : PALETTE.grassDry;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.ellipse(d.x, d.y, 34 * d.s, 20 * d.s, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // The river, north to south.
    ctx.fillStyle = PALETTE.waterDeep;
    ctx.beginPath();
    ctx.moveTo(riverX(0) - RIVER_HALF - 14, 0);
    for (let y = 0; y <= WORLD.height; y += 80) ctx.lineTo(riverX(y) - RIVER_HALF - 14, y);
    for (let y = WORLD.height; y >= 0; y -= 80) ctx.lineTo(riverX(y) + RIVER_HALF + 14, y);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.water;
    ctx.beginPath();
    ctx.moveTo(riverX(0) - RIVER_HALF, 0);
    for (let y = 0; y <= WORLD.height; y += 80) ctx.lineTo(riverX(y) - RIVER_HALF, y);
    for (let y = WORLD.height; y >= 0; y -= 80) ctx.lineTo(riverX(y) + RIVER_HALF, y);
    ctx.closePath();
    ctx.fill();
    // River sparkle.
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    for (let y = 40; y < WORLD.height; y += 130) {
      ctx.fillRect(riverX(y) - 20, y, 40, 3);
    }

    // The Hollow: a dark, violet hollow in the south-west, ringed with stones.
    const hg = ctx.createRadialGradient(HOLLOW.x, HOLLOW.y, 40, HOLLOW.x, HOLLOW.y, HOLLOW.r);
    hg.addColorStop(0, '#241d3a');
    hg.addColorStop(0.75, '#3a2f52');
    hg.addColorStop(1, 'rgba(58,47,82,0)');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(HOLLOW.x, HOLLOW.y, HOLLOW.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#241d3a';
    ctx.beginPath();
    ctx.arc(HOLLOW.x, HOLLOW.y, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0e0a18';
    ctx.beginPath();
    ctx.arc(HOLLOW.x, HOLLOW.y, 34, 0, Math.PI * 2);
    ctx.fill();

    // The hilltop: a stone circle where the Great Beacon stands.
    ctx.fillStyle = PALETTE.hilltop;
    ctx.beginPath();
    ctx.ellipse(HILLTOP.x, HILLTOP.y, HILLTOP.r, HILLTOP.r * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#8d97a3';
    for (let i = 0; i < 7; i += 1) {
      const a = (i / 7) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(HILLTOP.x + Math.cos(a) * 96, HILLTOP.y + Math.sin(a) * 66, 12, 0, Math.PI * 2);
      ctx.fill();
    }
    // The unlit beacon: a brazier of cold iron.
    ctx.fillStyle = '#3c3f45';
    ctx.fillRect(HILLTOP.x - 16, HILLTOP.y - 44, 32, 40);
    ctx.fillStyle = '#23262b';
    ctx.beginPath();
    ctx.arc(HILLTOP.x, HILLTOP.y - 48, 22, Math.PI, 0);
    ctx.fill();

    // Camp clearing: the player's start, a ring of worn dirt.
    ctx.fillStyle = 'rgba(138,111,77,0.55)';
    ctx.beginPath();
    ctx.ellipse(1280, 940, 110, 80, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawDecor(state) {
    for (const d of state.decor) {
      if (d.kind === 'grass') continue;
      if (d.kind === 'pine') {
        ctx.fillStyle = '#5a4028';
        ctx.fillRect(d.x - 3 * d.s, d.y - 2 * d.s, 6 * d.s, 14 * d.s);
        ctx.fillStyle = d.hue > 0.5 ? PALETTE.pine : PALETTE.pineDark;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y - 46 * d.s);
        ctx.lineTo(d.x - 20 * d.s, d.y - 4 * d.s);
        ctx.lineTo(d.x + 20 * d.s, d.y - 4 * d.s);
        ctx.closePath();
        ctx.fill();
      } else if (d.kind === 'bush') {
        ctx.fillStyle = '#3f6b34';
        ctx.beginPath();
        ctx.arc(d.x, d.y, 14 * d.s, 0, Math.PI * 2);
        ctx.fill();
      } else if (d.kind === 'flower') {
        ctx.fillStyle = d.hue > 0.5 ? '#e8a0b4' : '#f2d06b';
        ctx.beginPath();
        ctx.arc(d.x, d.y, 4 * d.s, 0, Math.PI * 2);
        ctx.fill();
      } else if (d.kind === 'rock') {
        ctx.fillStyle = '#7d838d';
        ctx.beginPath();
        ctx.ellipse(d.x, d.y, 10 * d.s, 7 * d.s, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawNodes(state) {
    for (const n of state.nodes) {
      if (n.hp <= 0) continue;
      const def = NODES[n.kind];
      const x = n.x;
      const y = n.y;
      if (n.kind === 'tree' || n.kind === 'ironwood') {
        ctx.fillStyle = '#5a4028';
        ctx.fillRect(x - 4, y - 6, 8, 18);
        ctx.fillStyle = def.color;
        ctx.beginPath();
        ctx.moveTo(x, y - 52);
        ctx.lineTo(x - 24, y - 6);
        ctx.lineTo(x + 24, y - 6);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(x, y - 68);
        ctx.lineTo(x - 16, y - 34);
        ctx.lineTo(x + 16, y - 34);
        ctx.closePath();
        ctx.fill();
      } else if (n.kind === 'rock' || n.kind === 'ironvein' || n.kind === 'flintrock') {
        ctx.fillStyle = def.color;
        ctx.beginPath();
        ctx.ellipse(x, y, 22, 16, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.beginPath();
        ctx.ellipse(x - 6, y - 5, 8, 5, -0.4, 0, Math.PI * 2);
        ctx.fill();
        if (n.kind === 'ironvein') {
          ctx.fillStyle = '#e8b64c';
          ctx.fillRect(x - 8, y - 4, 5, 5);
          ctx.fillRect(x + 3, y + 2, 5, 5);
        }
      } else if (n.kind === 'bush') {
        ctx.fillStyle = '#3f6b34';
        ctx.beginPath();
        ctx.arc(x, y, 20, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#d64570';
        for (let i = 0; i < 5; i += 1) {
          const a = (i / 5) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(x + Math.cos(a) * 12, y + Math.sin(a) * 8, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (n.kind === 'shroom' || n.kind === 'glowshroom') {
        const cap = n.kind === 'glowshroom' ? '#6fe3d0' : '#d9a05b';
        for (let i = -1; i <= 1; i += 1) {
          ctx.fillStyle = '#efe6d0';
          ctx.fillRect(x + i * 12 - 2, y - 4, 5, 12);
          ctx.fillStyle = cap;
          ctx.beginPath();
          ctx.arc(x + i * 12, y - 4, 8, Math.PI, 0);
          ctx.fill();
        }
      } else if (n.kind === 'herbplant') {
        ctx.strokeStyle = '#58b368';
        ctx.lineWidth = 3;
        for (let i = -1; i <= 1; i += 1) {
          ctx.beginPath();
          ctx.moveTo(x + i * 8, y + 8);
          ctx.quadraticCurveTo(x + i * 10, y - 6, x + i * 14, y - 14);
          ctx.stroke();
        }
      } else if (n.kind === 'flax') {
        ctx.strokeStyle = '#9ec98a';
        ctx.lineWidth = 2;
        for (let i = -2; i <= 2; i += 1) {
          ctx.beginPath();
          ctx.moveTo(x + i * 7, y + 10);
          ctx.lineTo(x + i * 9, y - 12);
          ctx.stroke();
        }
        ctx.fillStyle = '#b8a7e8';
        ctx.beginPath();
        ctx.arc(x, y - 14, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      // Remaining hits as small pips under the node.
      if (n.hp < n.maxHp) {
        for (let i = 0; i < n.maxHp; i += 1) {
          ctx.fillStyle = i < n.hp ? '#e8b64c' : 'rgba(0,0,0,0.4)';
          ctx.fillRect(x - n.maxHp * 5 + i * 10, y + 18, 8, 4);
        }
      }
      // Gather target: a pulsing ring.
      const p = state.player;
      if (p.gatherTarget === n) {
        ctx.strokeStyle = '#e8b64c';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, 34 + Math.sin(state.tick * 0.2) * 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#e8b64c';
        ctx.fillRect(x - 20, y - 58, 40 * p.gatherProgress / PLAYER.gatherTime, 5);
      }
    }
  }

  function drawStructures(state) {
    for (const s of state.structures) {
      if (s.kind === 'campfire' || s.kind === 'hearth') {
        ctx.fillStyle = '#5a4028';
        ctx.beginPath();
        ctx.ellipse(s.x, s.y + 8, 30, 12, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#8d97a3';
        for (let i = 0; i < 6; i += 1) {
          const a = (i / 6) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(s.x + Math.cos(a) * 26, s.y + 6 + Math.sin(a) * 8, 6, 0, Math.PI * 2);
          ctx.fill();
        }
        if (s.lit !== false) {
          const flick = Math.sin(state.tick * 0.35) * 4;
          ctx.fillStyle = '#ff7a3c';
          ctx.beginPath();
          ctx.moveTo(s.x, s.y - 34 - flick);
          ctx.quadraticCurveTo(s.x - 12, s.y - 8, s.x, s.y + 4);
          ctx.quadraticCurveTo(s.x + 12, s.y - 8, s.x, s.y - 34 - flick);
          ctx.fill();
          ctx.fillStyle = '#ffd23c';
          ctx.beginPath();
          ctx.moveTo(s.x, s.y - 22 - flick * 0.6);
          ctx.quadraticCurveTo(s.x - 7, s.y - 4, s.x, s.y + 4);
          ctx.quadraticCurveTo(s.x + 7, s.y - 4, s.x, s.y - 22 - flick * 0.6);
          ctx.fill();
        }
        text(s.kind === 'hearth' ? 'Stone Hearth' : 'Campfire', s.x, s.y + 30, 12, PALETTE.text, 'center');
      } else if (s.kind === 'wall' || s.kind === 'palisade') {
        ctx.fillStyle = s.kind === 'palisade' ? '#6b4a2f' : '#8a5a2b';
        ctx.fillRect(s.x - 22, s.y - 26, 44, 40);
        ctx.strokeStyle = '#4a2f18';
        ctx.lineWidth = 2;
        for (let i = -1; i <= 1; i += 1) {
          ctx.beginPath();
          ctx.moveTo(s.x + i * 14, s.y - 26);
          ctx.lineTo(s.x + i * 14, s.y + 14);
          ctx.stroke();
        }
        if (s.kind === 'palisade') {
          ctx.fillStyle = '#9aa3ad';
          ctx.beginPath();
          ctx.moveTo(s.x - 22, s.y - 26);
          ctx.lineTo(s.x - 14, s.y - 26);
          ctx.lineTo(s.x - 18, s.y - 38);
          ctx.closePath();
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(s.x + 14, s.y - 26);
          ctx.lineTo(s.x + 22, s.y - 26);
          ctx.lineTo(s.x + 18, s.y - 38);
          ctx.closePath();
          ctx.fill();
        }
        // Damage bar.
        if (s.hp < s.maxHp) {
          ctx.fillStyle = 'rgba(0,0,0,0.5)';
          ctx.fillRect(s.x - 22, s.y - 34, 44, 5);
          ctx.fillStyle = '#e5534b';
          ctx.fillRect(s.x - 22, s.y - 34, 44 * (s.hp / s.maxHp), 5);
        }
      } else if (s.kind === 'snare') {
        ctx.strokeStyle = '#c9b18a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 14, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(s.x - 14, s.y);
        ctx.lineTo(s.x + 14, s.y);
        ctx.moveTo(s.x, s.y - 14);
        ctx.lineTo(s.x, s.y + 14);
        ctx.stroke();
        text(s.full ? 'Snare — caught a hare! (E)' : 'Snare', s.x, s.y + 28, 12, s.full ? '#7fbf6a' : PALETTE.text, 'center');
      }
    }
    // Placement ghost.
    if (state.placement) {
      const p = state.player;
      ctx.globalAlpha = 0.6;
      ctx.strokeStyle = '#e8b64c';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(p.x + 44, p.y, 26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      text('Press E to place — Esc to cancel', p.x + 44, p.y - 40, 13, PALETTE.text, 'center');
    }
  }

  function drawEnemies(state) {
    for (const e of state.enemies) {
      const def = ENEMIES[e.type];
      const col = def.color;
      const flash = e.flash > 0;
      ctx.save();
      if (flash) ctx.globalAlpha = 0.6;
      // Mood ring: the state colour, readable at a glance.
      ctx.strokeStyle = def.stateColors[e.state] || '#fff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(e.x, e.y, 26, 0, Math.PI * 2);
      ctx.stroke();
      if (e.type === 'gnasher') {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.ellipse(e.x, e.y, 20, 12, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(e.x + 14, e.y - 8);
        ctx.lineTo(e.x + 26, e.y - 2);
        ctx.lineTo(e.x + 14, e.y + 2);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(e.x - 12, e.y - 10);
        ctx.lineTo(e.x - 8, e.y - 20);
        ctx.lineTo(e.x - 4, e.y - 10);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(e.x - 2, e.y - 10);
        ctx.lineTo(e.x + 2, e.y - 20);
        ctx.lineTo(e.x + 6, e.y - 10);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#e5534b';
        ctx.beginPath();
        ctx.arc(e.x + 8, e.y - 3, 2.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (e.type === 'boar') {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.ellipse(e.x, e.y, 24, 16, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#5d3a20';
        ctx.beginPath();
        ctx.arc(e.x + 18, e.y - 2, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#efe6d0';
        ctx.beginPath();
        ctx.moveTo(e.x + 22, e.y - 10);
        ctx.lineTo(e.x + 26, e.y - 20);
        ctx.lineTo(e.x + 28, e.y - 8);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(e.x + 12, e.y - 10);
        ctx.lineTo(e.x + 14, e.y - 20);
        ctx.lineTo(e.x + 18, e.y - 8);
        ctx.closePath();
        ctx.fill();
      } else if (e.type === 'murkbat') {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.ellipse(e.x, e.y, 13, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        const flap = Math.sin(state.tick * 0.5) * 8;
        ctx.beginPath();
        ctx.moveTo(e.x - 8, e.y);
        ctx.quadraticCurveTo(e.x - 26, e.y - 14 - flap, e.x - 34, e.y + 2);
        ctx.quadraticCurveTo(e.x - 20, e.y + 4, e.x - 8, e.y + 4);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(e.x + 8, e.y);
        ctx.quadraticCurveTo(e.x + 26, e.y - 14 - flap, e.x + 34, e.y + 2);
        ctx.quadraticCurveTo(e.x + 20, e.y + 4, e.x + 8, e.y + 4);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ff5a5a';
        ctx.beginPath();
        ctx.arc(e.x + 5, e.y - 2, 2, 0, Math.PI * 2);
        ctx.fill();
      } else if (e.type === 'ashwisp') {
        ctx.globalAlpha = 0.75;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(e.x, e.y - 6, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(e.x - 13, e.y - 2);
        ctx.quadraticCurveTo(e.x - 8, e.y + 18, e.x, e.y + 8);
        ctx.quadraticCurveTo(e.x + 8, e.y + 18, e.x + 13, e.y - 2);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#0e0a18';
        ctx.beginPath();
        ctx.arc(e.x - 4, e.y - 8, 2.5, 0, Math.PI * 2);
        ctx.arc(e.x + 4, e.y - 8, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.restore();
      // Health bar + name + readable AI state.
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(e.x - 24, e.y - 46, 48, 5);
      ctx.fillStyle = '#e5534b';
      ctx.fillRect(e.x - 24, e.y - 46, 48 * Math.max(0, e.hp / e.maxHp), 5);
      text(`${def.name}`, e.x, e.y - 52, 12, '#fff', 'center', 'alphabetic', 'bold');
      const stateColor = def.stateColors[e.state] || '#fff';
      ctx.fillStyle = stateColor;
      roundRect(ctx, e.x - 34, e.y - 78, 68, 17, 8);
      ctx.fill();
      text(e.state, e.x, e.y - 66, 10, '#10141c', 'center', 'alphabetic', 'bold');
      // Lunge telegraph: a red line at the player.
      if (e.state === 'LUNGE' && e.stateTimer > 0.15) {
        ctx.strokeStyle = 'rgba(229,83,75,0.8)';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(state.player.x, state.player.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  function drawPlayer(state) {
    const p = state.player;
    const bob = p.moving ? Math.sin(state.tick * 0.3) * 2 : 0;
    ctx.save();
    if (p.hurtFlash > 0 && Math.floor(p.hurtFlash * 12) % 2 === 0) ctx.globalAlpha = 0.5;
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 14, 16, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    // Cloak.
    ctx.fillStyle = PALETTE.playerCloak;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - 18 + bob);
    ctx.quadraticCurveTo(p.x - 15, p.y + 14, p.x - 11, p.y + 16);
    ctx.lineTo(p.x + 11, p.y + 16);
    ctx.quadraticCurveTo(p.x + 15, p.y + 14, p.x, p.y - 18 + bob);
    ctx.closePath();
    ctx.fill();
    // Head + hood.
    ctx.fillStyle = '#e8c39a';
    ctx.beginPath();
    ctx.arc(p.x, p.y - 16 + bob, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.playerCloak;
    ctx.beginPath();
    ctx.arc(p.x, p.y - 18 + bob, 11, Math.PI, 0);
    ctx.fill();
    // Lantern in hand: the keeper's light.
    const hasLight = p.tools.includes('lantern') || p.tools.includes('torch');
    const lx = p.x + Math.cos(p.facing) * 18;
    const ly = p.y + Math.sin(p.facing) * 10 + bob;
    if (hasLight) {
      ctx.fillStyle = '#3c3f45';
      ctx.fillRect(lx - 4, ly - 8, 8, 12);
      ctx.fillStyle = p.tools.includes('lantern') ? '#7ee0d2' : '#ffd23c';
      ctx.beginPath();
      ctx.arc(lx, ly - 2, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    // Attack swing.
    if (p.attackAnim > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 52, p.facing - 0.9, p.facing + 0.9);
      ctx.stroke();
    }
    ctx.restore();
    // Frozen by a wail: ice crystals.
    if (p.frozen > 0) {
      ctx.strokeStyle = '#7ee0d2';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 24, 0, Math.PI * 2);
      ctx.stroke();
      text('FROZEN', p.x, p.y - 34, 12, '#7ee0d2', 'center', 'alphabetic', 'bold');
    }
    // Fishing line.
    if (p.fishing > 0) {
      ctx.strokeStyle = '#c9b18a';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + 60, p.y + 10);
      ctx.stroke();
      text('Fishing…', p.x + 30, p.y - 24, 12, PALETTE.text, 'center');
    }
    text('Wren', p.x, p.y - 34, 12, '#fff', 'center', 'alphabetic', 'bold');
  }

  function drawParticles(state) {
    for (const pt of state.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.max);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.kind === 'die' ? 5 : 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawWeather(state) {
    const night = state.time >= DAY.daySeconds;
    if (state.weather === 'rain') {
      ctx.strokeStyle = 'rgba(180,200,230,0.5)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 60; i += 1) {
        const x = ((i * 173 + state.tick * 12) % (VIEW.width + 40)) - 20 + view.camX;
        const y = ((i * 97 + state.tick * 22) % (VIEW.height + 40)) - 20 + view.camY;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - 4, y + 16);
        ctx.stroke();
      }
    } else if (state.weather === 'ashfall') {
      ctx.fillStyle = 'rgba(200,190,180,0.7)';
      for (let i = 0; i < 40; i += 1) {
        const x = ((i * 211 + state.tick * 2) % (VIEW.width + 20)) - 10 + view.camX;
        const y = ((i * 131 + state.tick * 4) % (VIEW.height + 20)) - 10 + view.camY;
        ctx.beginPath();
        ctx.arc(x, y, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (state.weather === 'wind') {
      ctx.fillStyle = 'rgba(120,180,90,0.6)';
      for (let i = 0; i < 14; i += 1) {
        const x = ((i * 307 + state.tick * 26) % (VIEW.width + 60)) - 30 + view.camX;
        const y = ((i * 149) % VIEW.height) + view.camY + Math.sin(state.tick * 0.1 + i) * 8;
        ctx.beginPath();
        ctx.ellipse(x, y, 8, 3, 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    void night;
  }

  function drawNight(state) {
    const cycle = DAY.daySeconds + DAY.nightSeconds;
    let darkness = 0;
    if (state.time >= DAY.daySeconds) {
      darkness = 0.62;
      const nightT = (state.time - DAY.daySeconds) / DAY.nightSeconds;
      if (nightT < 0.08) darkness *= nightT / 0.08;
      if (nightT > 0.92) darkness *= (1 - nightT) / 0.08;
    } else if (state.time > DAY.daySeconds - 8) {
      darkness = 0.25 * ((state.time - (DAY.daySeconds - 8)) / 8);
    }
    if (darkness <= 0.01) return;
    dctx.clearRect(0, 0, VIEW.width, VIEW.height);
    dctx.fillStyle = `rgba(8, 12, 32, ${darkness})`;
    dctx.fillRect(0, 0, VIEW.width, VIEW.height);
    dctx.globalCompositeOperation = 'destination-out';
    function punch(wx, wy, radius, strength) {
      const sx = (wx - view.camX) * view.scale;
      const sy = (wy - view.camY) * view.scale;
      const g = dctx.createRadialGradient(sx, sy, 8, sx, sy, radius * view.scale);
      g.addColorStop(0, `rgba(0,0,0,${strength})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      dctx.fillStyle = g;
      dctx.beginPath();
      dctx.arc(sx, sy, radius * view.scale, 0, Math.PI * 2);
      dctx.fill();
    }
    const p = state.player;
    const lightR = p.tools.includes('lantern') ? 260 : p.tools.includes('torch') ? 170 : 90;
    punch(p.x, p.y, lightR, 0.95);
    for (const s of state.structures) {
      if ((s.kind === 'campfire' || s.kind === 'hearth') && s.lit !== false) punch(s.x, s.y, s.kind === 'hearth' ? 260 : 190, 0.9);
    }
    punch(HOLLOW.x, HOLLOW.y, 90, 0.5);
    dctx.globalCompositeOperation = 'source-over';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(dark, 0, 0, canvas.width, canvas.height);
    ctx.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    ctx.translate(-view.camX, -view.camY);
  }

  function drawHud(state, ui) {
    const p = state.player;
    ctx.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    // Top-left: the three survival meters.
    panel(ctx, 16, 14, 250, 96, 'rgba(16,20,28,0.72)', 'rgba(232,182,76,0.5)');
    meter(ctx, text, 28, 26, 226, 20, p.hp, '#e5534b', 'Health', '♥');
    meter(ctx, text, 28, 52, 226, 20, p.hunger, '#e8a04c', 'Hunger', '🍖');
    meter(ctx, text, 28, 78, 226, 20, p.warmth, '#5aa7c7', 'Warmth', '🔥');
    // Top-centre: day dial, clock and weather.
    const cycle = DAY.daySeconds + DAY.nightSeconds;
    const t = state.time / cycle;
    panel(ctx, VIEW.width / 2 - 150, 14, 300, 56, 'rgba(16,20,28,0.72)', 'rgba(232,182,76,0.5)');
    const night = state.time >= DAY.daySeconds;
    text(`Day ${state.day} — ${night ? 'Night' : 'Daylight'}`, VIEW.width / 2, 36, 17, PALETTE.text, 'center', 'alphabetic', 'bold');
    text(`${WEATHER_ICON[state.weather] || ''} ${state.weather === 'clear' ? 'Clear skies' : state.weather === 'rain' ? 'Rain' : state.weather === 'ashfall' ? 'Ashfall' : 'High wind'}`, VIEW.width / 2, 58, 13, PALETTE.muted, 'center');
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    roundRect(ctx, VIEW.width / 2 - 120, 64, 240, 4, 2);
    ctx.fill();
    ctx.fillStyle = night ? '#7e8fc7' : '#e8b64c';
    roundRect(ctx, VIEW.width / 2 - 120, 64, 240 * t, 4, 2);
    ctx.fill();
    // Top-right: current job.
    if (state.mode === 'story') {
      const job = jobProgress(state);
      panel(ctx, VIEW.width - 316, 14, 300, 76, 'rgba(16,20,28,0.72)', 'rgba(232,182,76,0.5)');
      if (job) {
        text(`Job ${state.jobs.index + 1}/12 — ${JOBS[state.jobs.index].name}`, VIEW.width - 300, 34, 14, PALETTE.gold, 'left', 'alphabetic', 'bold');
        text(job.text, VIEW.width - 300, 56, 12, PALETTE.text, 'left');
        ctx.fillStyle = 'rgba(255,255,255,0.15)';
        roundRect(ctx, VIEW.width - 300, 64, 268, 6, 3);
        ctx.fill();
        ctx.fillStyle = '#7fbf6a';
        roundRect(ctx, VIEW.width - 300, 64, 268 * Math.min(1, job.done / job.total), 6, 3);
        ctx.fill();
      } else {
        text('All jobs done — light the beacon!', VIEW.width - 300, 40, 14, PALETTE.gold, 'left', 'alphabetic', 'bold');
      }
    } else {
      panel(ctx, VIEW.width - 316, 14, 300, 76, 'rgba(16,20,28,0.72)', 'rgba(232,182,76,0.5)');
      text('Free Roam', VIEW.width - 300, 34, 14, PALETTE.gold, 'left', 'alphabetic', 'bold');
      text(`Days ${state.day} · ${state.counters.kills} creatures felled`, VIEW.width - 300, 56, 12, PALETTE.text, 'left');
    }
    // Medals count.
    text(`🏅 ${state.medals.length}/8 medals`, VIEW.width - 16, 108, 13, PALETTE.muted, 'right');

    // Bottom: inventory bar + toolbelt.
    const barW = Math.min(860, VIEW.width - 320);
    const barX = (VIEW.width - barW) / 2;
    const barY = VIEW.height - 58;
    panel(ctx, barX, barY, barW, 46, 'rgba(16,20,28,0.78)', 'rgba(232,182,76,0.5)');
    const slotW = barW / RESOURCES.length;
    RESOURCES.forEach((res, i) => {
      const x = barX + i * slotW;
      ctx.fillStyle = RESOURCE_COLORS[res];
      ctx.beginPath();
      ctx.arc(x + slotW / 2, barY + 15, 7, 0, Math.PI * 2);
      ctx.fill();
      text(RESOURCE_NAMES[res], x + slotW / 2, barY + 34, 10, PALETTE.muted, 'center');
      text(String(state.player.inv[res] || 0), x + slotW / 2, barY + 15, 11, '#fff', 'center', 'middle', 'bold');
    });
    // Toolbelt: consumables with hotkeys.
    const beltX = barX;
    const beltY = barY - 40;
    panel(ctx, beltX, beltY, 340, 32, 'rgba(16,20,28,0.78)', 'rgba(232,182,76,0.5)');
    const beltNames = ['Bandage', 'Hare', 'Fish', 'Stew', 'Tea'];
    CONSUMABLE_SLOTS.forEach((id, i) => {
      const x = beltX + 8 + i * 66;
      text(`${i + 1} ${beltNames[i]} ×${state.player.consumables[id] || 0}`, x, beltY + 21, 11, (state.player.consumables[id] || 0) > 0 ? PALETTE.text : PALETTE.muted, 'left', 'alphabetic', (state.player.consumables[id] || 0) > 0 ? 'bold' : '');
    });
    text(`Tool: ${toolLabel(p.tool)}  [Q]  ·  [C] Craft  ·  [J] Jobs  ·  [B] Bestiary`, beltX + 352, beltY + 21, 12, PALETTE.muted, 'left');
    // Equipped tool chip.
    panel(ctx, 16, VIEW.height - 58, 150, 46, 'rgba(16,20,28,0.78)', 'rgba(232,182,76,0.5)');
    text('Equipped', 28, VIEW.height - 40, 11, PALETTE.muted, 'left');
    text(toolLabel(p.tool), 28, VIEW.height - 22, 14, PALETTE.gold, 'left', 'alphabetic', 'bold');

    // Minimap.
    drawMinimap(state);

    // Toast message.
    if (state.messageTimer > 0) {
      text(state.message, VIEW.width / 2, VIEW.height - 76, 15, PALETTE.text, 'center', 'alphabetic', 'bold');
    }
    void ui;
  }

  function toolLabel(id) {
    if (id === 'hands') return 'Bare Hands';
    const map = { torch: 'Torch', stoneAxe: 'Stone Axe', stonePick: 'Stone Pickaxe', stoneSpear: 'Stone Spear', snare: 'Snare', fishingRod: 'Fishing Rod', lantern: 'Lantern', ironAxe: 'Iron Axe', ironSpear: 'Iron Spear' };
    return map[id] || id;
  }

  function drawMinimap(state) {
    const mw = 150;
    const mh = 94;
    const mx = VIEW.width - mw - 16;
    const my = VIEW.height - mh - 76;
    panel(ctx, mx, my, mw, mh, 'rgba(16,20,28,0.78)', 'rgba(232,182,76,0.5)');
    const sx = mw / WORLD.width;
    const sy = mh / WORLD.height;
    ctx.fillStyle = '#2f5d33';
    ctx.fillRect(mx + 4, my + 4, mw - 8, mh - 8);
    ctx.fillStyle = '#3f7ea6';
    for (let y = 0; y < WORLD.height; y += 160) {
      ctx.fillRect(mx + 4 + riverX(y) * sx - 3, my + 4 + y * sy, 6, 3);
    }
    ctx.fillStyle = '#6b5a44';
    ctx.beginPath();
    ctx.arc(mx + 4 + HILLTOP.x * sx, my + 4 + HILLTOP.y * sy, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3a2f52';
    ctx.beginPath();
    ctx.arc(mx + 4 + HOLLOW.x * sx, my + 4 + HOLLOW.y * sy, 6, 0, Math.PI * 2);
    ctx.fill();
    for (const s of state.structures) {
      if (s.kind === 'campfire' || s.kind === 'hearth') {
        ctx.fillStyle = '#ff7a3c';
        ctx.fillRect(mx + 4 + s.x * sx - 2, my + 4 + s.y * sy - 2, 4, 4);
      }
    }
    for (const e of state.enemies) {
      ctx.fillStyle = '#e5534b';
      ctx.fillRect(mx + 4 + e.x * sx - 2, my + 4 + e.y * sy - 2, 4, 4);
    }
    const p = state.player;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(mx + 4 + p.x * sx, my + 4 + p.y * sy, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e8b64c';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  /** Paint one frame: the world, then the HUD, then any open panel for the screen. */
  function draw(state, screen, ui) {
    const p = state.player;
    view.camX = Math.max(0, Math.min(WORLD.width - VIEW.width, p.x - VIEW.width / 2));
    view.camY = Math.max(0, Math.min(WORLD.height - VIEW.height, p.y - VIEW.height / 2));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#10141c';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    ctx.translate(-view.camX, -view.camY);
    drawGround(state);
    drawDecor(state);
    drawNodes(state);
    drawStructures(state);
    drawEnemies(state);
    drawPlayer(state);
    drawParticles(state);
    drawWeather(state);
    ctx.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    ctx.translate(-view.camX, -view.camY);
    drawNight(state);
    if (screen !== SCREEN_TITLE) drawHud(state, ui);
    // Panels draw in view space, not world space: drop the camera translate
    // before them, or the title screen lands off-screen.
    ctx.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    drawPanels(ctx, text, state, screen, ui);
  }

  /** Which inventory resource (if any) sits at view-space point (vx, vy). */
  function hitInventory(vx, vy) {
    const barW = Math.min(860, VIEW.width - 320);
    const barX = (VIEW.width - barW) / 2;
    const barY = VIEW.height - 58;
    if (vy < barY || vy > barY + 46 || vx < barX || vx > barX + barW) return null;
    const slotW = barW / RESOURCES.length;
    const i = Math.floor((vx - barX) / slotW);
    return RESOURCES[i] || null;
  }

  /** Which toolbelt slot (if any) sits at view-space point (vx, vy). */
  function hitToolbelt(vx, vy) {
    const barW = Math.min(860, VIEW.width - 320);
    const barX = (VIEW.width - barW) / 2;
    const beltY = VIEW.height - 58 - 40;
    if (vy < beltY || vy > beltY + 32 || vx < barX || vx > barX + 340) return null;
    const i = Math.floor((vx - barX - 8) / 66);
    return i >= 0 && i < CONSUMABLE_SLOTS.length ? i : null;
  }

  return { draw, screenToWorld, view, hitInventory, hitToolbelt };
}
