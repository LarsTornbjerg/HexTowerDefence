// combat.js - the fight: waves, Grunts, shots, castle damage. Nothing here draws anything.
//
// HOW A WAVE GOES (GDD: Core loop, Enemies and waves):
//   1. startWave()      the player taps "Start wave": the build phase ends, the enemy phase begins.
//   2. step()           the game moves forward in small fixed steps: Grunts appear, walk, towers
//                       shoot, Grunts that reach the castle hurt it.
//   3. the wave ends    when every Grunt is dead or has arrived. The player gets towers and
//                       the build phase starts again. If the castle is at 0 HP: game over.
//
// Time is counted in GAME seconds. The 2x speed button just feeds more game seconds per real
// second (see advance), so the fight plays out exactly the same at 1x and 2x.

import { CONFIG } from './config.js';
import { tileIndex, tileFromIndex } from './grid.js';
import { distance } from './hex.js';
import { towerRange } from './towers.js';
import { pickActiveSpawns } from './spawns.js';

// --- Numbers that depend on the wave -------------------------------------------

// How many Grunts wave number `wave` has (GDD: 6 + 2 x wave number).
export function waveSize(wave) {
  return CONFIG.wave.baseCount + CONFIG.wave.perWave * wave;
}

// A Grunt's full health in wave number `wave` (GDD: 30, growing 12% per wave, compounding).
export function gruntHealth(wave) {
  return CONFIG.grunt.hp * Math.pow(1 + CONFIG.grunt.hpGrowth, wave - 1);
}

// Seconds a Grunt needs to walk onto a tile of this terrain type.
function stepSeconds(type) {
  return CONFIG.walkTime[type] / CONFIG.grunt.tilesPerSecond;
}

// --- Starting a wave -----------------------------------------------------------

// The build phase ends and the wave begins. Returns false if a wave cannot start now.
export function startWave(state) {
  if (state.phase !== 'build') return false;

  // Only the spawn points that are active in this wave send Grunts (see spawns.js), and the
  // Grunts of the wave are shared out evenly between them (GDD). The first ones get the
  // extra Grunt when the count does not divide evenly. All active spawn points send at once.
  const total = waveSize(state.wave);
  const active = state.activeSpawns.filter((index) => index < state.map.spawns.length);
  const count = active.length;
  state.spawners = [];
  for (let i = 0; i < count; i++) {
    state.spawners.push({
      route: state.routes[active[i]].route, // fixed for the whole wave: towers cannot move now
      remaining: Math.floor(total / count) + (i < total % count ? 1 : 0),
      timer: 0, // seconds until the next Grunt (0 = right away, so the first one appears at once)
    });
  }

  state.phase = 'enemy';
  state.enemies = [];
  state.shots = [];
  state.cooldowns = new Map();
  state.timeBank = 0;
  return true;
}

// --- The speed toggle ----------------------------------------------------------

// Switch to the next speed (1x -> 2x -> 1x). Returns the new speed.
export function toggleSpeed(state) {
  const options = CONFIG.speedOptions;
  const next = (options.indexOf(state.speed) + 1) % options.length;
  state.speed = options[next];
  return state.speed;
}

// --- Where a Grunt is ------------------------------------------------------------

// A Grunt walks along its route, from one tile centre to the next.
//   from = the tile it left, to = the tile it is walking onto, t = how far (0 to 1)
export function enemyPosition(enemy) {
  return { from: enemy.route[enemy.leg - 1], to: enemy.route[enemy.leg], t: enemy.progress };
}

// The tile a Grunt counts as standing on: the one it left, until it is halfway across.
function enemyTile(enemy) {
  const { from, to, t } = enemyPosition(enemy);
  return t < 0.5 ? from : to;
}

// How much route cost a Grunt still has to walk. Smaller = further along (GDD: targeting).
// (Stepping from tile A to tile B costs B's terrain cost, and field[A] = field[B] + that cost.)
function remainingCost(state, enemy) {
  const { from, to, t } = enemyPosition(enemy);
  const stepCost = state.field[tileIndex(from.col, from.row)] - state.field[tileIndex(to.col, to.row)];
  return state.field[tileIndex(from.col, from.row)] - t * stepCost;
}

// --- One step of the game --------------------------------------------------------

// Move the fight forward by `dt` game seconds.
export function step(state, dt) {
  if (state.phase !== 'enemy') return;

  spawnGrunts(state, dt);
  for (const enemy of state.enemies) walk(state, enemy, dt);
  state.enemies = state.enemies.filter((e) => !e.gone);
  fireTowers(state, dt);
  state.enemies = state.enemies.filter((e) => !e.gone);

  // The little visual effects count down, and old shots disappear
  for (const enemy of state.enemies) enemy.flash = Math.max(0, enemy.flash - dt);
  state.castleFlash = Math.max(0, state.castleFlash - dt);
  for (const shot of state.shots) shot.age += dt;
  state.shots = state.shots.filter((s) => s.age < CONFIG.shotDuration);

  checkWaveEnd(state);
}

