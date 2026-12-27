// towerart.js - the towers that have pictures. So far only the Arrow tower: a gun turret on a
// stone plate that turns towards the enemy it shoots. Level 1 has one barrel, level 2 two
// barrels and level 3 three barrels. The other types are still drawn as a shape
// with a letter (see render.js).

import { sprite } from './sprites.js';

// Which way each turret points, in radians (0 = up), by the tile it stands on ("col,row")
const aim = new Map();

export function hasArt(typeId) {
  return typeId === 'arrow' && !!sprite('plate') && !!sprite('turret') && !!sprite('turret2');
}

// Turn the turrets towards their latest shots. `centerOf` and `pointOnRoute` give screen
// positions. In the build phase every turret points up again (towers may have been moved).
export function aimTurrets(state, centerOf, pointOnRoute) {
  if (state.phase === 'build') aim.clear();
  for (const shot of state.shots) {
    const from = centerOf(shot.from.col, shot.from.row);
    const to = pointOnRoute(shot.at);
    aim.set(shot.from.col + ',' + shot.from.row, Math.atan2(to.y - from.y, to.x - from.x) + Math.PI / 2);
  }
}

// A level 3 turret: the body of the level 2 picture with three barrels of our own in place of its
// two. `box` = the width of the picture. The other numbers are pixels in a 128 px picture,
// measured from its centre.
function drawTripleTurret(ctx, box) {
  const px = box / 128;
  const picture = sprite('turret2');
  const cut = 46 / 128; // the barrels of the picture are above this share of its height
  ctx.drawImage(picture, 0, cut * picture.naturalHeight, picture.naturalWidth, (1 - cut) * picture.naturalHeight,
    -box / 2, -box / 2 + cut * box, box, (1 - cut) * box);

  ctx.shadowColor = 'transparent'; // a shadow between the barrels would blur them into one
  ctx.lineWidth = 4 * px;
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#b4b4b4';
  ctx.strokeStyle = '#5f5f5f';
  for (const [x, top] of [[-22, -50], [0, -56], [22, -50]]) {
    ctx.fillRect((x - 7) * px, top * px, 14 * px, (-12 - top) * px);
    ctx.strokeRect((x - 7) * px, top * px, 14 * px, (-12 - top) * px);
  }
}

// Draw the tower centred on (x, y). `size` = the hex size, `tile` = where it stands (not given for
// a tower that is being dragged: it points up). `level` = 1, 2 or 3.
export function drawTurretTower(ctx, x, y, size, tile, level = 1) {
  // Both pictures have the same empty margin, so they share one size. 1.65 keeps the whole
  // tower inside its hex, also while the turret turns.
  const box = size * 1.65;
  ctx.save();
  // A dark shadow around both pictures, so the tower stands out on the grass.
  // (The turrets are Kenney's green and red ones, recoloured blue.)
  ctx.shadowColor = 'rgba(11, 14, 19, 0.8)';
  ctx.shadowBlur = size * 0.12;
  ctx.drawImage(sprite('plate'), x - box / 2, y - box / 2, box, box);
  ctx.translate(x, y);
  ctx.rotate((tile && aim.get(tile.col + ',' + tile.row)) || 0);
  if (level >= 3) drawTripleTurret(ctx, box);
  else ctx.drawImage(sprite(level === 2 ? 'turret2' : 'turret'), -box / 2, -box / 2, box, box);
  ctx.restore();
}
