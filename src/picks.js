// picks.js - the picks after a stage (GDD: Tower draw upgrades).
// Nothing here draws anything or touches the page, so it can be tested on its own.
//
// After every stage the player picks one of the offered cards (or more than one pick, see picksFor).
// The cards come from three buckets: very rarely (CONFIG.roguelike.legendaryChance) the offer is a
// legendary one (normal cards going `legendarySteps` steps, marked `legendary: true`), now and then
// (rareChance) a rare one. The rare cards are a new tower type that can be bought from now on,
//     { kind: 'unlock', type: 'mortar' }
// and one more checkpoint. The bucket also holds a double version of the tiles, income and damage
// cards (marked `rare: true`): the same kind of card, going two steps from `from` to `to`.
//
// Terrain options change the maps of the later stages:
//   { kind: 'tiles', terrain: 'water', from: 1, to: 2 }   one more water tile on every later map
//   { kind: 'boost', terrain: 'lava',  from: 0, to: 1 }   lava one level stronger (see grid.js)
//   { kind: 'rocks', terrain: 'rock', from: 0, to: 3 }  3 more rock tiles on every later map
// (`from` and `to` are the number of tiles, or the strength level, before and after. For rocks
// they count the extra rock tiles.)
// And the upgrades for the rest of the run:
//   { kind: 'income', from: 15, to: 18 }                  more gold at the start and after each wave
//                                                         (`from` and `to` = gold per wave)
//   { kind: 'damage', from: 0, to: 10 }                   all towers do 10% more damage
//                                                         (`from` and `to` = the bonus in %)
//   { kind: 'checkpoint', from: 1, to: 2 }                one more checkpoint on every later map
//                                                         (`from` and `to` = checkpoints per map)
// The terrain of a run is { counts: { buff, water, lava }, boost: { buff, water, lava }, rocks }
// (grid.js).

import { CONFIG } from './config.js';
import { makeRng } from './rng.js';
import { PICK_TERRAINS } from './grid.js';

// Is this option about the terrain ('tiles', 'boost' or 'rocks')?
export function isTerrainOption(option) {
  return option.kind === 'tiles' || option.kind === 'boost' || option.kind === 'rocks';
}

// Is this a card from the legendary bucket?
export function isLegendaryOption(option) {
  return Boolean(option.legendary);
}

// Is this a card from the rare bucket?
export function isRareOption(option) {
  return Boolean(option.rare) || option.kind === 'unlock' || option.kind === 'checkpoint';
}

// The highest value `to` may reach for a card. Income, tower damage and stronger lava have no limit.
function limitOf(option) {
  const { maxTiles, maxBoost, maxExtraRocks } = CONFIG.roguelike;
  if (option.kind === 'tiles') return maxTiles;
  if (option.kind === 'boost') return option.terrain === 'lava' ? Infinity : maxBoost;
  if (option.kind === 'rocks') return maxExtraRocks;
  return Infinity;
}

// Each card of `normal` going `steps` steps at once. A card is left out when not all of the steps
// fit under the limit of its kind.
function multiplied(normal, steps) {
  return normal
    .map((o) => ({ ...o, to: o.from + (o.to - o.from) * steps }))
    .filter((o) => o.to <= limitOf(o));
}

// The double cards of the rare bucket: tiles, income and tower damage only.
export function doubleOptions(normal) {
  const kinds = ['tiles', 'income', 'damage'];
  return multiplied(normal.filter((o) => kinds.includes(o.kind)), 2).map((o) => ({ ...o, rare: true }));
}

// The legendary cards: any normal card, CONFIG.roguelike.legendarySteps steps at once.
export function legendaryOptions(normal) {
  return multiplied(normal, CONFIG.roguelike.legendarySteps).map((o) => ({ ...o, legendary: true }));
}

// The tower types that can still be unlocked.
export function lockedTypes(unlocked) {
  return CONFIG.roguelike.unlockTypes.filter((type) => !unlocked.includes(type));
}

