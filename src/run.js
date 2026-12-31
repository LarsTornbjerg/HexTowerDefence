// run.js - which screen is showing (main menu or game) and how a run starts, restarts and ends.
// Nothing here draws anything or touches the page, so it can be tested on its own.
//
// The app is a plain object:
//   screen    = 'menu' (the main menu) or 'game'
//   state     = the game state (see towers.js) while a run is going, otherwise null
//   character = the character chosen on the menu (CONFIG.characters)
//   unlocked  = the ids of the locked characters the player has unlocked
// Nothing is saved: character and unlocks last until the page is reloaded.

import { CONFIG } from './config.js';
import { generateMap, withSpawnCount, withFarthestCastle } from './generator.js';
import { randomSeed } from './rng.js';
import { createGameState } from './towers.js';
import { startTerrain } from './grid.js';
import { placeStartCheckpoints, baseCheckpoints } from './abilities.js';
import {
  pickOffers, isOffered, applyUnlockPick, applyTerrainPick, applyIncomePick, applyDamagePick,
  applyCheckpointPick,
} from './picks.js';

// The app when the page opens: on the main menu, with no run going.
export function createApp() {
  return { screen: 'menu', state: null, character: 'lerry', unlocked: new Set() };
}

// Can the player choose this character?
export function isUnlocked(app, id) {
  return !CONFIG.characters[id].locked || app.unlocked.has(id);
}

// Choose a character on the menu. Returns false (and changes nothing) for a locked one.
export function chooseCharacter(app, id) {
  if (!isUnlocked(app, id)) return false;
  app.character = id;
  return true;
}

// The seed of the map of stage `stage` in a run with seed `runSeed` (GDD: a new map every stage,
// its seed derived from the run's seed). Stage 1 uses the run seed itself, so ?seed= still gives
// the first map; later stages add the stage number. The same run seed always gives the same maps.
export function stageSeed(runSeed, stage) {
  return stage <= 1 ? runSeed : runSeed + '-stage' + stage;
}

// How many spawn points the map of stage `stage` uses (GDD: Spawn points per stage): 1 at first, a
// second one after stage 5 and a third after stage 10. The stages where the count goes up are
// CONFIG.roguelike.spawnStages (the first stage with 1, with 2 and with 3).
export function spawnsForStage(stage) {
  return CONFIG.roguelike.spawnStages.filter((first) => stage >= first).length || 1;
}

// The map for `seed`. A map is always made with the most spawn points; fewer just uses the first
// ones. Should the seed not make a map (it always does, see generator.test.js), try the next seeds
// of the same family, and never leave the player with a blank screen.
// `terrain` (see grid.js) sets how many buff, water and lava tiles the map has, and is kept on the map as map.terrain (its "stronger" levels are read from there).
function makeMap(seed, spawnCount, terrain) {
  // Maps have their own share of rock, moved up by the "more rocks" picks. They are taller than the
  // screen (roguelike.mapRows) but hold the same NUMBER of special tiles as a 12-row map, so the
  // rock share is scaled down.
  const { mapRows: rows, pathSteps, rockShare } = CONFIG.roguelike;
  const extraRocks = (terrain.rocks || 0) / (CONFIG.mapCols * rows);
  const counts = { ...terrain.counts, rows, pathSteps, rockShare: rockShare.map((share) => (share * CONFIG.mapRows) / rows + extraRocks) };
  const finish = (map) => withFarthestCastle(withSpawnCount({ ...map, terrain }, spawnCount));
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return finish(generateMap(attempt === 0 ? seed : seed + '#retry' + attempt, counts));
    } catch (error) {
      console.error(error);
    }
  }
  return finish(generateMap(randomSeed(), counts));
}

// Make a fresh game for `seed` with `character`: stage 1, and the seed is the run seed.
// state.map.seed is the seed that was really used (a different one if the given seed could not make
// a map).
export function startRun(seed, character = 'lerry') {
  const map = makeMap(seed, spawnsForStage(1), startTerrain(character));
  const state = createGameState(map, { character, runSeed: map.seed });
  placeStartCheckpoints(state);
  return state;
}

