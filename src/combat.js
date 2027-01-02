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
import { towerRange, towerSpeed, incomeOf, levelOfIndex } from './towers.js';
import { picksFor } from './picks.js';
import { pickAllSpawns, isLastWave, boosterSpawnIndex } from './spawns.js';
import { useEnemyAbility } from './abilities.js';
import { typeOf, attacks, levelFactor } from './towertypes.js';
import { speedMultiplier, slowAt } from './effects.js';
import { damageBonusFactor } from './picks.js';

// --- Numbers that depend on the wave -------------------------------------------

// The wave number that sets the size and strength of the wave being fought. It starts again at 1 in
// every stage (GDD: Meta game), so stage 2 begins with small, weak waves again; its Grunts start a
// little stronger and grow faster instead (see gruntHealth).
export function waveInStage(state) {
  return ((state.wave - 1) % CONFIG.roguelike.stageWaves) + 1;
}

// The steps of the difficulty curve that wave number `wave` stands for: CONFIG.roguelike.wavesMerged
// of them (wave 2 of a stage = steps 3 and 4 when 2 are merged), so a stage of 5 waves covers the
// curve of the old 10-wave stage.
function curveSteps(wave) {
  const merged = CONFIG.roguelike.wavesMerged;
  const steps = [];
  for (let i = (wave - 1) * merged + 1; i <= wave * merged; i++) steps.push(i);
  return steps;
}

// How many Grunts one step of the curve has: 4 + 2 x step number (GDD).
function stepSize(step) {
  return CONFIG.wave.baseCount + CONFIG.wave.perWave * step;
}

// How many Grunts the wave has (14, 18, 22 ...). `wave` = the number from waveInStage. The booster
// boss comes on top of these.
export function waveSize(wave) {
  return CONFIG.wave.firstWaveGrunts + CONFIG.wave.perWaveGrunts * (wave - 1);
}

// A boss's full health in wave number `wave` (a waveInStage number) of stage `stage`: as many
// Grunts' worth as CONFIG.boss says. That is a Grunt of the LAST step of the curve the wave stands
// for (step 10 for wave 5, with 2 steps per wave), not an average with the one before.
export function bossHealth(wave, stage = 1) {
  const last = curveSteps(wave).pop();
  return curveHealth(last, stage) * CONFIG.boss.hpMultiplier;
}

// The warning in the build phase before the last wave of a stage, or null.
export function lastWaveNotice(wave) {
  return isLastWave(wave) ? 'Last wave of the stage: the hardest one!' : null;
}

// The booster boss's full health: as many Grunts' worth (config) as a Grunt of the same wave.
export function boosterHealth(wave, stage = 1) {
  return gruntHealth(wave, stage) * CONFIG.booster.gruntsWorth;
}

// A Grunt's full health in wave number `wave` (a waveInStage number) of stage `stage`. Both numbers
// of the curve come from the stage (CONFIG.roguelike): the starting health is 12 in stage 1 and 1
// more for every later stage (12, 13, 14 ...), and the growth per step is 22% in stage 1 and 2 points
// more for every later stage. All of it is multiplied by CONFIG.roguelike.healthMultiplier (the boss
// follows, see bossHealth).
// A wave stands for several steps of the curve (CONFIG.roguelike.wavesMerged). Its total health is
// the sum of those steps' total health, shared between its Grunts and rounded to a whole number.
export function gruntHealth(wave, stage = 1) {
  let total = 0;
  for (const step of curveSteps(wave)) total += stepSize(step) * curveHealth(step, stage);
  return Math.round(total / waveSize(wave));
}

// A Grunt's health at step `step` of the difficulty curve (see gruntHealth).
function curveHealth(step, stage) {
  const r = CONFIG.roguelike;
  const start = (r.gruntStartHp + r.gruntStartHpPerStage * (stage - 1)) * r.healthMultiplier;
  const growth = r.gruntWaveGrowth + r.gruntWaveGrowthPerStage * (stage - 1);
  return start * Math.pow(1 + growth, step - 1);
}

// Seconds `enemy` needs to walk onto a tile of this terrain type (the boss is slower). Water gets
// slower with each "stronger water" pick of the map (see grid.js walkSeconds).
function stepSeconds(map, enemy, type) {
  return walkSeconds(map, type) / (CONFIG.grunt.tilesPerSecond * (enemy.speed ?? 1));
}

