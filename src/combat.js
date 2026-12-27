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
import { tileFromIndex, tileIndex, walkSeconds, lavaDamagePerSecond } from './grid.js';
import { routeLeft } from './pathing.js';
import { distance } from './hex.js';
import { towerRange, addToTray, levelOfIndex } from './towers.js';
import { picksFor } from './picks.js';
import { pickSpawnsFor, pickBonusSpawn, isBossWave } from './spawns.js';
import { useEnemyAbility } from './abilities.js';
import { typeOf, attacks, drawTowerTypes, levelFactor } from './towertypes.js';
import { damageMultiplier, slowAt } from './effects.js';
import { damageBonusFactor } from './picks.js';

// --- Numbers that depend on the wave -------------------------------------------

// The wave number that sets the size and strength of the wave being fought. In endless mode it is
// the wave number. In roguelike mode it starts again at 1 in every stage (GDD: Meta game), so
// stage 2 begins with small, weak waves again; its Grunts start a little stronger and grow faster
// instead (see gruntHealth).
export function waveInStage(state) {
  if (state.mode !== 'roguelike') return state.wave;
  return ((state.wave - 1) % CONFIG.roguelike.stageWaves) + 1;
}

// The steps of the difficulty curve that wave number `wave` stands for. Endless mode: just the wave
// itself. Roguelike mode: CONFIG.roguelike.wavesMerged of them (wave 2 of a stage = steps 3 and 4
// when 2 are merged), so a stage of 5 waves covers the curve of the old 10-wave stage.
function curveSteps(wave, mode) {
  const merged = mode === 'roguelike' ? CONFIG.roguelike.wavesMerged : 1;
  const steps = [];
  for (let i = (wave - 1) * merged + 1; i <= wave * merged; i++) steps.push(i);
  return steps;
}

// How many Grunts one step of the curve has: 4 + 2 x step number (GDD).
function stepSize(step) {
  return CONFIG.wave.baseCount + CONFIG.wave.perWave * step;
}

// How many enemies the wave has: 4 + 2 x wave number Grunts (GDD) (in roguelike mode the sum over
// the merged steps of the curve), or just the one boss in a boss wave (every 10th wave in Endless
// mode, the last wave of a stage in roguelike mode). `wave` = the number from waveInStage.
export function waveSize(wave, mode = 'endless') {
  if (isBossWave(wave, mode)) return 1;
  return curveSteps(wave, mode).reduce((sum, step) => sum + stepSize(step), 0);
}

// The boss's full health in boss wave number `wave` (a waveInStage number) of stage `stage`: as
// many Grunts' worth as CONFIG.boss says. In roguelike mode that is a Grunt of the LAST step of the
// curve the boss wave stands for (step 10 with 5 waves of 2 steps), not an average with the one before.
export function bossHealth(wave, stage = 1, mode = 'endless') {
  const last = curveSteps(wave, mode).pop();
  return curveHealth(last, stage, mode) * CONFIG.boss.hpMultiplier;
}

// The warning in the build phase before a boss wave, or null.
// `spawns` = how many spawn points send a boss (roguelike mode: all of them).
export function bossNotice(wave, mode = 'endless', spawns = 1) {
  if (isBossWave(wave, mode)) {
    if (mode === 'roguelike' && spawns > 1) {
      return 'Boss wave! A boss comes from each of the ' + spawns + ' spawn points, each with 1/' + spawns + ' of the health.';
    }
    return 'Boss wave! One big boss comes, and it is tough.';
  }
  if (isBossWave(wave + 1, mode)) return 'Next wave: a boss!';
  return null;
}