// New Grunts leave each spawn point one after another (GDD: one every 0.8 seconds).
function spawnGrunts(state, dt) {
  const health = gruntHealth(state.wave);
  for (const spawner of state.spawners) {
    if (spawner.remaining <= 0) continue;
    spawner.timer -= dt;
    if (spawner.timer > 0) continue;
    state.enemies.push({
      id: state.nextEnemyId++,
      route: spawner.route,
      leg: 1, // the index in route of the tile it is walking onto
      progress: 0, // how far across that step (0 to 1)
      hp: health,
      maxHp: health,
      flash: 0,
      gone: false,
    });
    spawner.remaining -= 1;
    spawner.timer += CONFIG.wave.spawnInterval;
  }
}

// Move one Grunt along its route for `dt` seconds.
function walk(state, enemy, dt) {
  let timeLeft = dt;
  while (timeLeft > 0 && !enemy.gone) {
    const tile = enemy.route[enemy.leg];
    const type = state.map.tiles[tile.row][tile.col];
    const seconds = stepSeconds(type);
    const needed = (1 - enemy.progress) * seconds; // time to finish this step

    if (timeLeft < needed) {
      enemy.progress += timeLeft / seconds;
      return;
    }

    // It arrives on the tile
    timeLeft -= needed;
    enemy.progress = 0;
    enemy.leg += 1;

    if (type === 'lava') {
      // GDD: 10% of max HP for each lava tile entered
      enemy.hp -= enemy.maxHp * CONFIG.grunt.lavaDamage;
      enemy.flash = CONFIG.hitFlash;
      if (enemy.hp <= 0) enemy.gone = true;
    }
    if (!enemy.gone && enemy.leg >= enemy.route.length) {
      // The last tile of the route is the castle
      state.castleHp = Math.max(0, state.castleHp - CONFIG.grunt.castleDamage);
      state.castleFlash = CONFIG.hitFlash;
      enemy.gone = true;
    }
  }
}

// Every tower with a Grunt in range shoots at the one furthest along its route.
function fireTowers(state, dt) {
  // Sorted, so towers act in the same order every time
  const towers = [...state.towers].sort((a, b) => a - b);
  for (const index of towers) {
    const cooldown = Math.max(0, (state.cooldowns.get(index) || 0) - dt);
    state.cooldowns.set(index, cooldown);
    if (cooldown > 0) continue;

    const tile = tileFromIndex(index);
    const range = towerRange(state.map, tile.col, tile.row);

    // The target: the Grunt in range with the least route left (GDD: furthest along its route)
    let target = null;
    let targetLeft = Infinity;
    for (const enemy of state.enemies) {
      if (enemy.gone) continue;
      const at = enemyTile(enemy);
      if (distance(tile.col, tile.row, at.col, at.row) > range) continue;
      const left = remainingCost(state, enemy);
      if (left < targetLeft) {
        target = enemy;
        targetLeft = left;
      }
    }
    if (!target) continue;

    // Shoot: the hit lands at once, and a short line is drawn for a moment
    state.shots.push({ from: tile, at: enemyPosition(target), age: 0 });
    target.hp -= CONFIG.tower.damage;
    target.flash = CONFIG.hitFlash;
    if (target.hp <= 0) target.gone = true;
    state.cooldowns.set(index, 1 / CONFIG.tower.shotsPerSecond);
  }
}

// Is the wave over, or the game?
function checkWaveEnd(state) {
  if (state.castleHp <= 0) {
    // The castle fell during this wave, so this wave does not count as survived
    state.phase = 'gameover';
    state.wavesSurvived = state.wave - 1;
    state.shots = [];
    return;
  }
  const comingLater = state.spawners.some((s) => s.remaining > 0);
  if (comingLater || state.enemies.length > 0) return;

  // Every Grunt is dead or has arrived: the build phase starts, with new towers
  state.wavesSurvived = state.wave;
  state.wave += 1;
  state.activeSpawns = pickActiveSpawns(state.map, state.wave, state.activeSpawns); // who attacks next
  state.stock += CONFIG.towersPerWave;
  state.phase = 'build';
  state.shots = [];
  // The effects only count down while a wave runs, so clear them now. Otherwise a hit on the
  // very last tick leaves the castle tinted red for the whole build phase.
  state.castleFlash = 0;
}

// --- Real time -> game time ----------------------------------------------------

// Called every screen frame with the real seconds since the last frame. It turns them into
// game steps of CONFIG.tick seconds, as many as the speed (1x or 2x) asks for.
export function advance(state, realSeconds) {
  if (state.phase !== 'enemy') return;
  // After a phone sleeps or a tab is hidden the gap can be huge: never catch up with all of it
  state.timeBank += Math.min(realSeconds, 0.25) * state.speed;
  while (state.timeBank >= CONFIG.tick && state.phase === 'enemy') {
    state.timeBank -= CONFIG.tick;
    step(state, CONFIG.tick);
  }
}