// --- Starting a wave -----------------------------------------------------------

// The build phase ends and the wave begins. Returns false if a wave cannot start now.
export function startWave(state) {
  if (state.phase !== 'build') return false;

  // Only the spawn points that are active in this wave send Grunts (see spawns.js), and the
  // Grunts of the wave are shared out evenly between them (GDD). The first ones get the
  // extra Grunt when the count does not divide evenly. All active spawn points send at once.
  // The booster's spawn point sends no Grunts, only its one boss. (The bonus wave is one enemy from
  // EACH spawn point, the booster's too.)
  const active = state.activeSpawns.filter((index) => index < state.map.spawns.length);
  const booster = state.bonus ? -1 : boosterSpawnIndex(state.map);
  const count = active.filter((index) => index !== booster).length; // the ones that send Grunts
  const total = state.bonus ? count : waveSize(waveInStage(state));
  state.spawners = [];
  let i = 0;
  for (const index of active) {
    const isBooster = index === booster;
    state.spawners.push({
      route: state.routes[index].route, // fixed for the whole wave: towers cannot move now
      left: routeLeft(state.map.tiles, state.routes[index].route), // route cost still ahead, per tile
      booster: isBooster,
      remaining: isBooster ? (state.wave >= CONFIG.booster.fromWave ? 1 : 0) : Math.floor(total / count) + (i++ < total % count ? 1 : 0),
      timer: 0, // seconds until the next Grunt (0 = right away, so the first one appears at once)
    });
  }

  state.phase = 'enemy';
  state.enemies = [];
  state.shots = [];
  state.effects = [];
  state.cooldowns = new Map();
  // A Stun tower sends its first pulse one interval after the wave starts
  state.pulses = new Map();
  for (const [index, id] of state.towers) {
    if (typeOf(id).pulse) state.pulses.set(index, pulseInterval(state, index, typeOf(id).pulse));
  }
  state.timeBank = 0;
  if (state.bonus) state.bonusDamage = 0; // count the damage of this bonus wave from zero
  return true;
}

// --- The speed toggle ----------------------------------------------------------

