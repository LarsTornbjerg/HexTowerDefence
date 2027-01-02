// render.js - everything that is DRAWN on the canvas.
// The ground is drawn by terrain.js; everything on top of it is shapes and text drawn in code.

import { CONFIG } from './config.js';
import { hexToPixel, hexCorners, hexWidth, mapPixelSize, rangeRadius, mapRows } from './hex.js';
import { tileFromIndex } from './grid.js';
import { towerRange, towerTypeAt, levelAt, levelOfIndex, upgradedLevel } from './towers.js';
import { enemyPosition } from './combat.js';
import { attacks, typeOf } from './towertypes.js';
import { tilesAround, speedMultiplier } from './effects.js';
import { drawTile } from './terrain.js';
import { twoWaySteps, linePoints, drawDashedRoutes } from './route.js';
import { hasArt, aimTurrets, drawTurretTower } from './towerart.js';
import { drawCastle, drawPortal, drawCheckpointNumber } from './markers.js';
import { tileProgress } from './reveal.js';
import { boosterSpawnIndex } from './spawns.js';

// Work out how big to draw the map so it fits the space we have.
// `width` and `height` are the canvas size in CSS pixels.
// The screen shows CONFIG.mapRows rows. A taller map scrolls up and down inside that window.
// Returns { size, offsetX, offsetY, viewTop, viewHeight, maxScroll, scrollY }:
//   size    = hex corner distance in pixels (see hex.js)
//   offsetX = where the map starts from the left, offsetY = from the top (it moves when scrolling)
//   viewTop, viewHeight = the window the map is seen through
//   scrollY = how far down the map has been scrolled, 0 to maxScroll pixels
export function computeLayout(width, height) {
  const rows = Math.min(mapRows(), CONFIG.mapRows); // the rows on screen
  const margin = CONFIG.mapMargin;
  const availableW = width - 2 * margin;
  const availableH = height - 2 * margin;

  // Pick the biggest hex size that fits BOTH the width and the height.
  // (mapPixelSize is proportional to size, so we measure it for size 1 and scale.)
  const unit = mapPixelSize(1, rows);
  const size = Math.min(availableW / unit.width, availableH / unit.height);

  // Centre the map in the free space.
  const used = mapPixelSize(size, rows);
  const offsetX = (width - used.width) / 2;
  const offsetY = (height - used.height) / 2;

  // Warn (in the browser console) if the hexes are too small to tap comfortably.
  if (hexWidth(size) < CONFIG.minHexWidth) {
    console.warn(
      'Hexes are only ' + hexWidth(size).toFixed(1) + ' px wide (wanted at least ' +
        CONFIG.minHexWidth + ' px).'
    );
  }

  const maxScroll = Math.max(0, mapPixelSize(size).height - used.height);
  return { size, offsetX, offsetY, viewTop: offsetY, viewHeight: used.height, maxScroll, scrollY: 0 };
}

// Scroll the map so it is `scrollY` pixels down (kept inside the map).
export function setScroll(layout, scrollY) {
  layout.scrollY = Math.max(0, Math.min(layout.maxScroll, scrollY));
  layout.offsetY = layout.viewTop - layout.scrollY;
}

// Is this screen height inside the window the map is seen through?
export function isInView(y, layout) {
  return layout.maxScroll === 0 || (y >= layout.viewTop && y <= layout.viewTop + layout.viewHeight);
}

// Turn a screen position (relative to the canvas) into a position on the map area,
// ready to be given to pixelToHex.
export function screenToMap(x, y, layout) {
  return { x: x - layout.offsetX, y: y - layout.offsetY };
}

// Draw one hexagon path (does not fill or stroke it yet).
function hexPath(ctx, centerX, centerY, size) {
  const corners = hexCorners(centerX, centerY, size);
  ctx.beginPath();
  ctx.moveTo(corners[0].x, corners[0].y);
  for (let i = 1; i < 6; i++) {
    ctx.lineTo(corners[i].x, corners[i].y);
  }
  ctx.closePath();
}

// A pill shape (a rectangle with fully round ends), for the length badge.
// (ctx.roundRect does the same but is missing on older phone browsers.)
function pillPath(ctx, x, y, w, h) {
  const r = h / 2;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(x + r, y + h);
  ctx.arc(x + r, y + r, r, Math.PI / 2, (3 * Math.PI) / 2);
  ctx.closePath();
}

