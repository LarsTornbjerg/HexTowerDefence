// run.js - which screen is showing (main menu or game) and how a run starts, restarts and ends.
// Nothing here draws anything or touches the page, so it can be tested on its own.
//
// The app is a plain object:
//   screen = 'menu' (the main menu) or 'game'
//   state  = the game state (see towers.js) while a run is going, otherwise null
//
// GDD (Main menu): Play starts the roguelike mode, Endless starts the endless mode. Each button
// starts a fresh run, and nothing is saved.

import { CONFIG } from './config.js';
import { generateMap, withSpawnCount, withFarthestCastle } from './generator.js';
import { randomSeed } from './rng.js';
import { createGameState } from './towers.js';
import { startTerrain } from './grid.js';
import { placeStartCheckpoints } from './abilities.js';
import {
  pickOffers, isOffered, applyPick, applyTerrainPick, applyExtraTowerPick, applyDamagePick, applyCheckpointPick,
} from './picks.js';

export const MODE = { ROGUELIKE: 'roguelike', ENDLESS: 'endless' };

// The app when the page opens: on the main menu, with no run going.
export function createApp() {
  return { screen: 'menu', state: null };
}

// The seed of the map of stage `stage` in a run with seed `runSeed` (GDD: a new map every stage,
// its seed derived from the run's seed). Stage 1 uses the run seed itself, so ?seed= still gives
// the first map; later stages add the stage number. The same run seed always gives the same maps.
export function stageSeed(runSeed, stage) {
  return stage <= 1 ? runSeed : runSeed + '-stage' + stage;
}

// How many spawn points the map of stage `stage` uses in roguelike mode (GDD: Spawn points per
// stage): 1 at first, a second one after stage 5 and a third after stage 10. The stages where the
// count goes up are CONFIG.roguelike.spawnStages (the first stage with 1, with 2 and with 3).
export function spawnsForStage(stage) {
  return CONFIG.roguelike.spawnStages.filter((first) => stage >= first).length || 1;
}

// How many spawn points a run starts with. Endless mode uses the number the Spawns button chose.
// Roguelike mode sets the number by stage (the Spawns button is not shown there).
export function spawnCountFor(mode, chosenCount, stage = 1) {
  return mode === MODE.ENDLESS ? chosenCount : spawnsForStage(stage);
}

// The Spawns button is for endless mode only, because roguelike mode sets the spawn points by stage.
export function showsSpawnsButton(mode) {
  return mode === MODE.ENDLESS;
}

// The map for `seed`. A map is always made with the most spawn points; fewer just uses the first
// ones. Should the seed not make a map (it always does, see generator.test.js), try the next seeds
// of the same family, and never leave the player with a blank screen.
// `terrain` (roguelike mode only, see grid.js) sets how many buff, water and lava tiles the map
// has, and is kept on the map as map.terrain (its "stronger" levels are read from there).
function makeMap(seed, spawnCount, terrain = null) {
  // Roguelike maps also have their own share of rock (half as much as endless maps)
  // The "more rocks" picks move that share up by the extra number of tiles.
  // They are taller too (roguelike.mapRows) but hold the same NUMBER of special tiles as a
  // 12-row map, so the rock share is scaled down.
  const { mapRows: rows, pathSteps, rockShare } = CONFIG.roguelike;
  const extraRocks = terrain ? (terrain.rocks || 0) / (CONFIG.mapCols * rows) : 0;
  const counts = terrain
    ? { ...terrain.counts, rows, pathSteps, rockShare: rockShare.map((share) => (share * CONFIG.mapRows) / rows + extraRocks) }
    : null;
  const finish = (map) => withFarthestCastle(withSpawnCount(terrain ? { ...map, terrain } : map, spawnCount));
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return finish(generateMap(attempt === 0 ? seed : seed + '#retry' + attempt, counts));
    } catch (error) {
      console.error(error);
    }
  }
  return finish(generateMap(randomSeed(), counts));
}

// Make a fresh game for `seed` in `mode`. Returns the game state; state.map.seed is the seed that
// was really used (a different one if the given seed could not make a map). In roguelike mode this
// is stage 1, and the seed is the run seed.
export function startRun(mode, seed, chosenSpawnCount) {
  const terrain = mode === MODE.ROGUELIKE ? startTerrain() : null; // 1 buff, 1 water and 1 lava tile
  const map = makeMap(seed, spawnCountFor(mode, chosenSpawnCount, 1), terrain);
  const state = createGameState(map, mode, { runSeed: map.seed });
  if (mode === MODE.ROGUELIKE) placeStartCheckpoints(state);
  return state;
}

