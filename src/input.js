// input.js - the lowest layer of pointer input, for touch AND mouse.
//
// "Pointer events" are one browser feature that covers a finger, a mouse and a pen,
// so we write the code once and it works on a phone and on a desktop.
//
// This file only reports raw presses. What a press MEANS (a tap, a drag, a drop) is decided
// in controller.js. Every callback gets { x, y, pointerType, target }, where x and y are the
// position on the PAGE (clientX / clientY), even if the finger has left the element, and
// target is the exact element that was pressed (so a tray can tell which tile it was).
//
//   onDown(info)    a finger or mouse button went down on the element
//   onMove(info)    the pointer moved while pressed (a mouse that only hovers is ignored)
//   onUp(info)      the finger or mouse button went up
//   onCancel(info)  the browser took the touch away (for example a phone call)

export function attachGestures(element, { onDown, onMove, onUp, onCancel }) {
  let activeId = null; // we follow ONE finger at a time; a second finger is ignored

  function infoOf(event) {
    return { x: event.clientX, y: event.clientY, pointerType: event.pointerType, target: event.target };
  }

  element.addEventListener('pointerdown', (event) => {
    if (activeId !== null) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return; // left button only
    activeId = event.pointerId;
    // "Capture" keeps sending us events even if the finger leaves the element
    element.setPointerCapture(event.pointerId);
    onDown(infoOf(event));
  });

  element.addEventListener('pointermove', (event) => {
    if (event.pointerId !== activeId) return;
    onMove(infoOf(event));
  });

  element.addEventListener('pointerup', (event) => {
    if (event.pointerId !== activeId) return;
    activeId = null;
    onUp(infoOf(event));
  });

  element.addEventListener('pointercancel', (event) => {
    if (event.pointerId !== activeId) return;
    activeId = null;
    onCancel(infoOf(event));
  });

  // A long press on a phone would open a context menu and cancel our drag. Block that.
  element.addEventListener('contextmenu', (event) => event.preventDefault());
}