// The outline of a tower's shape (does not fill or stroke it yet). Every type has its own
// shape (CONFIG.towerTypes[...].shape), so the types are told apart by shape and letter as well
// as by colour. r = how far the shape reaches from its centre.
function shapePath(ctx, shape, x, y, r) {
  ctx.beginPath();
  if (shape === 'circle') {
    ctx.arc(x, y, r, 0, Math.PI * 2);
    return;
  }
  let points;
  if (shape === 'square') {
    const h = r * 0.85;
    points = [[-h, -h], [h, -h], [h, h], [-h, h]];
  } else if (shape === 'diamond') {
    points = [[0, -r * 1.15], [r, 0], [0, r * 1.15], [-r, 0]];
  } else if (shape === 'triangle') {
    points = [[0, -r * 1.1], [r * 1.05, r * 0.85], [-r * 1.05, r * 0.85]];
  } else if (shape === 'star') {
    // 5 points: a long and a short corner take turns around the centre
    points = [];
    for (let i = 0; i < 10; i++) {
      const reach = i % 2 === 0 ? r * 1.2 : r * 0.55;
      const angle = -Math.PI / 2 + (Math.PI / 5) * i;
      points.push([reach * Math.cos(angle), reach * Math.sin(angle)]);
    }
  } else if (shape === 'drop') {
    // A water drop: pointed at the top, round at the bottom
    points = [[0, -1.2], [0.5, -0.4], [0.9, 0.2], [0.9, 0.6], [0.6, 1], [0, 1.1], [-0.6, 1], [-0.9, 0.6], [-0.9, 0.2], [-0.5, -0.4]]
      .map(([dx, dy]) => [dx * r, dy * r]);
  } else {
    // hexagon
    points = [0, 1, 2, 3, 4, 5].map((i) => [r * Math.cos((Math.PI / 3) * i), r * Math.sin((Math.PI / 3) * i)]);
  }
  points.forEach(([dx, dy], i) => (i === 0 ? ctx.moveTo(x + dx, y + dy) : ctx.lineTo(x + dx, y + dy)));
  ctx.closePath();
}

// A tower of type `typeId`: its shape in colour `fill`, with its letter on it (debug art).
function drawTowerShape(ctx, x, y, size, fill, typeId) {
  const type = CONFIG.towerTypes[typeId];
  const r = size * 0.55;
  shapePath(ctx, type.shape, x, y, r);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = CONFIG.colors.towerOutline;
  ctx.stroke();
  ctx.fillStyle = CONFIG.colors.towerOutline;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold ' + Math.round(size * 0.62) + 'px system-ui, sans-serif';
  ctx.fillText(type.letter, x, y + (type.shape === 'triangle' ? r * 0.22 : 0) + 1);
}

// The bonus enemy: a round target (rings that turn white for a moment when hit) with the damage
// the towers have dealt to it written above it. A stunned or slowed one gets the same thick outline
// as a Grunt.
function drawBonusEnemy(ctx, x, y, radius, enemy, damage) {
  const colors = CONFIG.colors;
  const hit = enemy.flash > 0;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = hit ? colors.flash : colors.bonus;
  ctx.fill();
  const slowed = enemy.slowTime > 0;
  ctx.lineWidth = enemy.stun > 0 || slowed ? 4 : 2;
  ctx.strokeStyle = enemy.stun > 0 ? colors.stunned : slowed ? colors.slowed : colors.gruntOutline;
  ctx.stroke();
  // The rings of the target
  ctx.lineWidth = 2;
  ctx.strokeStyle = hit ? colors.bonus : colors.bonusRing;
  for (const share of [0.62, 0.3]) {
    ctx.beginPath();
    ctx.arc(x, y, radius * share, 0, Math.PI * 2);
    ctx.stroke();
  }
  // The damage so far, in a dark box so it can be read on any tile
  const text = String(Math.round(damage));
  ctx.font = 'bold ' + Math.max(12, Math.round(radius * 0.9)) + 'px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const boxW = ctx.measureText(text).width + 10;
  const boxH = Math.max(16, radius * 1.1);
  const boxY = y - radius - boxH / 2 - 3;
  ctx.fillStyle = colors.gruntHpBack;
  ctx.fillRect(x - boxW / 2, boxY - boxH / 2, boxW, boxH);
  ctx.fillStyle = colors.bonusText;
  ctx.fillText(text, x, boxY + 1);
}

