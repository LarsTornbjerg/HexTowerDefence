// terrain.js - what each kind of ground looks like. Every kind has its own shape on top of its
// colour, so the player can tell them apart at a glance.

import { CONFIG } from './config.js';
import { hexCorners, hexWidth } from './hex.js';
import { sprite } from './sprites.js';

// Lava cracks, as lines of points measured from the tile centre (1 = the hex size)
const CRACKS = [
  [[-0.6, -0.2], [-0.25, -0.05], [-0.1, -0.4], [0.2, -0.55]],
  [[-0.25, -0.05], [0.05, 0.2], [0.45, 0.1], [0.62, -0.15]],
  [[0.05, 0.2], [-0.1, 0.45], [-0.35, 0.55]],
];

function hexPath(ctx, x, y, size) {
  const corners = hexCorners(x, y, size);
  ctx.beginPath();
  corners.forEach((c, i) => (i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y)));
  ctx.closePath();
}

// A picture centred on (x, y), `w` pixels wide, keeping its own proportions
function drawCentered(ctx, image, x, y, w) {
  const h = (w * image.naturalHeight) / image.naturalWidth;
  ctx.drawImage(image, x - w / 2, y - h / 2, w, h);
}

// Water: rows of little waves
function drawWaves(ctx, x, y, size) {
  const wave = sprite('wave');
  if (!wave) return;
  for (const [dx, dy] of [[-0.28, -0.35], [0.28, 0.02], [-0.22, 0.4]]) {
    drawCentered(ctx, wave, x + dx * size, y + dy * size, size * 0.7);
  }
}

// Lava: glowing cracks
function drawCracks(ctx, x, y, size) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2, size * 0.11);
  ctx.strokeStyle = CONFIG.colors.lavaCrack;
  ctx.beginPath();
  for (const line of CRACKS) {
    line.forEach(([dx, dy], i) => (i === 0 ? ctx.moveTo(x + dx * size, y + dy * size) : ctx.lineTo(x + dx * size, y + dy * size)));
  }
  ctx.stroke();
}

// Buff tile: "+1" inside a ring (a tower here reaches 1 tile further)
function drawBuffMark(ctx, x, y, size) {
  ctx.lineWidth = Math.max(2, size * 0.1);
  ctx.strokeStyle = CONFIG.colors.buffMark;
  ctx.beginPath();
  ctx.arc(x, y, size * 0.62, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = CONFIG.colors.buffMark;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold ' + Math.round(size * 0.7) + 'px system-ui, sans-serif';
  ctx.fillText('+1', x, y + 1);
}

// Checkpoint: chequered like a finish line, inside a rim of the tile's own orange
function drawChequers(ctx, x, y, size) {
  const square = size * 0.34;
  ctx.save();
  hexPath(ctx, x, y, size * 0.8);
  ctx.clip();
  ctx.fillStyle = CONFIG.colors.checkpointMark;
  for (let col = -3; col < 3; col++) {
    for (let row = -3; row < 3; row++) {
      if ((col + row) % 2 === 0) ctx.fillRect(x + col * square, y + row * square, square, square);
    }
  }
  ctx.restore();
}

// Draw one tile of kind `kind` (see CONFIG.terrainCost) centred on (x, y).
export function drawTile(ctx, x, y, size, kind) {
  const colors = CONFIG.colors;
  const grass = sprite('grass');
  const rock = sprite('rock');

  // The flat colour first. Rock is a boulder lying on grass, so it gets the grass colour once
  // the boulder picture is there.
  hexPath(ctx, x, y, size);
  ctx.fillStyle = kind === 'rock' && rock ? colors.normal : colors[kind];
  ctx.fill();

  if (grass && (kind === 'normal' || kind === 'rock')) {
    // 1 pixel bigger than the hex, so no gaps show between tiles
    ctx.drawImage(grass, x - hexWidth(size) / 2 - 0.5, y - size - 0.5, hexWidth(size) + 1, size * 2 + 1);
  }

  ctx.lineWidth = 1;
  ctx.strokeStyle = colors.tileOutline;
  hexPath(ctx, x, y, size);
  ctx.stroke();

  if (kind === 'rock' && rock) drawCentered(ctx, rock, x, y - size * 0.08, size * 1.3);
  else if (kind === 'water') drawWaves(ctx, x, y, size);
  else if (kind === 'lava') drawCracks(ctx, x, y, size);
  else if (kind === 'buff') drawBuffMark(ctx, x, y, size);
  else if (kind === 'checkpoint') drawChequers(ctx, x, y, size);
}