// A Grunt's full health in wave number `wave` (a waveInStage number) of stage `stage`.
// Endless mode (the default): 30, growing 14% per wave, compounding (GDD).
// Roguelike mode (`mode` = 'roguelike'): both numbers come from the stage (CONFIG.roguelike):
//   the starting health is 12 in stage 1 and 1 more for every later stage (12, 13, 14 ...), and
//   the growth per step is 22% in stage 1 and 2 points more for every later stage (22%, 24%, 26% ...).
//   All of it is multiplied by CONFIG.roguelike.healthMultiplier (the boss follows, see bossHealth).
// Roguelike mode: a wave stands for several steps of the curve (CONFIG.roguelike.wavesMerged). Its
// Grunts have the average health of those steps, weighted by how many Grunts each step has, so the
// total health of the wave is the sum of the steps' total health.
export function gruntHealth(wave, stage = 1, mode = 'endless') {
  const steps = curveSteps(wave, mode);
  let grunts = 0;
  let total = 0;
  for (const step of steps) {
    const count = mode === 'roguelike' ? stepSize(step) : 1;
    grunts += count;
    total += count * curveHealth(step, stage, mode);
  }
  return total / grunts;
}

// A Grunt's health at step `step` of the difficulty curve (see gruntHealth).
function curveHealth(step, stage, mode) {
  let start = CONFIG.grunt.hp;
  let growth = CONFIG.grunt.hpGrowth;
  if (mode === 'roguelike') {
    const r = CONFIG.roguelike;
    start = (r.gruntStartHp + r.gruntStartHpPerStage * (stage - 1)) * r.healthMultiplier;
    growth = r.gruntWaveGrowth + r.gruntWaveGrowthPerStage * (stage - 1);
  }
  return start * Math.pow(1 + growth, step - 1);
}

// Seconds `enemy` needs to walk onto a tile of this terrain type (the boss is slower). Water gets
// slower with each "stronger water" pick of the map (see grid.js walkSeconds).
function stepSeconds(map, enemy, type) {
  return walkSeconds(map, type) / (CONFIG.grunt.tilesPerSecond * (enemy.speed ?? 1));
}

// How many towers are drawn into the tray when a wave ends: roguelike mode has its own number.
export function towersPerWaveOf(state) {
  if (state.mode !== 'roguelike') return CONFIG.towersPerWave;
  return CONFIG.roguelike.towersPerWave + state.extraTowers; // plus the "more towers" picks
}

// --- Starting a wave -----------------------------------------------------------

// The build phase ends and the wave begins. Returns false if a wave cannot start now.
export function startWave(state) {
  if (state.phase !== 'build') return false;

  // Only the spawn points that are active in this wave send Grunts (see spawns.js), and the
  // Grunts of the wave are shared out evenly between them (GDD). The first ones get the
  // extra Grunt when the count does not divide evenly. All active spawn points send at once.
  // (A boss wave and the bonus wave are ONE enemy in endless mode, and one from EACH spawn point in
  // roguelike mode, where every spawn point is active in those waves.)
  const active = state.activeSpawns.filter((index) => index < state.map.spawns.length);
  const count = active.length;
  const oneEach = state.mode === 'roguelike' && (state.bonus || isBossWave(state.wave, state.mode));
  const total = oneEach ? count : state.bonus ? 1 : waveSize(waveInStage(state), state.mode);
  state.spawners = [];
  for (let i = 0; i < count; i++) {
    state.spawners.push({
      route: state.routes[active[i]].route, // fixed for the whole wave: towers cannot move now
      left: routeLeft(state.map.tiles, state.routes[active[i]].route), // route cost still ahead, per tile
      remaining: Math.floor(total / count) + (i < total % count ? 1 : 0),
      timer: 0, // seconds until the next Grunt (0 = right away, so the first one appears at once)
    });
  }

  state.phase = 'enemy';
  state.enemies = [];
  state.shots = [];
  state.effects = [];
  state.cooldowns = new Map();
  // A Stun tower sends its first pulse `every` seconds after the wave starts
  state.pulses = new Map();
  for (const [index, id] of state.towers) {
    if (typeOf(id).pulse) state.pulses.set(index, typeOf(id).pulse.every);
  }
  state.timeBank = 0;
  if (state.bonus) state.bonusDamage = 0; // count the damage of this bonus wave from zero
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
  // (route and leg let the drawing code put it on the route line, see render.js)
  return { from: enemy.route[enemy.leg - 1], to: enemy.route[enemy.leg], t: enemy.progress, route: enemy.route, leg: enemy.leg };
}

