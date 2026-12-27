// picks.js - the pick after each stage in roguelike mode (GDD: Tower draw upgrades).
// Nothing here draws anything or touches the page, so it can be tested on its own.
//
// The draw pool says how likely each tower type is when towers are drawn: a plain object of
// type id -> chance in whole per cent, always adding up to 100. A type that is not in the pool
// is never drawn. Example: { arrow: 72, mortar: 19, stun: 9 }.
//
// A pick is one option the player takes. An option looks like this:
//   { kind: 'new',  type: 'mortar', from: 0,  to: 10 }   a new tower joins the pool at 10%
//   { kind: 'more', type: 'mortar', from: 10, to: 20 }   a tower in the pool gains 10 points
// (`from` and `to` are the chance of that type before and after the pick.)
//
// There are also terrain options (they change the maps of the later stages, not the pool):
//   { kind: 'tiles', terrain: 'water', from: 1, to: 2 }   one more water tile on every later map
//   { kind: 'boost', terrain: 'lava',  from: 0, to: 1 }   lava one level stronger (see grid.js)
//   { kind: 'rocks', terrain: 'rock', from: 0, to: 3 }  3 more rock tiles on every later map
// (`from` and `to` are the number of tiles, or the strength level, before and after. For rocks
// they count the extra rock tiles.)
//   { kind: 'towers', from: 2, to: 3 }                   every wave gives one more tower
//                                                         (`from` and `to` = towers per wave)
// And two more upgrades for the rest of the run:
//   { kind: 'damage', from: 0, to: 10 }                   all towers do 10% more damage
//                                                         (`from` and `to` = the bonus in %)
//   { kind: 'checkpoint', from: 1, to: 2 }                one more checkpoint on every later map
//                                                         (`from` and `to` = checkpoints per map)
// The terrain of a run is { counts: { buff, water, lava }, boost: { buff, water, lava }, rocks }
// (grid.js).

import { CONFIG } from './config.js';
import { makeRng } from './rng.js';
import { PICK_TERRAINS } from './grid.js';

// Round a list of numbers to whole numbers that add up to exactly `total`. Every number is rounded
// down first, and the numbers that lost the most get the leftover 1s ("largest remainder").
function roundToTotal(values, total) {
  const rounded = values.map(Math.floor);
  let leftover = total - rounded.reduce((sum, v) => sum + v, 0);
  const byRemainder = values
    .map((v, i) => ({ i, remainder: v - Math.floor(v) }))
    .sort((a, b) => b.remainder - a.remainder || a.i - b.i);
  for (let k = 0; leftover > 0; k++, leftover--) rounded[byRemainder[k % byRemainder.length].i] += 1;
  return rounded;
}

// The pool after giving `type` a chance of `to` per cent: the other types share what is left in
// proportion to their current chances, so the pool stays at 100. Returns a new pool.
function poolWith(pool, type, to) {
  const others = Object.keys(pool).filter((id) => id !== type);
  const othersTotal = others.reduce((sum, id) => sum + pool[id], 0);
  const left = 100 - to;
  const result = { [type]: to };
  if (others.length > 0 && left > 0) {
    const shares = roundToTotal(others.map((id) => (pool[id] * left) / othersTotal), left);
    others.forEach((id, i) => {
      if (shares[i] > 0) result[id] = shares[i]; // a type that rounds down to 0% leaves the pool
    });
  }
  return result;
}

// Is this option about the terrain ('tiles', 'boost' or 'rocks') and not about the towers?
export function isTerrainOption(option) {
  return option.kind === 'tiles' || option.kind === 'boost' || option.kind === 'rocks';
}

// Is this the "start with one more tower" option? (It changes neither the pool nor the terrain.)
export function isExtraTowerOption(option) {
  return option.kind === 'towers';
}

// Is this option about a tower type ('new' or 'more'), so that it changes the pool?
export function isPoolOption(option) {
  return option.kind === 'new' || option.kind === 'more';
}

// The pool after taking `option`. The pool you give is not changed. Any option that is not about a
// tower type leaves the pool as it is.
export function applyPick(pool, option) {
  if (!isPoolOption(option)) return { ...pool };
  return poolWith(pool, option.type, option.to);
}