// Switch to the next speed (1x -> 2x -> 4x -> 1x). Returns the new speed.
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
    if (enemy.boostTime > 0) speed *= 1 + (enemy.boost ?? CONFIG.enemyAbilities.speed.boost); // boosted
    walk(state, enemy, dt * speed);
  }
  boostNearby(state, dt);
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
  const bonus = state.bonus; // the bonus wave: one enemy that cannot die
  for (const spawner of state.spawners) {
    if (spawner.remaining <= 0) continue;
    spawner.timer -= dt;
    if (spawner.timer > 0) continue;
    const boss = Boolean(spawner.booster); // the booster spawn sends a boss
    const health = bonus ? 1 : boss
      ? boosterHealth(waveInStage(state), state.stage)
      : gruntHealth(waveInStage(state), state.stage);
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
      boss, // true for a boss (it is drawn as an angry smiley)
      booster: boss, // true for the booster boss (see boostNearby)
      boostTimer: CONFIG.booster.every, // seconds until its next speed boost
      bonus, // true for the enemy of the bonus wave: no damage kills it and it does not hurt the castle
      speed: bonus ? CONFIG.bonus.speed : boss ? CONFIG.booster.speed : 1, // walking speed, as a share of a Grunt's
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

// The booster boss: every CONFIG.booster.every game seconds it speeds up every Grunt on its tile and
// the tiles around it. While it is stunned its timer stands still.
function boostNearby(state, dt) {
  const { every, radius, boost, duration } = CONFIG.booster;
  for (const booster of state.enemies) {
    if (!booster.booster || booster.gone || booster.stun > 0) continue;
    booster.boostTimer -= dt;
    if (booster.boostTimer > 0) continue;
    booster.boostTimer += every;
    const center = enemyTile(booster);
    for (const enemy of state.enemies) {
      if (enemy === booster || enemy.gone || enemy.bonus) continue;
      const at = enemyTile(enemy);
      if (distance(center.col, center.row, at.col, at.row) <= radius) giveBoost(enemy, boost, duration);
    }
    // The wave: drawn over the tiles it reaches (see render.js)
    state.effects.push({ kind: 'rally', at: enemyPosition(booster), tile: center, radius, age: 0 });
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
    giveBoost(enemy, CONFIG.enemyAbilities.speed.boost, CONFIG.enemyAbilities.speed.duration);
    state.effects.push({ kind: 'boost', at: enemyPosition(enemy), radius: 0.5, age: 0 });
  }
}

// How many times as often the tower on `tile` attacks or pulses: its buff tile times the Buffing
// tower next to it.
export function attackSpeed(state, tile) {
  return towerSpeed(state.map, tile.col, tile.row) * speedMultiplier(state, tile);
}

// Make `enemy` walk `amount` faster for `duration` seconds. Boosts do not add up: the stronger one
// counts, for the longer of the two times.
function giveBoost(enemy, amount, duration) {
  enemy.boost = enemy.boostTime > 0 ? Math.max(enemy.boost ?? 0, amount) : amount;
  enemy.boostTime = Math.max(enemy.boostTime || 0, duration);
}

// Seconds between two pulses of the Stun tower on tile `index` (shorter on a buff tile or next to
// a Buffing tower).
function pulseInterval(state, index, pulse) {
  const tile = tileFromIndex(index);
  return pulse.every / attackSpeed(state, tile);
}

// Stun towers (GDD): every few seconds, every Grunt within the pulse radius is stopped for a
// moment. A stun never extends a stun that is already running.
function pulseStunTowers(state, dt) {
  for (const [index, id] of state.towers) {
    const pulse = typeOf(id).pulse;
    if (!pulse) continue;
    const interval = pulseInterval(state, index, pulse);
    const left = (state.pulses.get(index) ?? interval) - dt;
    if (left > 0) {
      state.pulses.set(index, left);
      continue;
    }
    state.pulses.set(index, left + interval);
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
    // A higher level makes the shot stronger (level 2 = x1.5, level 3 = x2).
    const damage = type.damage * levelFactor(levelOfIndex(state, index)) *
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
    state.cooldowns.set(index, 1 / (type.shotsPerSecond * attackSpeed(state, tile)));
  }
}

// Has the stage just been cleared? After the last wave of a stage is survived.
export function stageEnded(state) {
  return state.wavesSurvived > 0 &&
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

  // The bonus wave is over. It was not a numbered wave: the stage is cleared (it follows the last wave)
  if (state.bonus) {
    state.bonus = false;
    state.activeSpawns = pickAllSpawns(state.map, state.wave);
    endRound(state);
    return;
  }

  // Every Grunt is dead or has arrived: the build phase starts, with new towers
  state.wavesSurvived = state.wave;
  state.wave += 1;
  // After the last wave of a stage the bonus wave starts at once, by itself: one enemy from each spawn point,
  // before anything else (no build phase yet)
  if (isLastWave(state.wavesSurvived)) {
    state.bonus = true;
    state.activeSpawns = pickAllSpawns(state.map, state.wave);
    state.phase = 'build'; // startWave only starts from the build phase
    state.castleFlash = 0;
    startWave(state);
    return;
  }
  // The enemy uses an ability (it may add a spawn point, so it comes before the choice of who
  // attacks next)
  useEnemyAbility(state);
  state.activeSpawns = pickAllSpawns(state.map, state.wave);
  endRound(state);
}

// A wave (or the bonus wave) is over and the castle stands. When the last wave of a stage is over
// (and the bonus wave after it), the stage is cleared. run.js starts the next one. Otherwise the build phase starts, with new gold.
function endRound(state) {
  if (!state.bonus && stageEnded(state)) {
    state.phase = 'stagecleared';
    // The bonus wave decides how many picks the stage gives: its damage against the boss's full health
    state.bossHealth = bossHealth(CONFIG.roguelike.stageWaves, state.stage);
    state.picksTotal = picksFor(state.bonusDamage, state.bossHealth);
    state.picksTaken = 0;
    state.shots = [];
    state.effects = [];
    state.castleFlash = 0;
    return;
  }
  state.gold += incomeOf(state); // the gold for the next build phase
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
// game steps of CONFIG.tick seconds, as many as the speed (1x, 2x or 4x) asks for.
export function advance(state, realSeconds) {
  if (state.phase !== 'enemy') return;
  // After a phone sleeps or a tab is hidden the gap can be huge: never catch up with all of it
  state.timeBank += Math.min(realSeconds, 0.25) * gameSpeedOf(state);
  while (state.timeBank >= CONFIG.tick && state.phase === 'enemy') {
    state.timeBank -= CONFIG.tick;
    step(state, CONFIG.tick);
  }
}