// The tile a Grunt counts as standing on: the one it left, until it is halfway across.
function enemyTile(enemy) {
  const { from, to, t } = enemyPosition(enemy);
  return t < 0.5 ? from : to;
}

// How much route cost a Grunt still has to walk ALONG ITS OWN ROUTE. Smaller = further along
// (GDD: targeting). It is measured on the route, not with the flow field, because a Lure tower
// makes a route longer than the way straight to the castle.
function remainingCost(state, enemy) {
  if (!enemy.left) enemy.left = routeLeft(state.map.tiles, enemy.route);
  const index = enemy.leg - 1; // the tile it left
  const stepCost = enemy.left[index] - enemy.left[enemy.leg];
  return enemy.left[index] - enemyPosition(enemy).t * stepCost;
}

// --- One step of the game --------------------------------------------------------

// Move the fight forward by `dt` game seconds.
export function step(state, dt) {
  if (state.phase !== 'enemy') return;

  spawnGrunts(state, dt);
  for (const enemy of state.enemies) {
    enemy.stun = Math.max(0, enemy.stun - dt);
    enemy.slowTime = Math.max(0, (enemy.slowTime || 0) - dt);
    enemy.boostTime = Math.max(0, (enemy.boostTime || 0) - dt);
  }
  pulseStunTowers(state, dt);
  for (const enemy of state.enemies) {
    // A stunned Grunt stands still. A Grunt in reach of a Frost tower, or hit by a Water tower a
    // moment ago, walks slower (the strongest slow counts).
    const hitSlow = enemy.slowTime > 0 ? enemy.slow : 0;
    let speed = enemy.stun > 0 ? 0 : 1 - Math.max(slowAt(state, enemyTile(enemy)), hitSlow);
    if (enemy.boostTime > 0) speed *= 1 + CONFIG.enemyAbilities.speed.boost; // a speed tile made it faster
    walk(state, enemy, dt * speed);
  }
  burnOnLava(state, dt);
  boostOnSpeedTiles(state);
  state.enemies = state.enemies.filter((e) => !e.gone);
  fireTowers(state, dt);
  state.enemies = state.enemies.filter((e) => !e.gone);

  // The little visual effects count down, and old shots and rings disappear
  for (const enemy of state.enemies) enemy.flash = Math.max(0, enemy.flash - dt);
  state.castleFlash = Math.max(0, state.castleFlash - dt);
  for (const shot of state.shots) shot.age += dt;
  state.shots = state.shots.filter((s) => s.age < CONFIG.shotDuration);
  for (const effect of state.effects) effect.age += dt;
  state.effects = state.effects.filter((e) => e.age < CONFIG.ringDuration);

  checkWaveEnd(state);
}

// New Grunts leave each spawn point one after another (GDD: one every 0.8 seconds).
function spawnGrunts(state, dt) {
  const bonus = state.bonus; // the bonus wave after a boss: one enemy that cannot die
  const boss = !bonus && isBossWave(state.wave, state.mode);
  // Every spawn point that sends a boss sends one with its share of the full health
  const health = bonus ? 1 : boss
    ? bossHealth(waveInStage(state), state.stage, state.mode) / Math.max(1, state.spawners.length)
    : gruntHealth(waveInStage(state), state.stage, state.mode);
  for (const spawner of state.spawners) {
    if (spawner.remaining <= 0) continue;
    spawner.timer -= dt;
    if (spawner.timer > 0) continue;
    state.enemies.push({
      id: state.nextEnemyId++,
      route: spawner.route,
      left: spawner.left,
      leg: 1, // the index in route of the tile it is walking onto
      progress: 0, // how far across that step (0 to 1)
      hp: health,
      maxHp: health,
      flash: 0,
      stun: 0, // seconds of stun left (0 = not stunned)
      slow: 0, // how much slower it walks after a Water tower hit (0.333 = a third slower)
      slowTime: 0, // seconds of that slow left
      boostTime: 0, // seconds of speed boost left (a speed tile gives one, see boostOnSpeedTiles)
      boostedOn: -1, // the index of the speed tile that last boosted it (-1 = none), so one tile boosts it once
      boss, // true for the boss of a boss wave (it is drawn as an angry smiley)
      bonus, // true for the enemy of the bonus wave: no damage kills it and it does not hurt the castle
      speed: bonus ? CONFIG.bonus.speed : boss ? CONFIG.boss.speed : 1, // walking speed, as a share of a Grunt's
      castleDamage: bonus ? 0 : boss ? CONFIG.boss.castleDamage : CONFIG.grunt.castleDamage,
      gone: false,
    });
    spawner.remaining -= 1;
    spawner.timer += CONFIG.wave.spawnInterval;
  }
}

