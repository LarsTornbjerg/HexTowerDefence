// For tests only: the same functions as run.js, but the castle is already placed on its usual
// bottom-centre tile. Tests of the castle itself import run.js directly (see castle.test.js).
import * as run from './run.js';

export * from './run.js';

function placed(state) {
  if (state && state.map.castlePlaced === false) state.map = { ...state.map, castlePlaced: true };
  return state;
}

export function startRun(...args) {
  return placed(run.startRun(...args));
}

// Wraps a function that changes the run of an app
const onApp = (change) => (app, ...args) => {
  const result = change(app, ...args);
  placed(app.state);
  return result;
};

export const beginRun = onApp(run.beginRun);
export const restartRun = onApp(run.restartRun);
export const nextStage = onApp(run.nextStage);
export const choosePick = onApp(run.choosePick);