// Leave the main menu and start a run. Any run that was going is dropped.
export function beginRun(app, mode, seed, chosenSpawnCount) {
  app.state = startRun(mode, seed, chosenSpawnCount);
  app.screen = 'game';
}

// The options of the pick screen after the stage that was just cleared (GDD: Tower draw upgrades).
// Empty unless a roguelike stage is cleared. Tower options, terrain options and the upgrades (one
// more tower per wave, tower damage, one more checkpoint) are mixed. A stage can give several picks (the bonus wave decides, see
// picksFor in picks.js): each one has its own offers, based on what was taken before it.
export function offersFor(state) {
  if (!state || state.mode !== MODE.ROGUELIKE || state.phase !== 'stagecleared') return [];
  return pickOffers(state.runSeed, state.stage, state.pool, state.map.terrain, runOf(state));
}

// What the pick offers need to know about the run besides the pool and the terrain.
function runOf(state) {
  const { extraTowers, damagePicks, extraCheckpoints, picksTaken: pick } = state;
  return { extraTowers, damagePicks, extraCheckpoints, pick };
}

// The player takes `option` on the pick screen: it changes the draw pool, the terrain or the
// checkpoints of the later maps, the towers per wave or the tower damage. When that was the last pick of the stage (the stage gave
// `picksTotal`), the next stage starts; otherwise the pick screen stays with the next set of offers.
// Refused (returns false) if the stage is not cleared or the option was not offered.
export function choosePick(app, option) {
  const old = app.state;
  if (!old || old.mode !== MODE.ROGUELIKE || old.phase !== 'stagecleared') return false;
  if (!isOffered(old.runSeed, old.stage, old.pool, option, old.map.terrain, runOf(old))) return false;
  old.pool = applyPick(old.pool, option);
  old.map = { ...old.map, terrain: applyTerrainPick(old.map.terrain, option) };
  old.extraTowers = applyExtraTowerPick(old.extraTowers, option);
  old.damagePicks = applyDamagePick(old.damagePicks, option);
  old.extraCheckpoints = applyCheckpointPick(old.extraCheckpoints, option);
  old.picksTaken += 1;
  if (old.picksTaken < old.picksTotal) return true; // more picks to come
  return nextStage(app);
}

// Roguelike mode: the stage is cleared, so build the next one (GDD: What carries over between
// stages). The castle HP is carried over exactly (no healing), and wave numbers and the score
// keep counting. Everything else starts fresh: a new map, an empty maze, and a tray with 2 towers
// drawn from the draw pool. Returns false when the stage is not cleared yet. (The player's pick
// is added to the pool first, see choosePick.) `terrain` = the terrain of the new map (after the
// pick); without it the terrain stays as it was.
export function nextStage(app, terrain = app.state && app.state.map.terrain) {
  const old = app.state;
  if (!old || old.mode !== MODE.ROGUELIKE || old.phase !== 'stagecleared') return false;
  const stage = old.stage + 1;
  const map = makeMap(stageSeed(old.runSeed, stage), spawnsForStage(stage), terrain);
  app.state = createGameState(map, old.mode, {
    stage,
    runSeed: old.runSeed,
    wave: old.wave, // already counted up to the first wave of the new stage
    wavesSurvived: old.wavesSurvived,
    castleHp: old.castleHp,
    pool: old.pool, // the draw pool is carried over, with the picks already added
    extraTowers: old.extraTowers, // so is the number of extra towers per wave
    damagePicks: old.damagePicks, // ... the tower damage picks
    extraCheckpoints: old.extraCheckpoints, // ... and the extra checkpoints
  });
  placeStartCheckpoints(app.state);
  return true;
}

// Restart replays the current run from the start: the same map from wave 1 (endless), and the
// same run from stage 1 with the same maps (roguelike).
export function restartRun(app) {
  if (app.state.mode === MODE.ROGUELIKE) {
    app.state = startRun(MODE.ROGUELIKE, app.state.runSeed);
  } else {
    app.state = createGameState(app.state.map, app.state.mode);
  }
}

// How many stages the player has cleared so far (roguelike mode): stage 1 is being played, so 0.
export function stagesCleared(state) {
  return state.phase === 'stagecleared' ? state.stage : state.stage - 1;
}

// The Menu button: end the run and go back to the main menu. Nothing is kept.
export function leaveRun(app) {
  app.state = null;
  app.screen = 'menu';
}