// An enemy: an angry smiley centred on (x, y). The boss is a big one with a frown, a Grunt a small
// one with a straight mouth. `radius` = the size of its face, `fill` = the colour of the face
// (white while it is flashing from a hit).
function drawFace(ctx, x, y, radius, fill, boss) {
  // The thinnest a line of the face may be: finer on a Grunt, which is half the size
  const minLine = boss ? 2.5 : 1.5;
  const colors = CONFIG.colors;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  // The outline of the face is drawn by the caller (it changes colour when stunned or slowed)

  ctx.lineCap = 'round';
  // Angry eyebrows: each slopes DOWN towards the nose (the left one runs from high-left to low-right)
  ctx.lineWidth = Math.max(minLine, radius * 0.18);
  ctx.strokeStyle = colors.bossBrow;
  ctx.beginPath();
  ctx.moveTo(x - radius * 0.7, y - radius * 0.55);
  ctx.lineTo(x - radius * 0.12, y - radius * 0.22);
  ctx.moveTo(x + radius * 0.7, y - radius * 0.55);
  ctx.lineTo(x + radius * 0.12, y - radius * 0.22);
  ctx.stroke();

  // Eyes, tucked under the brows
  ctx.fillStyle = colors.bossFace;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(x + side * radius * 0.36, y - radius * 0.02, radius * 0.14, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.lineWidth = Math.max(minLine, radius * 0.17);
  ctx.strokeStyle = colors.bossFace;
  ctx.beginPath();
  if (boss) {
    // A frown: the upper half of a circle, so the corners of the mouth point down
    ctx.arc(x, y + radius * 0.68, radius * 0.4, Math.PI * 1.15, Math.PI * 1.85);
  } else {
    ctx.moveTo(x - radius * 0.38, y + radius * 0.45);
    ctx.lineTo(x + radius * 0.38, y + radius * 0.45);
  }
  ctx.stroke();
}

// The booster's badge: a white double arrow on a dark green dot
function drawArrows(ctx, x, y, radius) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = '#1f8f4e';
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = radius * 0.28;
  for (const dx of [-0.35, 0.2]) {
    ctx.beginPath();
    ctx.moveTo(x + (dx - 0.1) * radius, y - radius * 0.5);
    ctx.lineTo(x + (dx + 0.35) * radius, y);
    ctx.lineTo(x + (dx - 0.1) * radius, y + radius * 0.5);
    ctx.stroke();
  }
}