// The terrain after taking `option`: one more tile of a terrain, or one level stronger. A tower
// option leaves it as it is. The terrain you give is not changed.
export function applyTerrainPick(terrain, option) {
  const result = { counts: { ...terrain.counts }, boost: { ...terrain.boost }, rocks: terrain.rocks || 0 };
  if (option.kind === 'rocks') result.rocks = option.to;
  if (option.kind === 'tiles') result.counts[option.terrain] = option.to;
  if (option.kind === 'boost') result.boost[option.terrain] = option.to;
  return result;
}

// The terrain options that are allowed with this terrain: one more tile of each terrain that is
// below the most tiles allowed, one level stronger for each terrain below the highest level, and
// more rocks while that is allowed.
export function allowedTerrainOptions(terrain) {
  const r = CONFIG.roguelike;
  const options = [];
  for (const id of PICK_TERRAINS) {
    const tiles = terrain.counts[id];
    if (tiles < r.maxTiles) options.push({ kind: 'tiles', terrain: id, from: tiles, to: tiles + r.tileStep });
  }
  for (const id of PICK_TERRAINS) {
    const level = terrain.boost[id];
    if (level < r.maxBoost) options.push({ kind: 'boost', terrain: id, from: level, to: level + 1 });
  }
  const rocks = terrain.rocks || 0;
  if (rocks < r.maxExtraRocks) options.push({ kind: 'rocks', terrain: 'rock', from: rocks, to: rocks + r.rockStep });
  return options;
}

// The start-tower option, if another one is allowed: `extra` = the towers picked so far.
export function allowedExtraTowerOptions(extra) {
  if (extra >= CONFIG.roguelike.maxExtraTowers) return [];
  const from = CONFIG.roguelike.towersPerWave + extra;
  return [{ kind: 'towers', from, to: from + 1 }];
}

// The number of extra starting towers after taking `option` (unchanged for any other option).
export function applyExtraTowerPick(extra, option) {
  return isExtraTowerOption(option) ? extra + 1 : extra;
}

// The tower damage option: `picks` = how many times it was taken so far. Always allowed.
export function allowedDamageOptions(picks) {
  const step = CONFIG.roguelike.damageStep;
  return [{ kind: 'damage', from: picks * step, to: (picks + 1) * step }];
}

// What every tower's damage is multiplied by after `picks` damage picks (2 picks = 1.2).
export function damageBonusFactor(picks) {
  return 1 + (picks * CONFIG.roguelike.damageStep) / 100;
}

// The checkpoint option, if another one is allowed: `extra` = the checkpoints picked so far.
export function allowedCheckpointOptions(extra) {
  if (extra >= CONFIG.roguelike.maxExtraCheckpoints) return [];
  const from = CONFIG.enemyAbilities.checkpoint.atStart + extra;
  return [{ kind: 'checkpoint', from, to: from + 1 }];
}

// The numbers of damage picks and extra checkpoints after taking `option`.
export function applyDamagePick(picks, option) {
  return option.kind === 'damage' ? picks + 1 : picks;
}

export function applyCheckpointPick(extra, option) {
  return option.kind === 'checkpoint' ? extra + 1 : extra;
}

// How many picks a cleared stage gives (always at least 1): the damage dealt to the bonus enemy
// against the boss's full health in that stage, see CONFIG.roguelike.bonusPicks.
export function picksFor(bonusDamage, bossHp) {
  let picks = 1;
  for (const tier of CONFIG.roguelike.bonusPicks) {
    if (bonusDamage >= tier.times * bossHp) picks = Math.max(picks, tier.picks);
  }
  return picks;
}

// How the bonus wave is going: { picks, next } where picks = the picks earned so far and next =
// the next tier ({ times, picks, damage }, damage = what it needs in all) or null when the top
// tier is reached. fraction = how full the progress bar is (0 to 1): from the tier reached last
// (or no damage) up to the next one, so it starts over after every new pick. 1 at the top.
export function bonusProgress(bonusDamage, bossHp) {
  const picks = picksFor(bonusDamage, bossHp);
  const tier = CONFIG.roguelike.bonusPicks.find((t) => t.picks > picks);
  if (!tier) return { picks, next: null, fraction: 1 };
  // The damage that earned the picks we have (0 while there is only the first, free pick)
  const reached = CONFIG.roguelike.bonusPicks.filter((t) => t.picks <= picks);
  const from = Math.max(0, ...reached.map((t) => t.times * bossHp));
  const damage = tier.times * bossHp;
  const fraction = (bonusDamage - from) / (damage - from);
  return { picks, next: { times: tier.times, picks: tier.picks, damage }, fraction };
}