// Move one Grunt along its route for `dt` seconds.
// A step goes from one tile centre to the next. The first half of it is walked on the tile the
// Grunt is leaving, the second half on the tile it is entering, so it is slowed down exactly
// while it stands on water, not before it gets there or after it has left.
// (Crossing a whole water tile therefore takes 2 seconds, as walkTime says.)
function walk(state, enemy, dt) {
  let timeLeft = dt;
  while (timeLeft > 0 && !enemy.gone) {
    const tile = enemy.route[enemy.leg];
    const type = state.map.tiles[tile.row][tile.col];
    const leaving = enemy.route[enemy.leg - 1];
    const firstHalf = enemy.progress < 0.5;
    // Seconds a whole tile takes at the speed of the ground under the Grunt right now
    const seconds = stepSeconds(state.map, enemy, firstHalf ? state.map.tiles[leaving.row][leaving.col] : type);
    const halfWay = firstHalf ? 0.5 : 1; // where this stretch of the step ends
    const needed = (halfWay - enemy.progress) * seconds; // time to finish this stretch

    if (timeLeft < needed) {
      enemy.progress += timeLeft / seconds;
      return;
    }
    timeLeft -= needed;
    if (firstHalf) {
      enemy.progress = 0.5; // now standing on the new tile: go on at its speed
      continue;
    }

    // It arrives on the tile
    enemy.progress = 0;
    enemy.leg += 1;

    if (!enemy.gone && enemy.leg >= enemy.route.length) {
      // The last tile of the route is the castle
      // (the bonus enemy just disappears: it does no damage, so there is no flash either)
      if (!enemy.bonus) {
        state.castleHp = Math.max(0, state.castleHp - (enemy.castleDamage ?? CONFIG.grunt.castleDamage));
        state.castleFlash = CONFIG.hitFlash;
      }
      enemy.gone = true;
    }
  }
}

// Lava: an enemy standing on a lava tile takes lavaDamagePerSecond (config, plus the "stronger lava" picks) for every second it
// stands there, scaled by its walking speed so a lava tile does the same damage at any speed. It stands on the tile it left until it is halfway across the next one (enemyTile).
// The bonus enemy cannot be hurt.
function burnOnLava(state, dt) {
  for (const enemy of state.enemies) {
    if (enemy.gone || enemy.bonus) continue;
    const at = enemyTile(enemy);
    if (state.map.tiles[at.row][at.col] !== 'lava') continue;
    enemy.hp -= lavaDamagePerSecond(state.map) * (enemy.speed ?? 1) * dt;
    enemy.flash = CONFIG.hitFlash;
    if (enemy.hp <= 0) enemy.gone = true;
  }
}

// Speed tiles (the enemy ability, see abilities.js): an enemy that steps onto a speed tile walks
// CONFIG.enemyAbilities.speed.boost faster for CONFIG.enemyAbilities.speed.duration seconds, once
// per tile (it counts as standing on the tile from halfway across, as with lava). Another speed
// tile starts the two seconds again, it does not add to them. The boss and the bonus enemy are
// boosted too. A little ring shows the boost.
function boostOnSpeedTiles(state) {
  for (const enemy of state.enemies) {
    if (enemy.gone) continue;
    const at = enemyTile(enemy);
    if (state.map.tiles[at.row][at.col] !== 'speed') continue;
    const index = tileIndex(at.col, at.row);
    if (enemy.boostedOn === index) continue; // already boosted on this tile
    enemy.boostedOn = index;
    enemy.boostTime = CONFIG.enemyAbilities.speed.duration;
    state.effects.push({ kind: 'boost', at: enemyPosition(enemy), radius: 0.5, age: 0 });
  }
}