// The tower types that can be bought after taking `option`. The list you give is not changed.
export function applyUnlockPick(unlocked, option) {
  return option.kind === 'unlock' ? [...unlocked, option.type] : [...unlocked];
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
// below the most tiles allowed (also one the map has none of yet), one level stronger for each
// terrain the map has that is below the highest level, and more rocks while that is allowed.
export function allowedTerrainOptions(terrain) {
  const r = CONFIG.roguelike;
  const options = [];
  for (const id of PICK_TERRAINS) {
    const tiles = terrain.counts[id];
    if (tiles < r.maxTiles) options.push({ kind: 'tiles', terrain: id, from: tiles, to: tiles + r.tileStep });
  }
  for (const id of PICK_TERRAINS) {
    const level = terrain.boost[id];
    // A stronger tile is only worth a card when the map has such a tile
    if (terrain.counts[id] > 0 && (id === 'lava' || level < r.maxBoost)) options.push({ kind: 'boost', terrain: id, from: level, to: level + 1 });
  }
  const rocks = terrain.rocks || 0;
  if (rocks < r.maxExtraRocks) options.push({ kind: 'rocks', terrain: 'rock', from: rocks, to: rocks + r.rockStep });
  return options;
}

// The income option (no limit): `picks` = how often it was taken so far.
export function allowedIncomeOptions(picks) {
  const { income, incomeStep } = CONFIG.roguelike;
  const from = income + picks * incomeStep;
  return [{ kind: 'income', from, to: from + incomeStep }];
}

// The number of income picks after taking `option` (unchanged for any other option).
export function applyIncomePick(picks, option) {
  // A double card counts as two picks, a legendary one as five
  return option.kind === 'income' ? picks + (option.to - option.from) / CONFIG.roguelike.incomeStep : picks;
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

// The checkpoint option, if another one is allowed: `extra` = the checkpoints picked so far,
// `base` = the checkpoints every map has without picks (the character's).
export function allowedCheckpointOptions(extra, base = 0) {
  if (extra >= CONFIG.roguelike.maxExtraCheckpoints) return [];
  const from = base + extra;
  return [{ kind: 'checkpoint', from, to: from + 1 }];
}

// The numbers of damage picks and extra checkpoints after taking `option`.
export function applyDamagePick(picks, option) {
  return option.kind === 'damage' ? picks + (option.to - option.from) / CONFIG.roguelike.damageStep : picks;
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

// Shuffle a list (Fisher-Yates) with the seed text `seed` and take the first `count`.
function draw(options, seed, count) {
  const rng = makeRng(seed);
  for (let i = options.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [options[i], options[j]] = [options[j], options[i]];
  }
  return options.slice(0, count);
}

// The cards offered after stage `stage` of the run with seed `runSeed`: `CONFIG.roguelike.offers`
// different ones. With a chance of `legendaryChance` they come from the legendary bucket, with a
// chance of `rareChance` from the rare one, otherwise from the normal one. The same run, stage and picks always give the same cards (so Restart replays them),
// and there is no skip or reroll.
// `run` = { unlocked, incomePicks, damagePicks, extraCheckpoints, baseCheckpoints, pick }: what was taken before, and
// `pick` (0 = the first pick of the stage, 1 = the second ...) gives each pick its own cards.
export function pickOffers(runSeed, stage, terrain, run = {}) {
  const { offers, rareChance, legendaryChance, startTowers } = CONFIG.roguelike;
  const normal = [
    ...allowedTerrainOptions(terrain),
    ...allowedIncomeOptions(run.incomePicks || 0),
    ...allowedDamageOptions(run.damagePicks || 0),
  ];
  const rare = [
    ...lockedTypes(run.unlocked || startTowers).map((type) => ({ kind: 'unlock', type })),
    ...allowedCheckpointOptions(run.extraCheckpoints || 0, run.baseCheckpoints || 0),
    ...doubleOptions(normal),
  ];
  const seed = runSeed + '#picks#' + stage + (run.pick > 0 ? '#' + run.pick : '');
  const roll = makeRng(seed + '#rare').next();
  let cards = [];
  if (roll < legendaryChance) cards = draw(legendaryOptions(normal), seed + '#legendarycards', offers);
  else if (roll < legendaryChance + rareChance) cards = draw(rare, seed + '#rarecards', offers);
  // Normal cards: all of them, or the spots the other bucket could not fill
  return [...cards, ...draw(normal, seed, offers - cards.length)];
}

// Is `option` one of the `offers`? (Used before a pick is accepted.)
export function isOffered(offers, option) {
  return offers.some(
    (o) => o.kind === option.kind && o.type === option.type && o.terrain === option.terrain &&
      o.from === option.from && o.to === option.to,
  );
}
