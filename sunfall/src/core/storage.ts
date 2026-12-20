// localStorage persistence: settings, leaderboard, lifetime stats, skin unlocks.
// All reads are defensive (corrupt/missing data falls back to defaults).
import { STORAGE_KEY } from './config';
import { SKINS } from './skins';
import type { AddRunResult, PersistentData, RunRecord, RunStats, Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
  masterVolume: 0.8,
  musicVolume: 0.7,
  sfxVolume: 0.85,
  quality: 'high',
  skinId: 'azure',
  reducedMotion: false,
};

const MAX_SCORES = 8;

export function defaultStore(): PersistentData {
  return {
    version: 1,
    settings: { ...DEFAULT_SETTINGS },
    scores: [],
    totalShards: 0,
    totalRuns: 0,
    bestScore: 0,
    bestDistance: 0,
  };
}

function clamp01(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, n));
}

function normalizeSettings(raw: unknown): Settings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings>;
  const quality = s.quality === 'low' || s.quality === 'medium' || s.quality === 'high'
    ? s.quality
    : DEFAULT_SETTINGS.quality;
  const skinId = SKINS.some((k) => k.id === s.skinId) ? (s.skinId as string) : DEFAULT_SETTINGS.skinId;
  return {
    masterVolume: clamp01(s.masterVolume, DEFAULT_SETTINGS.masterVolume),
    musicVolume: clamp01(s.musicVolume, DEFAULT_SETTINGS.musicVolume),
    sfxVolume: clamp01(s.sfxVolume, DEFAULT_SETTINGS.sfxVolume),
    quality,
    skinId,
    reducedMotion: Boolean(s.reducedMotion),
  };
}

function normalizeRecord(raw: unknown): RunRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<RunRecord>;
  if (typeof r.score !== 'number' || !Number.isFinite(r.score)) return null;
  return {
    score: Math.max(0, Math.round(r.score)),
    distance: Math.max(0, Math.floor(Number(r.distance) || 0)),
    sector: Math.max(0, Math.floor(Number(r.sector) || 0)),
    shards: Math.max(0, Math.floor(Number(r.shards) || 0)),
    rank: typeof r.rank === 'string' ? r.rank.slice(0, 2) : 'D',
    date: typeof r.date === 'string' ? r.date : new Date().toISOString(),
  };
}

export function normalizeStore(raw: unknown): PersistentData {
  const base = defaultStore();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<PersistentData>;
  const scores = Array.isArray(r.scores)
    ? r.scores.map(normalizeRecord).filter((x): x is RunRecord => x !== null)
    : [];
  scores.sort((a, b) => b.score - a.score);
  return {
    version: 1,
    settings: normalizeSettings(r.settings),
    scores: scores.slice(0, MAX_SCORES),
    totalShards: Math.max(0, Math.floor(Number(r.totalShards) || 0)),
    totalRuns: Math.max(0, Math.floor(Number(r.totalRuns) || 0)),
    bestScore: Math.max(0, Math.round(Number(r.bestScore) || scores[0]?.score || 0)),
    bestDistance: Math.max(0, Math.floor(Number(r.bestDistance) || 0)),
  };
}

export function loadStore(): PersistentData {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return defaultStore();
    return normalizeStore(JSON.parse(raw));
  } catch {
    return defaultStore();
  }
}

export function saveStore(data: PersistentData): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Storage unavailable or full — game still works for this session.
  }
}

export function resetStore(): PersistentData {
  const fresh = defaultStore();
  saveStore(fresh);
  return fresh;
}

/**
 * Record a finished run. Returns a new store (never mutates the input), the inserted
 * record, whether it beat the old best, and any skins newly unlocked by the new best.
 */
export function addRun(store: PersistentData, stats: RunStats, rank: string): AddRunResult {
  const previousBest = store.bestScore;
  const record: RunRecord = {
    score: Math.max(0, Math.round(stats.score)),
    distance: Math.max(0, Math.floor(stats.distance)),
    sector: Math.max(0, Math.floor(stats.sector)),
    shards: Math.max(0, Math.floor(stats.shards)),
    rank: rank.slice(0, 2) || 'D',
    date: new Date().toISOString(),
  };
  const scores = [...store.scores, record].sort((a, b) => b.score - a.score).slice(0, MAX_SCORES);
  const bestScore = Math.max(previousBest, record.score);
  const unlockedSkins = SKINS.filter(
    (skin) => skin.unlockScore > previousBest && skin.unlockScore <= bestScore,
  ).map((skin) => skin.id);
  const next: PersistentData = {
    ...store,
    settings: { ...store.settings },
    scores,
    totalShards: store.totalShards + record.shards,
    totalRuns: store.totalRuns + 1,
    bestScore,
    bestDistance: Math.max(store.bestDistance, record.distance),
  };
  return { store: next, record, isBest: record.score > previousBest, previousBest, unlockedSkins };
}
