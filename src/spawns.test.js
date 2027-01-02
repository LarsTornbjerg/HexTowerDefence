// Tests for the spawn points and the boss waves. Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { isLastWave, pickAllSpawns } from './spawns.js';

describe('spawn points', () => {
  it('all of them attack', () => {
    expect(pickAllSpawns({ spawns: [{}] }, 99)).toEqual([0]);
    expect(pickAllSpawns({ spawns: [{}, {}, {}] }, 99)).toEqual([0, 1, 2]);
  });
});

describe('boss waves', () => {
  it('are the last wave of every stage', () => {
    expect([1, 4, 6, 9].some(isLastWave)).toBe(false);
    expect([5, 10, 15].every(isLastWave)).toBe(true);
    expect(isLastWave(0)).toBe(false);
  });
});
