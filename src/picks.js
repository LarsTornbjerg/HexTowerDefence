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

import { CONFIG } from './config.js';
import { makeRng } from './rng.js';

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

// The pool after taking `option`. The pool you give is not changed.
export function applyPick(pool, option) {
  return poolWith(pool, option.type, option.to);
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
// different options drawn at random from the allowed ones. The same run, stage and pool always
// give the same options (so Restart replays them), and there is no skip or reroll.
export function pickOffers(runSeed, stage, pool) {
  const options = allowedOptions(pool);
  const rng = makeRng(runSeed + '#picks#' + stage);
  // Shuffle (Fisher-Yates), then take the first few
  for (let i = options.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [options[i], options[j]] = [options[j], options[i]];
  }
  return options.slice(0, CONFIG.roguelike.offers);
}

// Is `option` one of the options that is offered now? (Used before a pick is accepted.)
export function isOffered(runSeed, stage, pool, option) {
  return pickOffers(runSeed, stage, pool).some(
    (o) => o.kind === option.kind && o.type === option.type && o.from === option.from && o.to === option.to,
  );
}
