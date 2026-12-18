// input.js - pointer input for touch AND mouse.
//
// "Pointer events" are one browser feature that covers a finger, a mouse and a pen,
// so we write the code once and it works on a phone and on a desktop.
//
// What we report to the game (through the callbacks you pass in):
//   onPress(tile)  - a finger or mouse button went down on a tile (tile can be null)
//   onDrag(tile)   - the pointer moved onto a NEW tile while pressed
//   onRelease()    - the finger or mouse button went up
//
// `getTileAt(x, y)` is a function that turns a canvas position into a tile.

export function attachInput(canvas, getTileAt, { onPress, onDrag, onRelease }) {
  let pressed = false; // is a finger / button currently down?
  let lastTile = null; // the tile we saw most recently while pressed

  // Position of the pointer relative to the top-left of the canvas
  function positionOf(event) {
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  function sameTile(a, b) {
    if (a === null || b === null) return a === b;
    return a.col === b.col && a.row === b.row;
  }

  canvas.addEventListener('pointerdown', (event) => {
    pressed = true;
    // "Capture" keeps sending us events even if the finger leaves the canvas
    canvas.setPointerCapture(event.pointerId);
    const pos = positionOf(event);
    lastTile = getTileAt(pos.x, pos.y);
    onPress(lastTile);
  });

  canvas.addEventListener('pointermove', (event) => {
    if (!pressed) return; // we ignore a mouse that is only hovering (GDD: no hover states)
    const pos = positionOf(event);
    const tile = getTileAt(pos.x, pos.y);
    if (!sameTile(tile, lastTile)) {
      lastTile = tile;
      onDrag(tile);
    }
  });

  function stop() {
    if (!pressed) return;
    pressed = false;
    lastTile = null;
    onRelease();
  }
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);
}