// Draw the whole scene.
//   ctx    = the canvas drawing context
//   width/height = canvas size in CSS pixels
//   layout = result of computeLayout
//   state  = the game state (see towers.js): map, towers, routes
//   view   = what to show on top of the game:
//     selectedTower   the tapped tower { col, row } or null (its range is shown)
//     infoTile        the tapped tile without a tower { col, row } or null (outlined)
//     previewRoutes   routes to show instead of the real ones (while dragging) or null
//     drag            null, or while dragging a tower:
//                     { fromTile, type, ghost: {x, y}, target, check, overTray }
export function draw(ctx, width, height, layout, state, view) {
  const colors = CONFIG.colors;
  const { size, offsetX, offsetY } = layout;
  const { map } = state;
  const drag = view.drag;

  // Background
  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, width, height);

  // Helper: centre of a tile on the screen
  function centerOf(col, row) {
    const p = hexToPixel(col, row, size);
    return { x: p.x + offsetX, y: p.y + offsetY };
  }

  // Helper: the points of the line along a route (see route.js), worked out once per drawing
  const lineCache = new Map();
  function lineOf(route) {
    if (!lineCache.has(route)) {
      const centers = route.map((tile) => centerOf(tile.col, tile.row));
      lineCache.set(route, linePoints(centers, twoWaySteps(route), size * CONFIG.routeShift));
    }
    return lineCache.get(route);
  }

  // Helper: the screen position of a Grunt (or a shot's target) between two tiles. An enemy walks
  // on its route line; anything without a route is between the tile centres.
  function pointOnRoute({ from, to, t, route, leg }) {
    const a = route ? lineOf(route)[leg - 1].out : centerOf(from.col, from.row);
    const b = route ? lineOf(route)[leg].in : centerOf(to.col, to.row);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }

  // A tall map is only seen through its window
  ctx.save();
  if (layout.maxScroll > 0) {
    ctx.beginPath();
    ctx.rect(0, layout.viewTop, width, layout.viewHeight);
    ctx.clip();
  }

  // While a new map is appearing (see reveal.js) a tile may not be there yet: 0 to 1
  const shownPart = (tile) => (view.reveal ? tileProgress(view.reveal, tile.col, tile.row) : 1);

  // 1. Every tile: its ground (see terrain.js)
  for (let row = 0; row < mapRows(); row++) {
    for (let col = 0; col < CONFIG.mapCols; col++) {
      const part = shownPart({ col, row });
      if (part <= 0) continue;
      const c = centerOf(col, row);
      ctx.globalAlpha = part; // a new tile fades in and grows
      drawTile(ctx, c.x, c.y, size * (0.6 + 0.4 * part), map.tiles[row][col]);
    }
  }
  ctx.globalAlpha = 1;

  // 1c. Speed tiles (an enemy ability) get a white lightning bolt, so they are told apart by shape as well as by colour
  const bolt = [[0.15, -0.55], [-0.35, 0.08], [-0.03, 0.08], [-0.15, 0.55], [0.35, -0.1], [0.03, -0.1]];
  ctx.fillStyle = colors.speedMark;
  for (let row = 0; row < mapRows(); row++) {
    for (let col = 0; col < CONFIG.mapCols; col++) {
      if (map.tiles[row][col] !== 'speed') continue;
      const c = centerOf(col, row);
      ctx.beginPath();
      bolt.forEach(([dx, dy], i) => (i === 0 ? ctx.moveTo(c.x + dx * size, c.y + dy * size) : ctx.lineTo(c.x + dx * size, c.y + dy * size)));
      ctx.closePath();
      ctx.fill();
    }
  }

  // 3. Range of the tower being dragged (around the tile it would land on) or of the tapped
  //    tower. Every tower shows it the same way: a tint on each tile it reaches, and a clear
  //    outline that follows the edges of those tiles. (Arrow and Mortar: the tiles they can
  //    shoot at. Buffing, Frost and Stun: the tiles they affect.)
  //    The game measures range in whole tiles (hex distance): a Grunt is in range when the
  //    tile it stands on is one of these tiles. So the outline is drawn on tile edges.
  const rangeCenter = drag && drag.target ? drag.target : view.selectedTower;
  const rangeType = drag && drag.target ? drag.type : rangeCenter && towerTypeAt(state, rangeCenter);
  if (rangeCenter && rangeType && rangeType !== 'castle') {
    // The level matters for the Lure tower only (a bigger radius). A tower dragged onto one of its
    // own type shows the radius it would have after the upgrade.
    let rangeLevel = rangeCenter ? levelAt(state, rangeCenter) : 1;
    if (drag && drag.target) {
      rangeLevel = drag.fromTile ? levelAt(state, drag.fromTile) : 1;
      if (drag.check && drag.check.upgrade) rangeLevel = upgradedLevel(state, drag.target, drag.fromTile);
    }
    const range = towerRange(map, rangeCenter.col, rangeCenter.row, rangeType, rangeLevel);
    for (const tile of tilesAround(rangeCenter.col, rangeCenter.row, range)) {
      const c = centerOf(tile.col, tile.row);
      hexPath(ctx, c.x, c.y, size);
      ctx.fillStyle = colors.rangeTint[rangeType];
      ctx.fill();
    }
    // The area = the tiles it reaches plus its own tile. Its outline is every tile edge that has
    // a tile of the area on one side only (the edge of the map counts as "outside").
    const area = [{ col: rangeCenter.col, row: rangeCenter.row }, ...tilesAround(rangeCenter.col, rangeCenter.row, range)];
    const centers = area.map((tile) => centerOf(tile.col, tile.row));
    const isInArea = (x, y) => centers.some((c) => Math.hypot(c.x - x, c.y - y) < size * 0.2);
    ctx.beginPath();
    for (const c of centers) {
      const corners = hexCorners(c.x, c.y, size);
      for (let i = 0; i < 6; i++) {
        const a = corners[i];
        const b = corners[(i + 1) % 6];
        // The tile on the other side of this edge has its centre at the mirror image of ours
        const neighborX = a.x + b.x - c.x;
        const neighborY = a.y + b.y - c.y;
        if (isInArea(neighborX, neighborY)) continue;
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
    }
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // A dark line under a bright one keeps the outline clear on every terrain colour.
    // Towers that attack have a blue outline, the others the colour of their type.
    ctx.lineWidth = 5;
    ctx.strokeStyle = colors.rangeOutlineShadow;
    ctx.stroke();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = attacks(rangeType) ? colors.rangeOutline : colors.towerTypes[rangeType];
    ctx.stroke();
  }

  // 4. The route from each spawn point to the castle, with its length badge.
  //    While dragging, this is the preview route for the tower's new place.
  //    During a wave the route fades (GDD: art) and the badges are left out.
  const routes = view.previewRoutes || state.routes;
  const building = state.phase === 'build';
  //    The spawn points that send Grunts this wave get the bright white route. The others get a
  //    thinner grey one, so the player can see where Grunts may come from in later waves.
  //    The grey routes are drawn FIRST, so the white route is always on top of them.
  ctx.globalAlpha = building ? 1 : 0.3;

  // The dashes flow towards the castle (see route.js). The idle routes are drawn first.
  const flow = (performance.now() / 1000) * size * CONFIG.routeFlow;
  function drawRoutes(list, width, color) {
    const lines = list.map(({ route }) => lineOf(route));
    drawDashedRoutes(ctx, lines, { width, color, dash: size * 0.36, gap: size * 0.3, flow });
  }
  const isActive = (_, index) => state.activeSpawns.includes(index);
  // (no routes until the whole map has appeared)
  if (!view.reveal) {
    drawRoutes(routes.filter((r, i) => !isActive(r, i)), Math.max(1.5, size * 0.05), colors.routeIdle);
    drawRoutes(routes.filter(isActive), Math.max(2, size * 0.07), colors.route);
  }
  // 4a. Castle, checkpoints and spawn portals (see markers.js). They are drawn on top of the
  //     route lines, so they stay easy to see (the length badges go on top of them).
  ctx.globalAlpha = 1; // only the route lines fade during a wave
  const castleAt = centerOf(map.castle.col, map.castle.row);
  if (shownPart(map.castle) >= 1) drawCastle(ctx, castleAt.x, castleAt.y, size);
  // Checkpoints (an enemy ability) are drawn as tiles (terrain.js). In the fixed order they also
  // get the number that says when each one is visited.
  if (CONFIG.enemyAbilities.checkpoint.order === 'fixed' && !view.reveal) {
    (map.checkpoints || []).forEach((tile, i) => {
      const c = centerOf(tile.col, tile.row);
      drawCheckpointNumber(ctx, c.x, c.y, size, i + 1);
    });
  }
  // A spawn portal that sends Grunts this wave is bright red. The others are dim (GDD: every
  // spawn point is marked in advance).
  map.spawns.forEach((spawn, i) => {
    if (shownPart(spawn) < 1) return;
    const c = centerOf(spawn.col, spawn.row);
    drawPortal(ctx, c.x, c.y, size, state.activeSpawns.includes(i), i === boosterSpawnIndex(map, state.stage));
  });

  // The badge sits near the middle of the route and shows its length in time units.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // The badge sits on the middle tile of the route and shows its length in time units.
  ctx.font = 'bold ' + Math.round(size * 0.55) + 'px system-ui, sans-serif';
  for (const [index, { route, cost }] of (building && !view.reveal ? routes : []).entries()) {
    if (!state.activeSpawns.includes(index)) continue; // badges only for the active spawn points
    const twoWay = twoWaySteps(route);
    const half = (route.length - 2) / 2;
    let step = Math.floor(half);
    twoWay.forEach((both, i) => {
      if (!both && (twoWay[step] || Math.abs(i - half) < Math.abs(step - half))) step = i;
    });
    const a = centerOf(route[step].col, route[step].row);
    const b = centerOf(route[step + 1].col, route[step + 1].row);
    const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const label = String(cost);
    const badgeW = ctx.measureText(label).width + size * 0.5;
    const badgeH = size * 0.8;
    pillPath(ctx, c.x - badgeW / 2, c.y - badgeH / 2, badgeW, badgeH);
    ctx.fillStyle = colors.badgeFill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = colors.routeOutline;
    ctx.stroke();
    ctx.fillStyle = colors.badgeText;
    ctx.fillText(label, c.x, c.y + 1);
  }
  ctx.globalAlpha = 1;

  // 4b. The castle flashes red for a moment when a Grunt arrives
  if (state.castleFlash > 0) {
    const c = centerOf(map.castle.col, map.castle.row);
    hexPath(ctx, c.x, c.y, size);
    ctx.fillStyle = colors.castleHit;
    ctx.fill();
  }

  // 5. The towers. A tower being dragged from the map leaves a dashed circle behind.
  aimTurrets(state, centerOf, pointOnRoute);
  for (const [index, typeId] of state.towers) {
    const tile = tileFromIndex(index);
    const c = centerOf(tile.col, tile.row);
    const isLifted = drag && drag.fromTile && drag.fromTile.col === tile.col && drag.fromTile.row === tile.row;
    if (isLifted) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, size * 0.55, 0, Math.PI * 2);
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = colors.tower;
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      if (hasArt(typeId)) drawTurretTower(ctx, c.x, c.y, size, tile, levelOfIndex(state, index));
      else drawTowerShape(ctx, c.x, c.y, size, colors.towerTypes[typeId], typeId);
      // An upgraded tower has one white dot per level along its bottom (level 2 = 2, level 3 = 3).
      // A tower with pictures shows its level in the picture instead.
      const level = levelOfIndex(state, index);
      for (let i = 0; i < level && level > 1 && !hasArt(typeId); i++) {
        const dx = (i - (level - 1) / 2) * size * 0.3;
        ctx.beginPath();
        ctx.arc(c.x + dx, c.y + size * 0.55, size * 0.11, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = colors.towerOutline;
        ctx.stroke();
      }
      // A small gold "+" shows that a Buffing tower makes this tower attack (or pulse) faster
      if ((attacks(typeId) || typeOf(typeId).pulse) && speedMultiplier(state, tile) > 1) {
        const bx = c.x + size * 0.45;
        const by = c.y - size * 0.45;
        ctx.beginPath();
        ctx.arc(bx, by, size * 0.22, 0, Math.PI * 2);
        ctx.fillStyle = colors.towerTypes.buffing;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = colors.towerOutline;
        ctx.stroke();
        ctx.fillStyle = colors.towerOutline;
        ctx.font = 'bold ' + Math.round(size * 0.36) + 'px system-ui, sans-serif';
        ctx.fillText('+', bx, by + 1);
      }
    }
  }

  // 5b. The shots: a short line from the tower to where the Grunt was hit
  ctx.lineCap = 'round';
  for (const shot of state.shots) {
    const from = centerOf(shot.from.col, shot.from.row);
    const to = pointOnRoute(shot.at);
    // Arrow shots are white; a Mortar shell is thicker and has the Mortar's colour; the many
    // small Water shots are thin and blue
    ctx.lineWidth = shot.type === 'mortar' ? 5 : shot.type === 'water' ? 2 : 3;
    ctx.strokeStyle = shot.type === 'mortar' || shot.type === 'water' ? colors.towerTypes[shot.type] : colors.shot;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  }

  // 5b2. Rings: where a Mortar shell landed, and the pulse of a Stun tower. They grow and fade.
  for (const effect of state.effects) {
    const p = pointOnRoute(effect.at);
    const k = Math.min(1, effect.age / CONFIG.ringDuration);
    // The booster's wave also lights up every tile it reaches
    if (effect.kind === 'rally') {
      ctx.globalAlpha = 0.45 * (1 - k);
      ctx.fillStyle = colors.boostWave;
      for (const tile of [effect.tile, ...tilesAround(effect.tile.col, effect.tile.row, effect.radius)]) {
        const c = centerOf(tile.col, tile.row);
        hexPath(ctx, c.x, c.y, size);
        ctx.fill();
      }
    }
    ctx.beginPath();
    ctx.arc(p.x, p.y, rangeRadius(effect.radius) * hexWidth(size) * (0.5 + 0.5 * k), 0, Math.PI * 2);
    ctx.globalAlpha = 1 - k;
    ctx.lineWidth = 4;
    ctx.strokeStyle = effect.kind === 'blast' ? (effect.type === 'water' ? colors.waterBlast : colors.blast)
      : effect.kind === 'boost' ? colors.boosted : effect.kind === 'rally' ? colors.boostWave : colors.pulse;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // 5c. The Grunts: yellow smileys (white for a moment when hit) with a small health bar
  for (const enemy of state.enemies) {
    const p = pointOnRoute(enemyPosition(enemy));
    if (enemy.bonus) {
      drawBonusEnemy(ctx, p.x, p.y, size * 0.55, enemy, state.bonusDamage);
      continue; // no health bar: it cannot die
    }
    // The boss is twice as big as a Grunt and has an angry face
    const radius = size * (enemy.boss ? 0.62 : 0.4);
    const skin = enemy.booster ? colors.booster : enemy.boss ? colors.boss : colors.grunt;
    drawFace(ctx, p.x, p.y, radius, enemy.flash > 0 ? colors.flash : skin, enemy.boss);
    // drawFace leaves the mouth as the current path: trace the face again for the outline below
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    // A stunned Grunt has a thick purple outline, a Grunt slowed by a Water tower a thick blue one, a boosted one a pink one
    const slowed = enemy.slowTime > 0;
    const boosted = enemy.boostTime > 0;
    ctx.lineWidth = enemy.stun > 0 || slowed || boosted ? 4 : 2;
    ctx.strokeStyle = enemy.stun > 0 ? colors.stunned : slowed ? colors.slowed : boosted ? colors.boosted : colors.gruntOutline;
    ctx.stroke();
    // The booster wears a double arrow on a green dot
    if (enemy.booster) drawArrows(ctx, p.x + radius * 0.8, p.y + radius * 0.6, radius * 0.45);

    const barW = size * (enemy.boss ? 1.3 : 0.8);
    const barH = Math.max(3, size * 0.1);
    const barX = p.x - barW / 2;
    const barY = p.y - radius - barH - 2;
    ctx.fillStyle = colors.gruntHpBack;
    ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);
    ctx.fillStyle = colors.gruntHpFill;
    ctx.fillRect(barX, barY, barW * Math.max(0, enemy.hp / enemy.maxHp), barH);
  }

  // 6. The tapped tower, or the tapped tile whose description shows: a thick white outline
  const outlined = view.selectedTower || view.infoTile;
  if (outlined) {
    const c = centerOf(outlined.col, outlined.row);
    hexPath(ctx, c.x, c.y, size - 1);
    ctx.lineWidth = 3;
    ctx.strokeStyle = colors.selected;
    ctx.stroke();
  }

  // 7. While dragging: the target tile turns green (allowed) or red (refused),
  //    and the tower itself follows the finger, one hex above it.
  if (drag) {
    let ghostColor = colors.ghostNeutral;
    if (drag.target && drag.check) {
      const c = centerOf(drag.target.col, drag.target.row);
      hexPath(ctx, c.x, c.y, size);
      ctx.fillStyle = drag.check.ok ? colors.valid : colors.invalid;
      ctx.fill();
      ghostColor = drag.check.ok ? colors.ghostValid : colors.ghostInvalid;
    }
    ctx.restore(); // the dragged tower itself may be outside the map window
    if (hasArt(drag.type)) {
      // A disc in the ghost colour under the turret says whether it may be dropped here
      ctx.beginPath();
      ctx.arc(drag.ghost.x, drag.ghost.y, size * 0.75, 0, Math.PI * 2);
      ctx.fillStyle = ghostColor;
      ctx.fill();
      drawTurretTower(ctx, drag.ghost.x, drag.ghost.y, size, null, drag.fromTile ? levelAt(state, drag.fromTile) : 1);
    } else {
      drawTowerShape(ctx, drag.ghost.x, drag.ghost.y, size, ghostColor, drag.type);
    }
  } else {
    ctx.restore();
  }

  // A thin bar at the right edge shows which part of a tall map is on screen
  if (layout.maxScroll > 0) {
    const total = layout.viewHeight + layout.maxScroll;
    ctx.fillStyle = colors.scrollBar;
    ctx.fillRect(width - 4, layout.viewTop + (layout.scrollY / total) * layout.viewHeight, 3, (layout.viewHeight / total) * layout.viewHeight);
  }
}
