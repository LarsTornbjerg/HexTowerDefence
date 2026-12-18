// rng.js - a seeded random number generator.
//
// "Seeded" means: the same seed always gives the same list of random numbers.
// That is what lets a map be replayed and shared (GDD: seeded generation).
// We cannot use Math.random() for the map because it is different every time.

// Turn the seed text into one 32-bit number (a "hash"; this one is called FNV-1a).
export function hashSeed(text) {
  const s = String(text);
  let hash = 2166136261;
  for (let i = 0; i < s.length; i++) {
    hash ^= s.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0; // >>> 0 keeps it a positive whole number
}

// Make a random generator from a seed. (The maths is a well-known small one: mulberry32.)
//   next()           a number from 0 up to (not including) 1
//   int(min, max)    a whole number from min to max, both included
//   pick(list)       one random item from a list
export function makeRng(seed) {
  let state = hashSeed(seed);

  function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  return {
    next,
    int(min, max) {
      return min + Math.floor(next() * (max - min + 1));
    },
    pick(list) {
      return list[Math.floor(next() * list.length)];
    },
  };
}

// A new short seed for a fresh map. Easy to read out loud: no 0/O or 1/I.
// (Math.random is fine here: this is the one place we WANT a different result each time.)
export function randomSeed() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let seed = '';
  for (let i = 0; i < 6; i++) {
    seed += letters[Math.floor(Math.random() * letters.length)];
  }
  return seed;
}