// Stun towers (GDD): every few seconds, every Grunt within the pulse radius is stopped for a
// moment. A stun never extends a stun that is already running.
function pulseStunTowers(state, dt) {
  for (const [index, id] of state.towers) {
    const pulse = typeOf(id).pulse;
    if (!pulse) continue;
    const left = (state.pulses.get(index) ?? pulse.every) - dt;
    if (left > 0) {
      state.pulses.set(index, left);
      continue;
    }
    state.pulses.set(index, left + pulse.every);
    const tile = tileFromIndex(index);
    const radius = towerRange(state.map, tile.col, tile.row, id); // 1 more on a buff tile
    // A higher level stuns for longer (1 s -> 1.5 s -> 2 s)
    const duration = pulse.duration * levelFactor(levelOfIndex(state, index));
    for (const enemy of state.enemies) {
      const at = enemyTile(enemy);
      if (enemy.stun <= 0 && distance(tile.col, tile.row, at.col, at.row) <= radius) {
        enemy.stun = duration;
      }
    }
    // The ring is drawn around the tower for a moment (a position on its own tile)
    state.effects.push({ kind: 'pulse', at: { from: tile, to: tile, t: 0 }, radius, age: 0 });
  }
}

// Every attacking tower (Arrow, Mortar, Water) with a Grunt in range shoots the one furthest along
// its route. Buffing, Frost, Stun and Lure towers never attack.
function fireTowers(state, dt) {
  // Sorted, so towers act in the same order every time
  const towers = [...state.towers.keys()].sort((a, b) => a - b);
  for (const index of towers) {
    const id = state.towers.get(index);
    if (!attacks(id)) continue;
    const type = typeOf(id);
    const cooldown = Math.max(0, (state.cooldowns.get(index) || 0) - dt);
    state.cooldowns.set(index, cooldown);
    if (cooldown > 0) continue;

    const tile = tileFromIndex(index);
    const range = towerRange(state.map, tile.col, tile.row, id);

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

    // Shoot: the hit lands at once, and a short line is drawn for a moment.
    // A Buffing tower next to this one makes the shot stronger, and so does a higher level
    // (level 2 = x1.5, level 3 = x2). The two multiply.
    const damage = type.damage * damageMultiplier(state, tile) * levelFactor(levelOfIndex(state, index)) *
      damageBonusFactor(state.damagePicks); // the "tower damage" picks of the run
    state.shots.push({ from: tile, at: enemyPosition(target), age: 0, type: id });

    // A single target, or (Mortar) the target and every Grunt within `splash` tiles of it
    const hit = [target];
    if (type.splash > 0) {
      const center = enemyTile(target);
      for (const enemy of state.enemies) {
        const at = enemyTile(enemy);
        if (enemy !== target && !enemy.gone && distance(center.col, center.row, at.col, at.row) <= type.splash) {
          hit.push(enemy);
        }
      }
      state.effects.push({ kind: 'blast', at: enemyPosition(target), radius: type.splash, age: 0, type: id });
    }
    // A Water tower slows every Grunt it hits: a higher level slows more, but never completely
    const slow = type.slowOnHit
      ? Math.min(CONFIG.tower.maxSlow, type.slowOnHit.amount * levelFactor(levelOfIndex(state, index)))
      : 0;
    for (const enemy of hit) {
      if (enemy.bonus) state.bonusDamage += damage; // the bonus enemy only counts the damage, it never loses health
      else enemy.hp -= damage;
      enemy.flash = CONFIG.hitFlash;
      if (slow > 0 && !enemy.gone) {
        enemy.slow = slow;
        enemy.slowTime = type.slowOnHit.duration;
      }
      if (enemy.hp <= 0) enemy.gone = true;
    }
    state.cooldowns.set(index, 1 / type.shotsPerSecond);
  }
}