const TERRAIN_NAMES = { buff: 'Buff', water: 'Water', lava: 'Lava' };

// The two lines of text on the card of a terrain option: { title, subtitle }.
//   tiles: "Water tiles 1 -> 2" / "One more on every new map"
//   boost: the new number, for example "Lava 10 -> 20 damage/s"
export function describeTerrainOption(option) {
  if (option.kind === 'rocks') {
    return { title: 'Rock tiles +' + (option.to - option.from), subtitle: 'More on every new map' };
  }
  const name = TERRAIN_NAMES[option.terrain];
  if (option.kind === 'tiles') {
    return { title: name + ' tiles ' + option.from + ' \u2192 ' + option.to, subtitle: 'More on every new map' };
  }
  // What the terrain is worth at a strength level (the config number plus a step per level)
  const step = CONFIG.roguelike.boostStep[option.terrain];
  const value = (level) => {
    if (option.terrain === 'buff') return CONFIG.tower.buffRangeBonus + level * step;
    if (option.terrain === 'water') return CONFIG.walkTime.water + level * step;
    return CONFIG.lava.damagePerSecond + level * step;
  };
  // The title is short enough for one line on a phone: "Buff range +1 -> +2"
  const title = {
    buff: (a, b) => 'Buff range +' + a + ' \u2192 +' + b,
    water: (a, b) => 'Water ' + a + ' \u2192 ' + b + ' s per tile',
    lava: (a, b) => 'Lava ' + a + ' \u2192 ' + b + ' damage/s',
  }[option.terrain];
  return {
    title: title(value(option.from), value(option.to)),
    subtitle: { buff: 'Stronger buff tiles', water: 'Slower water tiles', lava: 'Hotter lava tiles' }[option.terrain],
  };
}

// Every option that is allowed with this pool: a new tower for each allowed type that is not in
// the pool yet, and "more often" for each type in the pool that is below 100%.
export function allowedOptions(pool) {
  const step = CONFIG.roguelike.pickStep;
  const options = [];
  for (const type of CONFIG.roguelike.pickTypes) {
    const from = pool[type] || 0;
    if (from >= 100) continue; // never above 100%
    options.push({ kind: from === 0 ? 'new' : 'more', type, from, to: Math.min(100, from + step) });
  }
  return options;
}

// The options offered after stage `stage` of the run with seed `runSeed`: `CONFIG.roguelike.offers`
// different options drawn at random from the allowed ones. The same run, stage, pool and terrain
// always give the same options (so Restart replays them), and there is no skip or reroll.
// Without `terrain` only tower options are offered; with it, terrain options are mixed in.
// `run` (optional) = { extraTowers, damagePicks, extraCheckpoints, pick }: with it the "one more
// tower per wave", "tower damage" and "checkpoint" options are mixed in too, and `pick` (0 = the first pick of the stage, 1 = the second ...) gives each pick of a
// stage its own offers.
export function pickOffers(runSeed, stage, pool, terrain = null, run = null) {
  let options = terrain ? [...allowedOptions(pool), ...allowedTerrainOptions(terrain)] : allowedOptions(pool);
  if (run) {
    options = [
      ...options,
      ...allowedExtraTowerOptions(run.extraTowers),
      ...allowedDamageOptions(run.damagePicks || 0),
      ...allowedCheckpointOptions(run.extraCheckpoints || 0),
    ];
  }
  const rng = makeRng(runSeed + '#picks#' + stage + (run && run.pick > 0 ? '#' + run.pick : ''));
  // Shuffle (Fisher-Yates), then take the first few
  for (let i = options.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [options[i], options[j]] = [options[j], options[i]];
  }
  return options.slice(0, CONFIG.roguelike.offers);
}

// Is `option` one of the options that is offered now? (Used before a pick is accepted.)
export function isOffered(runSeed, stage, pool, option, terrain = null, run = null) {
  return pickOffers(runSeed, stage, pool, terrain, run).some(
    (o) => o.kind === option.kind && o.type === option.type && o.terrain === option.terrain &&
      o.from === option.from && o.to === option.to,
  );
}
