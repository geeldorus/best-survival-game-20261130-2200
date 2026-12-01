// Tiny shared canvas helpers: cached fonts, text, rounded panels and meter bars.
// Both the world renderer and the menu panels draw through these, so the HUD and
// the menus share one look.

import { FONT } from './config.js';

export function makeText(ctx) {
  const fonts = new Map();
  function text(value, x, y, size, color, align = 'left', baseline = 'alphabetic', weight = '') {
    const key = `${weight}${size}`;
    if (!fonts.has(key)) fonts.set(key, `${weight ? weight + ' ' : ''}${size}px ${FONT}`);
    ctx.font = fonts.get(key);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = baseline;
    ctx.fillText(value, x, y);
  }
  return text;
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function panel(ctx, x, y, w, h, fill = 'rgba(16, 20, 28, 0.88)', edge = '#e8b64c') {
  roundRect(ctx, x, y, w, h, 10);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 2;
  ctx.stroke();
}

/** A labelled meter bar: label, value 0..100, colour, with a dark track. */
export function meter(ctx, text, x, y, w, h, value, color, label, icon) {
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fill();
  const frac = Math.max(0, Math.min(1, value / 100));
  if (frac > 0) {
    ctx.fillStyle = color;
    roundRect(ctx, x + 2, y + 2, Math.max(6, (w - 4) * frac), h - 4, (h - 4) / 2);
    ctx.fill();
  }
  text(icon, x + 8, y + h / 2 + 1, 13, '#fff', 'left', 'middle', 'bold');
  text(label, x + 28, y + h / 2 + 1, 12, '#fff', 'left', 'middle', 'bold');
  text(String(Math.round(value)), x + w - 8, y + h / 2 + 1, 12, '#fff', 'right', 'middle', 'bold');
}