// Has the stage just been cleared? Only in roguelike mode, after the last wave of a stage (the boss wave) is survived.
export function stageEnded(state) {
  return state.mode === 'roguelike' && state.wavesSurvived > 0 &&
    state.wavesSurvived % CONFIG.roguelike.stageWaves === 0;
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

  // The bonus wave is over. It was not a numbered wave: on to the next wave (or, in roguelike mode,
  // the end of the stage)
  if (state.bonus) {
    state.bonus = false;
    state.activeSpawns = pickSpawnsFor(state.mode, state.map, state.wave, state.activeSpawns);
    // Endless mode draws the towers of the boss wave now. In roguelike mode the stage is over.
    endRound(state, state.mode !== 'roguelike');
    return;
  }

  // Every Grunt is dead or has arrived: the build phase starts, with new towers
  state.wavesSurvived = state.wave;
  state.wave += 1;
  // After a boss wave the bonus wave starts at once, by itself: one enemy from one spawn point (roguelike mode: one from each spawn point),
  // before anything else (no build phase, no towers yet: endRound draws them when it is over)
  if (isBossWave(state.wavesSurvived, state.mode)) {
    state.bonus = true;
    state.activeSpawns = pickBonusSpawn(state.map, state.wave, state.mode);
    state.phase = 'build'; // startWave only starts from the build phase
    state.castleFlash = 0;
    startWave(state);
    return;
  }
  // The enemy uses an ability (roguelike mode: it may add a spawn point, so it comes before the
  // choice of who attacks next)
  useEnemyAbility(state);
  state.activeSpawns = pickSpawnsFor(state.mode, state.map, state.wave, state.activeSpawns); // who attacks next
  endRound(state, true);
}

// A wave (or the bonus wave) is over and the castle stands. Roguelike mode: when the last wave of a
// stage is over (the boss wave, and the bonus wave after it), the stage is cleared, whether the
// boss was killed or reached the castle. run.js starts the next one. Otherwise the build phase
// starts, with new towers if `drawTowers` (GDD).
function endRound(state, drawTowers) {
  if (!state.bonus && stageEnded(state)) {
    state.phase = 'stagecleared';
    // The bonus wave decides how many picks the stage gives: its damage against the boss's full health
    state.bossHealth = bossHealth(CONFIG.roguelike.stageWaves, state.stage, state.mode);
    state.picksTotal = picksFor(state.bonusDamage, state.bossHealth);
    state.picksTaken = 0;
    state.shots = [];
    state.effects = [];
    state.castleFlash = 0;
    return;
  }
  // The towers for the next build phase are drawn at random from the map's seed (GDD)
  if (drawTowers) {
    for (const id of drawTowerTypes(state.map.seed || '', state.wavesSurvived, towersPerWaveOf(state), state.pool)) {
      addToTray(state, id);
    }
  }
  state.phase = 'build';
  state.shots = [];
  state.effects = [];
  // The effects only count down while a wave runs, so clear them now. Otherwise a hit on the
  // very last tick leaves the castle tinted red for the whole build phase.
  state.castleFlash = 0;
}

// --- Real time -> game time ----------------------------------------------------

// The speed the game runs at right now: the one the speed button chose, except in the bonus wave,
// which always runs at CONFIG.bonus.gameSpeed.
export function gameSpeedOf(state) {
  return state.bonus && state.phase === 'enemy' ? CONFIG.bonus.gameSpeed : state.speed;
}

// Called every screen frame with the real seconds since the last frame. It turns them into
// game steps of CONFIG.tick seconds, as many as the speed (1x or 2x) asks for.
export function advance(state, realSeconds) {
  if (state.phase !== 'enemy') return;
  // After a phone sleeps or a tab is hidden the gap can be huge: never catch up with all of it
  state.timeBank += Math.min(realSeconds, 0.25) * gameSpeedOf(state);
  while (state.timeBank >= CONFIG.tick && state.phase === 'enemy') {
    state.timeBank -= CONFIG.tick;
    step(state, CONFIG.tick);
  }
}
