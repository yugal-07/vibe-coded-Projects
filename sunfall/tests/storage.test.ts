import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEY } from '../src/core/config';
import {
  DEFAULT_SETTINGS,
  addRun,
  defaultStore,
  loadStore,
  normalizeStore,
  resetStore,
  saveStore,
} from '../src/core/storage';
import type { PersistentData, RunStats } from '../src/core/types';

function makeMemoryStorage() {
  const mem = new Map<string, string>();
  return {
    mem,
    mock: {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, String(v));
      },
      removeItem: (k: string) => {
        mem.delete(k);
      },
      clear: () => {
        mem.clear();
      },
    },
  };
}

function makeStats(overrides: Partial<RunStats> = {}): RunStats {
  return {
    score: 1000,
    distance: 500,
    shards: 3,
    nearMisses: 0,
    cleanHops: 0,
    gates: 0,
    hits: 0,
    topSpeed: 60,
    maxChain: 0,
    maxMultiplier: 1,
    sector: 1,
    duration: 12,
    ...overrides,
  };
}

function makeRecord(score: number) {
  return {
    score,
    distance: 100,
    sector: 0,
    shards: 1,
    rank: 'C',
    date: '2026-01-01T00:00:00.000Z',
  };
}

let storage: ReturnType<typeof makeMemoryStorage>;

