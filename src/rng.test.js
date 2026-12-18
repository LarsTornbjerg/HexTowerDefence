// Tests for the seeded random generator. Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { hashSeed, makeRng, randomSeed } from './rng.js';

describe('makeRng', () => {
  it('gives the same numbers for the same seed', () => {
    const a = makeRng('ABC123');
    const b = makeRng('ABC123');
    for (let i = 0; i < 20; i++) {
      expect(a.next()).toBe(b.next());
    }
  });

  it('gives different numbers for different seeds', () => {
    const a = makeRng('ABC123').next();
    const b = makeRng('ABC124').next();
    expect(a).not.toBe(b);
  });

  it('next() stays from 0 up to (not including) 1', () => {
    const rng = makeRng('range');
    for (let i = 0; i < 1000; i++) {
      const n = rng.next();
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(1);
    }
  });

  it('int(min, max) includes both ends and nothing outside them', () => {
    const rng = makeRng('ints');
    const seen = new Set();
    for (let i = 0; i < 500; i++) {
      const n = rng.int(3, 6);
      expect(Number.isInteger(n)).toBe(true);
      seen.add(n);
    }
    expect([...seen].sort()).toEqual([3, 4, 5, 6]);
  });

  it('pick() returns an item of the list', () => {
    const rng = makeRng('pick');
    const list = ['a', 'b', 'c'];
    for (let i = 0; i < 50; i++) {
      expect(list).toContain(rng.pick(list));
    }
  });
});

describe('hashSeed', () => {
  it('turns text into a whole number, the same every time', () => {
    expect(hashSeed('hello')).toBe(hashSeed('hello'));
    expect(Number.isInteger(hashSeed('hello'))).toBe(true);
  });
});

describe('randomSeed', () => {
  it('makes a 6 character seed', () => {
    expect(randomSeed()).toMatch(/^[A-Z2-9]{6}$/);
  });
});