// Leave the main menu and start a run with the chosen character. Any run that was going is dropped.
export function beginRun(app, seed) {
  app.state = startRun(seed, app.character);
  app.screen = 'game';
}

// The options of the pick screen after the stage that was just cleared (GDD: Tower draw upgrades).
// Empty unless a stage is cleared. Now and then the cards are rare ones (see picks.js).
// A stage can give several picks (the bonus wave decides, see picksFor in picks.js): each one has
// its own cards, based on what was taken before it.
export function offersFor(state) {
  if (!state || state.phase !== 'stagecleared') return [];
  const { unlocked, incomePicks, damagePicks, extraCheckpoints, picksTaken: pick } = state;
  return pickOffers(state.runSeed, state.stage, state.map.terrain, { unlocked, incomePicks, damagePicks, extraCheckpoints, pick, baseCheckpoints: baseCheckpoints(state) });
}

// The player takes `option` on the pick screen: it unlocks a tower, or changes the terrain or the
// checkpoints of the later maps, the income or the tower damage. When that was the last pick of the
// stage, the next stage starts; otherwise the pick screen stays with the next set of offers.
// Refused (returns false) if the stage is not cleared or the option was not offered.
export function choosePick(app, option) {
  const old = app.state;
  if (!old || old.phase !== 'stagecleared') return false;
  if (!isOffered(offersFor(old), option)) return false;
  // The first checkpoint card ever taken unlocks Chuck Checkpoint
  if (option.kind === 'checkpoint') app.unlocked.add('chuck');
  old.unlocked = applyUnlockPick(old.unlocked, option);
  old.map = { ...old.map, terrain: applyTerrainPick(old.map.terrain, option) };
  old.incomePicks = applyIncomePick(old.incomePicks, option);
  old.damagePicks = applyDamagePick(old.damagePicks, option);
  old.extraCheckpoints = applyCheckpointPick(old.extraCheckpoints, option);
  old.picksTaken += 1;
  if (old.picksTaken < old.picksTotal) return true; // more picks to come
  return nextStage(app);
}

// The stage is cleared, so build the next one (GDD: What carries over between stages). The castle
// HP is carried over exactly (no healing), and wave numbers and the score keep counting. Everything
// else starts fresh: a new map, an empty maze, and one wave's income in gold (savings are lost).
// Returns false when the stage is not cleared yet. (The player's picks are added first, see
// choosePick.) `terrain` = the terrain of the new map (after the pick); without it the terrain stays
// as it was.
export function nextStage(app, terrain = app.state && app.state.map.terrain) {
  const old = app.state;
  if (!old || old.phase !== 'stagecleared') return false;
  const stage = old.stage + 1;
  const map = makeMap(stageSeed(old.runSeed, stage), spawnsForStage(stage), terrain);
  app.state = createGameState(map, {
    character: old.character,
    stage,
    runSeed: old.runSeed,
    wave: old.wave, // already counted up to the first wave of the new stage
    wavesSurvived: old.wavesSurvived,
    castleHp: old.castleHp,
    unlocked: old.unlocked, // the unlocked towers are carried over
    incomePicks: old.incomePicks, // so are the income picks
    damagePicks: old.damagePicks, // ... the tower damage picks
    extraCheckpoints: old.extraCheckpoints, // ... and the extra checkpoints
  });
  placeStartCheckpoints(app.state);
  return true;
}

// Restart replays the current run from stage 1, with the same maps and the same character.
export function restartRun(app) {
  app.state = startRun(app.state.runSeed, app.state.character);
}

// How many stages the player has cleared so far: stage 1 is being played, so 0.
export function stagesCleared(state) {
  return state.phase === 'stagecleared' ? state.stage : state.stage - 1;
}

// The Menu button: end the run and go back to the main menu. Nothing is kept.
export function leaveRun(app) {
  app.state = null;
  app.screen = 'menu';
}
