// Tests for which spawn points send Grunts in each wave. Run them with:  npm test
import { describe, it, expect } from 'vitest';
import { CONFIG } from './config.js';
import { activeSpawnCount, pickActiveSpawns, spawnNotice, isBossWave } from './spawns.js';

// A map with three spawn points is all the picking needs to look at
function mapWith(seed, count = 3) {
  return { seed, spawns: Array.from({ length: count }, (_, i) => ({ col: i, row: 0 })) };
}

// The whole run of choices for waves 1 .. lastWave, each one made from the one before it
function sequence(map, lastWave) {
  const list = [];
  let previous = null;
  for (let wave = 1; wave <= lastWave; wave++) {
    previous = pickActiveSpawns(map, wave, previous);
    list.push(previous);
  }
  return list;
}

describe('how many spawn points attack at once', () => {
  it('never asks for more than the generator makes', () => {
    for (const step of CONFIG.spawnSchedule) {
      expect(step.active).toBeLessThanOrEqual(CONFIG.generator.spread.count);
    }
  });

  it('is 1 in waves 1-5, 2 in waves 6-11 and 3 from wave 12', () => {
    expect([1, 2, 5].map(activeSpawnCount)).toEqual([1, 1, 1]);
    expect([6, 8, 11].map(activeSpawnCount)).toEqual([2, 2, 2]);
    expect([12, 13, 50].map(activeSpawnCount)).toEqual([3, 3, 3]);
  });
});

describe('which spawn points attack', () => {
  it('uses the first spawn point in wave 1', () => {
    expect(pickActiveSpawns(mapWith('A'), 1, null)).toEqual([0]);
    expect(pickActiveSpawns(mapWith('B'), 1, null)).toEqual([0]);
  });

  it('gives the same order for the same seed, and a different one for another seed', () => {
    expect(sequence(mapWith('SAME'), 20)).toEqual(sequence(mapWith('SAME'), 20));
    const others = ['X1', 'X2', 'X3', 'X4'].map((seed) => JSON.stringify(sequence(mapWith(seed), 20)));
    expect(new Set(others).size).toBeGreaterThan(1);
  });

  it('never repeats the choice of the wave before, while there is a choice (waves 1-11)', () => {
    for (const seed of ['A', 'B', 'C', 'D', 'E', 'F']) {
      const list = sequence(mapWith(seed), 11);
      for (let i = 1; i < list.length; i++) expect(list[i]).not.toEqual(list[i - 1]);
    }
  });

  it('picks the right number of different spawn points for each wave', () => {
    const list = sequence(mapWith('COUNT'), 14);
    list.forEach((active, i) => {
      // (wave 10 is a boss wave: one spawn point sends the boss)
      expect(active).toHaveLength(isBossWave(i + 1) ? 1 : activeSpawnCount(i + 1));
      expect(new Set(active).size).toBe(active.length);
      for (const index of active) expect(index).toBeLessThan(3);
    });
    expect(list[13]).toEqual([0, 1, 2]); // wave 14: all three
  });

  it('uses every spawn point over the first waves', () => {
    const used = new Set(sequence(mapWith('MIX'), 5).flat());
    expect(used.size).toBe(3);
  });

  it('copes with a map that has only one spawn point', () => {
    expect(sequence(mapWith('ONE', 1), 14).every((active) => active.join() === '0')).toBe(true);
  });
});

describe('boss waves', () => {
  it('are every 10th wave', () => {
    expect([1, 9, 11, 19].some(isBossWave)).toBe(false);
    expect([10, 20, 30].every(isBossWave)).toBe(true);
  });

  it('use only one spawn point, the next wave goes back to the schedule', () => {
    const list = sequence(mapWith('BOSS'), 21);
    expect(list[9]).toHaveLength(1); // wave 10
    expect(list[19]).toHaveLength(1); // wave 20
    expect(list[10]).toHaveLength(2); // wave 11
    expect(list[20]).toHaveLength(3); // wave 21
  });
});

describe('the warning in the build phase', () => {
  it('does not warn about spawn points the map does not have', () => {
    // A map with 2 spawn points: wave 6 (2 attack) is news, wave 12 (3 would attack) is not
    expect(spawnNotice(6, 2)).toBe('2 spawn points attack at once this wave!');
    expect(spawnNotice(11, 2)).toBe(null);
    expect(spawnNotice(12, 2)).toBe(null);
    // A map with 1 spawn point never has any news
    for (let wave = 1; wave <= 14; wave++) expect(spawnNotice(wave, 1)).toBe(null);
  });

  it('warns before and during the wave in which more spawn points attack at once', () => {
    expect(spawnNotice(1)).toBe(null);
    expect(spawnNotice(4)).toBe(null);
    expect(spawnNotice(5)).toBe('Next wave: 2 spawn points attack at once.');
    expect(spawnNotice(6)).toBe('2 spawn points attack at once this wave!');
    expect(spawnNotice(7)).toBe(null);
    expect(spawnNotice(11)).toBe('Next wave: 3 spawn points attack at once.');
    expect(spawnNotice(12)).toBe('3 spawn points attack at once this wave!');
    expect(spawnNotice(13)).toBe(null);
  });
});
