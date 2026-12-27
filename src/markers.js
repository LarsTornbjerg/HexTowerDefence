// markers.js - the places on the map that enemies come from and go to: the castle, the spawn
// portals and the checkpoints. The castle is the biggest and brightest of the three, because it is
// what the player defends; checkpoints are small so they are not mistaken for it.

import { CONFIG } from './config.js';
import { hexCorners } from './hex.js';
import { sprite } from './sprites.js';

// The castle: a picture on a pale stone floor that fills most of the tile
export function drawCastle(ctx, x, y, size) {
  const colors = CONFIG.colors;
  const corners = hexCorners(x, y, size * 0.92);
  ctx.beginPath();
  corners.forEach((c, i) => (i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y)));
  ctx.closePath();
  ctx.fillStyle = colors.castle;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = colors.castleEdge;
  ctx.stroke();

  const castle = sprite('castle');
  if (!castle) return;
  const h = size * 1.7; // a little taller than the floor, so the towers stick up
  const w = (h * castle.naturalWidth) / castle.naturalHeight;
  ctx.drawImage(castle, x - w / 2, y - h * 0.55, w, h);
}

// A spawn portal: an upright oval gate with a swirl in it. `active` = it sends Grunts this wave
// (bright, with a glow); otherwise it is small and dim.
export function drawPortal(ctx, x, y, size, active) {
  const colors = CONFIG.colors;
  const color = active ? colors.spawn : colors.spawnIdle;
  const rx = size * (active ? 0.5 : 0.4);
  const ry = size * (active ? 0.68 : 0.54);
  const oval = (grow) => {
    ctx.beginPath();
    ctx.ellipse(x, y, rx + grow, ry + grow, 0, 0, Math.PI * 2);
  };

  if (active) {
    oval(size * 0.16);
    ctx.fillStyle = colors.spawnGlow;
    ctx.fill();
  }
  oval(0);
  ctx.fillStyle = colors.spawnInside;
  ctx.fill();
  ctx.lineWidth = Math.max(2, size * 0.14);
  ctx.strokeStyle = color;
  ctx.stroke();

  // The swirl: two curved arms
  ctx.lineWidth = Math.max(1.5, size * 0.09);
  ctx.lineCap = 'round';
  for (const start of [0, Math.PI]) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx * 0.52, ry * 0.52, 0, start, start + Math.PI * 0.65);
    ctx.stroke();
  }
}

// A checkpoint: a small flag standing on the grass. With a `number` (the fixed visiting order) it
// is a small numbered disc instead.
export function drawCheckpoint(ctx, x, y, size, number = null) {
  const colors = CONFIG.colors;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (number !== null) {
    ctx.beginPath();
    ctx.arc(x, y, size * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = colors.checkpoint;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = colors.checkpointEdge;
    ctx.stroke();
    ctx.fillStyle = colors.checkpointMark;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold ' + Math.round(size * 0.55) + 'px system-ui, sans-serif';
    ctx.fillText(String(number), x, y + 1);
    return;
  }

  const poleX = x - size * 0.2;
  // The pole, with a dark edge
  for (const [width, color] of [[Math.max(4, size * 0.17), colors.checkpointEdge], [Math.max(2, size * 0.08), colors.checkpointMark]]) {
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(poleX, y - size * 0.48);
    ctx.lineTo(poleX, y + size * 0.42);
    ctx.stroke();
  }
  // The pennant
  ctx.beginPath();
  ctx.moveTo(poleX, y - size * 0.48);
  ctx.lineTo(x + size * 0.4, y - size * 0.24);
  ctx.lineTo(poleX, y);
  ctx.closePath();
  ctx.fillStyle = colors.checkpoint;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = colors.checkpointEdge;
  ctx.stroke();
}
