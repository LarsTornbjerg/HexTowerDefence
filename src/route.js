// route.js - the route line: dashes that flow from the spawn portal towards the castle.
// Where a route walks the same way twice in opposite directions (down to a checkpoint and up
// again), the two directions are drawn side by side, so both can be followed. The enemies are
// drawn walking on this same line (see render.js).

const key = (tile) => tile.col + ',' + tile.row;

// For each step of a route (tile i to tile i + 1): is the same step also walked backwards?
export function twoWaySteps(route) {
  const steps = new Set();
  for (let i = 0; i + 1 < route.length; i++) steps.add(key(route[i]) + '>' + key(route[i + 1]));
  return route.slice(1).map((to, i) => steps.has(key(to) + '>' + key(route[i])));
}

// The line for a route, as one entry for every tile: { in, out, turn }. The line arrives at the
// tile in `in` and leaves it from `out`, so an enemy walking from one tile to the next is on the
// line from the first one's `out` to the second one's `in`. The two are the same point, except
// where the route turns right back: there `turn` describes the half circle between them.
// `centers` = the screen position of each tile of the route, `twoWay` = the result of
// twoWaySteps, `shift` = how far a two-way step is moved to the side. It moves to the walker's
// left, so the way there and the way back end up on opposite sides.
export function linePoints(centers, twoWay, shift) {
  // Each step as its own short line, moved to the side if it is two-way
  const lines = twoWay.map((both, i) => {
    const a = centers[i];
    const b = centers[i + 1];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const dx = (b.x - a.x) / length;
    const dy = (b.y - a.y) / length;
    const side = both ? shift : 0;
    const move = (p) => ({ x: p.x + dy * side, y: p.y - dx * side });
    return { from: move(a), to: move(b), dx, dy, both };
  });
  if (lines.length === 0) return [];

  const single = (point) => ({ in: point, out: point, turn: null });

  // Join the short lines: at a corner they meet where they would cross
  const points = [single(lines[0].from)];
  for (let i = 1; i < lines.length; i++) {
    const before = lines[i - 1];
    const after = lines[i];
    const cross = before.dx * after.dy - before.dy * after.dx;
    if (Math.abs(cross) > 0.1) {
      const t = ((after.from.x - before.to.x) * after.dy - (after.from.y - before.to.y) * after.dx) / cross;
      points.push(single({ x: before.to.x + before.dx * t, y: before.to.y + before.dy * t }));
    } else if (before.dx * after.dx + before.dy * after.dy < 0 && before.both && after.both) {
      // Turning right back: a half circle from one side to the other, bulging onwards
      const start = Math.atan2(before.to.y - centers[i].y, before.to.x - centers[i].x);
      points.push({ in: before.to, out: after.from, turn: { center: centers[i], radius: shift, start } });
    } else {
      // Straight on: stay on the two-way side, so that line is parallel to the other one all the
      // way, and let the one-way step slant over to it
      points.push(single(after.both ? after.from : before.to));
    }
  }
  points.push(single(lines[lines.length - 1].to));
  return points;
}

// Draw a group of routes (each a list of points) as dashed lines. `dash` and `gap` are the
// lengths of a dash and of the space after it, `flow` = how far the dashes have moved, all in
// pixels.
export function drawDashedRoutes(ctx, lists, { width, color, dash, gap, flow }) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.setLineDash([dash, gap]);
  ctx.lineDashOffset = -(flow % (dash + gap));
  for (const points of lists) {
    ctx.beginPath();
    points.forEach((p, i) => {
      if (i === 0) ctx.moveTo(p.in.x, p.in.y);
      else ctx.lineTo(p.in.x, p.in.y);
      if (p.turn) ctx.arc(p.turn.center.x, p.turn.center.y, p.turn.radius, p.turn.start, p.turn.start + Math.PI);
    });
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;

  // The half circles where a route turns back are drawn again, unbroken: they are so small that
  // they would vanish in the gaps between the dashes
  for (const { turn } of lists.flat()) {
    if (!turn) continue;
    ctx.beginPath();
    ctx.arc(turn.center.x, turn.center.y, turn.radius, turn.start, turn.start + Math.PI);
    ctx.stroke();
  }
}