beforeEach(() => {
  storage = makeMemoryStorage();
  vi.stubGlobal('localStorage', storage.mock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('defaultStore', () => {
  it('has version 1, a copy of DEFAULT_SETTINGS, empty scores and zero stats', () => {
    const store = defaultStore();
    expect(store.version).toBe(1);
    expect(store.settings).toEqual(DEFAULT_SETTINGS);
    expect(store.settings).not.toBe(DEFAULT_SETTINGS);
    expect(store.scores).toEqual([]);
    expect(store.totalShards).toBe(0);
    expect(store.totalRuns).toBe(0);
    expect(store.bestScore).toBe(0);
    expect(store.bestDistance).toBe(0);
  });

  it('returns fresh independent objects on each call', () => {
    const a = defaultStore();
    const b = defaultStore();
    expect(a).not.toBe(b);
    expect(a.settings).not.toBe(b.settings);
    expect(a.scores).not.toBe(b.scores);
    a.settings.masterVolume = 0.1;
    a.scores.push(makeRecord(10));
    expect(defaultStore().settings.masterVolume).toBe(DEFAULT_SETTINGS.masterVolume);
    expect(defaultStore().scores).toEqual([]);
  });
});

describe('loadStore', () => {
  it('returns defaults when storage is empty', () => {
    expect(loadStore()).toEqual(defaultStore());
  });

  it('returns defaults for corrupt JSON', () => {
    storage.mem.set(STORAGE_KEY, '{ not json !!');
    expect(loadStore()).toEqual(defaultStore());
  });

  it('returns defaults for invalid shapes', () => {
    for (const raw of ['null', '42', '"hello"', '[]', '{"settings":"bad","scores":"bad","bestScore":"x"}']) {
      storage.mem.set(STORAGE_KEY, raw);
      expect(loadStore()).toEqual(defaultStore());
    }
  });

  it('never throws when localStorage.getItem throws', () => {
    vi.stubGlobal('localStorage', {
      ...storage.mock,
      getItem: () => {
        throw new Error('storage blocked');
      },
    });
    expect(() => loadStore()).not.toThrow();
    expect(loadStore()).toEqual(defaultStore());
  });

  it('reads from STORAGE_KEY', () => {
    const spy = vi.spyOn(storage.mock, 'getItem');
    storage.mem.set(STORAGE_KEY, JSON.stringify({ ...defaultStore(), bestScore: 777 }));
    const loaded = loadStore();
    expect(spy).toHaveBeenCalledWith(STORAGE_KEY);
    expect(loaded.bestScore).toBe(777);
  });
});

describe('normalizeStore', () => {
  it('returns defaults for non-object input', () => {
    for (const raw of [null, undefined, 'str', 123, true]) {
      expect(normalizeStore(raw)).toEqual(defaultStore());
    }
  });

  it('clamps volumes to [0, 1] and falls back on non-finite values', () => {
    const store = normalizeStore({
      settings: {
        masterVolume: 1.7,
        musicVolume: -0.4,
        sfxVolume: '0.25',
        quality: 'high',
        skinId: 'azure',
        reducedMotion: false,
      },
    });
    expect(store.settings.masterVolume).toBe(1);
    expect(store.settings.musicVolume).toBe(0);
    expect(store.settings.sfxVolume).toBe(0.25);

    const fallback = normalizeStore({
      settings: { masterVolume: 'loud', musicVolume: NaN, sfxVolume: Infinity },
    });
    expect(fallback.settings.masterVolume).toBe(DEFAULT_SETTINGS.masterVolume);
    expect(fallback.settings.musicVolume).toBe(DEFAULT_SETTINGS.musicVolume);
    expect(fallback.settings.sfxVolume).toBe(DEFAULT_SETTINGS.sfxVolume);
  });

  it('keeps valid quality/skin and falls back on invalid ones', () => {
    const valid = normalizeStore({
      settings: { quality: 'low', skinId: 'venom' },
    });
    expect(valid.settings.quality).toBe('low');
    expect(valid.settings.skinId).toBe('venom');

    const invalid = normalizeStore({
      settings: { quality: 'ultra', skinId: 'nonexistent' },
    });
    expect(invalid.settings.quality).toBe(DEFAULT_SETTINGS.quality);
    expect(invalid.settings.skinId).toBe(DEFAULT_SETTINGS.skinId);
  });

  it('coerces reducedMotion to a boolean', () => {
    expect(normalizeStore({ settings: { reducedMotion: 1 } }).settings.reducedMotion).toBe(true);
    expect(normalizeStore({ settings: { reducedMotion: 0 } }).settings.reducedMotion).toBe(false);
    expect(normalizeStore({ settings: { reducedMotion: 'yes' } }).settings.reducedMotion).toBe(true);
    expect(normalizeStore({}).settings.reducedMotion).toBe(false);
  });

  it('filters invalid score records and normalizes valid fields', () => {
    const store = normalizeStore({
      scores: [
        null,
        42,
        'nope',
        { score: '100' },
        { score: NaN },
        { score: Infinity },
        { score: -50, distance: -10.9, sector: -1, shards: -3.2, rank: 'GOLD', date: '2026-02-02T00:00:00.000Z' },
        { score: 123.6, distance: 45.9, sector: 2.8, shards: 7.9, rank: 'ABC', date: 123 },
      ],
    });
    expect(store.scores).toHaveLength(2);
    expect(store.scores[1]).toEqual({
      score: 0,
      distance: 0,
      sector: 0,
      shards: 0,
      rank: 'GO',
      date: '2026-02-02T00:00:00.000Z',
    });
    const [top] = store.scores;
    expect(top.score).toBe(124);
    expect(top.distance).toBe(45);
    expect(top.sector).toBe(2);
    expect(top.shards).toBe(7);
    expect(top.rank).toBe('AB');
    // Non-string date falls back to a parseable ISO string.
    expect(typeof top.date).toBe('string');
    expect(Number.isNaN(Date.parse(top.date))).toBe(false);
    // Missing/non-string date falls back to a parseable ISO string.
    const dated = normalizeStore({ scores: [{ score: 10, date: 123 }] });
    expect(typeof dated.scores[0].date).toBe('string');
    expect(Number.isNaN(Date.parse(dated.scores[0].date))).toBe(false);
    // Missing rank defaults to 'D'.
    expect(normalizeStore({ scores: [{ score: 10 }] }).scores[0].rank).toBe('D');
  });

  it('sorts scores descending and caps at top 8', () => {
    const rawScores = Array.from({ length: 12 }, (_, i) => makeRecord(i * 100));
    const store = normalizeStore({ scores: rawScores, bestScore: 100000 });
    expect(store.scores).toHaveLength(8);
    expect(store.scores.map((s) => s.score)).toEqual([1100, 1000, 900, 800, 700, 600, 500, 400]);
  });

  it('recomputes bestScore from records when missing or zero', () => {
    const store = normalizeStore({
      scores: [makeRecord(4200), makeRecord(8000), makeRecord(1500)],
    });
    expect(store.bestScore).toBe(8000);
    expect(store.scores.map((s) => s.score)).toEqual([8000, 4200, 1500]);
  });

  it('floors and clamps aggregate stats to non-negative values', () => {
    const store = normalizeStore({
      totalShards: 12.9,
      totalRuns: 7.8,
      bestScore: 999.6,
      bestDistance: 123.9,
    });
    expect(store.totalShards).toBe(12);
    expect(store.totalRuns).toBe(7);
    expect(store.bestScore).toBe(1000);
    expect(store.bestDistance).toBe(123);

    const negative = normalizeStore({
      totalShards: -5,
      totalRuns: -2,
      bestScore: -100,
      bestDistance: -50.5,
    });
    expect(negative.totalShards).toBe(0);
    expect(negative.totalRuns).toBe(0);
    expect(negative.bestScore).toBe(0);
    expect(negative.bestDistance).toBe(0);
  });
});

describe('saveStore / loadStore round trip', () => {
  it('round-trips through localStorage under STORAGE_KEY', () => {
    const data: PersistentData = {
      version: 1,
      settings: {
        masterVolume: 0.4,
        musicVolume: 0.3,
        sfxVolume: 0.9,
        quality: 'medium',
        skinId: 'crimson',
        reducedMotion: true,
      },
      scores: [makeRecord(13000), makeRecord(9000)],
      totalShards: 42,
      totalRuns: 5,
      bestScore: 13000,
      bestDistance: 700,
    };
    saveStore(data);
    expect(storage.mem.has(STORAGE_KEY)).toBe(true);
    expect(JSON.parse(storage.mem.get(STORAGE_KEY)!)).toEqual(data);
    expect(loadStore()).toEqual(data);
  });

  it('does not throw when localStorage.setItem throws', () => {
    vi.stubGlobal('localStorage', {
      ...storage.mock,
      setItem: () => {
        throw new Error('quota exceeded');
      },
    });
    expect(() => saveStore(defaultStore())).not.toThrow();
  });
});

describe('resetStore', () => {
  it('writes a fresh default store and returns defaults', () => {
    saveStore({ ...defaultStore(), bestScore: 50000, totalRuns: 9 });
    const fresh = resetStore();
    expect(fresh).toEqual(defaultStore());
    expect(JSON.parse(storage.mem.get(STORAGE_KEY)!)).toEqual(defaultStore());
    expect(loadStore()).toEqual(defaultStore());
  });
});

describe('addRun', () => {
  it('does not mutate the input store', () => {
    const store: PersistentData = {
      ...defaultStore(),
      scores: [makeRecord(500), makeRecord(300)],
      bestScore: 500,
      totalRuns: 2,
      totalShards: 4,
      bestDistance: 250,
    };
    const snapshot = JSON.parse(JSON.stringify(store)) as PersistentData;
    const originalSettings = store.settings;
    addRun(store, makeStats({ score: 9000, shards: 5 }), 'A');
    expect(store).toEqual(snapshot);
    expect(store.settings).toBe(originalSettings);
  });

  it('appends, sorts descending, and keeps only the top 8 scores', () => {
    const store: PersistentData = {
      ...defaultStore(),
      scores: [100, 900, 300, 800, 500, 700, 200, 600].map(makeRecord),
      bestScore: 900,
    };
    const res = addRun(store, makeStats({ score: 400 }), 'C');
    expect(res.store.scores).toHaveLength(8);
    expect(res.store.scores.map((s) => s.score)).toEqual([900, 800, 700, 600, 500, 400, 300, 200]);
    expect(res.store.scores).toContainEqual(res.record);

    const top = addRun(store, makeStats({ score: 1000 }), 'S');
    expect(top.store.scores).toHaveLength(8);
    expect(top.store.scores[0].score).toBe(1000);
    expect(top.store.scores.map((s) => s.score)).toEqual([1000, 900, 800, 700, 600, 500, 300, 200]);
  });

  it('returns a record with rounded/cleaned fields and an ISO date', () => {
    const res = addRun(
      defaultStore(),
      makeStats({ score: 1234.6, distance: 56.9, sector: 3.8, shards: 4.7 }),
      'GOLD',
    );
    expect(res.record.score).toBe(1235);
    expect(res.record.distance).toBe(56);
    expect(res.record.sector).toBe(3);
    expect(res.record.shards).toBe(4);
    expect(res.record.rank).toBe('GO');
    expect(new Date(res.record.date).toISOString()).toBe(res.record.date);
    expect(Number.isNaN(Date.parse(res.record.date))).toBe(false);

    // Negative fields clamp to zero; empty rank falls back to 'D'.
    const clamped = addRun(
      defaultStore(),
      makeStats({ score: -50, distance: -10.2, sector: -1.1, shards: -3.9 }),
      '',
    );
    expect(clamped.record.score).toBe(0);
    expect(clamped.record.distance).toBe(0);
    expect(clamped.record.sector).toBe(0);
    expect(clamped.record.shards).toBe(0);
    expect(clamped.record.rank).toBe('D');
  });

  it('computes isBest and previousBest; equal or lower score is not best', () => {
    const base = { ...defaultStore(), bestScore: 5000 };
    const higher = addRun(base, makeStats({ score: 5001 }), 'A');
    expect(higher.isBest).toBe(true);
    expect(higher.previousBest).toBe(5000);
    expect(higher.store.bestScore).toBe(5001);

    const equal = addRun(base, makeStats({ score: 5000 }), 'B');
    expect(equal.isBest).toBe(false);
    expect(equal.previousBest).toBe(5000);
    expect(equal.store.bestScore).toBe(5000);

    const lower = addRun(base, makeStats({ score: 2500 }), 'C');
    expect(lower.isBest).toBe(false);
    expect(lower.previousBest).toBe(5000);
    expect(lower.store.bestScore).toBe(5000);
  });

  it('updates totals and best distance', () => {
    const store: PersistentData = {
      ...defaultStore(),
      totalShards: 10,
      totalRuns: 3,
      bestScore: 4000,
      bestDistance: 600,
    };
    const res = addRun(store, makeStats({ score: 2000, distance: 450, shards: 7 }), 'C');
    expect(res.store.totalShards).toBe(17);
    expect(res.store.totalRuns).toBe(4);
    expect(res.store.bestScore).toBe(4000);
    expect(res.store.bestDistance).toBe(600);

    const farther = addRun(store, makeStats({ score: 3000, distance: 750, shards: 2 }), 'B');
    expect(farther.store.bestDistance).toBe(750);
    expect(farther.store.totalShards).toBe(12);
    expect(farther.store.totalRuns).toBe(4);
  });

  it('unlocks crimson when crossing 12000 from below', () => {
    const res = addRun({ ...defaultStore(), bestScore: 0 }, makeStats({ score: 13000 }), 'A');
    expect(res.unlockedSkins).toEqual(['crimson']);

    const exact = addRun({ ...defaultStore(), bestScore: 0 }, makeStats({ score: 12000 }), 'A');
    expect(exact.unlockedSkins).toEqual(['crimson']);

    const below = addRun({ ...defaultStore(), bestScore: 0 }, makeStats({ score: 11999 }), 'A');
    expect(below.unlockedSkins).toEqual([]);
  });

  it('unlocks venom and solar when jumping from 30000 to 90000', () => {
    const res = addRun({ ...defaultStore(), bestScore: 30000 }, makeStats({ score: 90000 }), 'S');
    expect(res.unlockedSkins).toEqual(['venom', 'solar']);
    expect(res.unlockedSkins).not.toContain('crimson');
  });

  it('does not re-unlock skins already earned at the previous best', () => {
    const res = addRun({ ...defaultStore(), bestScore: 12000 }, makeStats({ score: 15000 }), 'A');
    expect(res.unlockedSkins).toEqual([]);
    expect(res.isBest).toBe(true);
    expect(res.store.bestScore).toBe(15000);

    const lower = addRun({ ...defaultStore(), bestScore: 12000 }, makeStats({ score: 500 }), 'D');
    expect(lower.unlockedSkins).toEqual([]);
    expect(lower.store.bestScore).toBe(12000);
  });

  it('does not unlock when score equals the threshold from below only if not exceeding previousBest', () => {
    // previousBest already at 35000: venom was earned before, solar is still out of reach.
    const res = addRun({ ...defaultStore(), bestScore: 35000 }, makeStats({ score: 80000 }), 'S');
    expect(res.unlockedSkins).toEqual(['solar']);

    // Threshold equal to previousBest is not re-unlocked.
    const same = addRun({ ...defaultStore(), bestScore: 12000 }, makeStats({ score: 12000 }), 'A');
    expect(same.unlockedSkins).toEqual([]);
  });
});
