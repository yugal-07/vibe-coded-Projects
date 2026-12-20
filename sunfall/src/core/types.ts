// NEONFALL — shared types and module contracts.

export type GamePhase = 'loading' | 'menu' | 'countdown' | 'playing' | 'paused' | 'gameover';
export type QualityTier = 'low' | 'medium' | 'high';
export type WeatherKind = 'rain' | 'motes' | 'embers' | 'rift';
export type SunStyle = 'banded' | 'eclipse' | 'furnace' | 'rift';

/** A sector's complete visual identity. All colors are CSS hex strings (#rrggbb). */
export interface Theme {
  id: string;
  name: string;
  tagline: string;
  /** Sky gradient stops. */
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  /** Sun / singularity colors. */
  sunCore: string;
  sunEdge: string;
  /** Neon brand colors. */
  primary: string;
  secondary: string;
  accent: string;
  /** Distance fog. */
  fog: string;
  fogDensity: number;
  /** Track materials. */
  trackBase: string;
  trackEdge: string;
  /** Cityscape. */
  building: string;
  window: string;
  /** Lights. */
  hemiSky: string;
  hemiGround: string;
  particle: string;
  weather: WeatherKind;
  sunStyle: SunStyle;
}

export type BlendedTheme = Theme;

export interface SectorTheme extends Theme {
  id: string;
  name: string;
  tagline: string;
}

export interface InputState {
  /** -1 (left) .. +1 (right). */
  steer: number;
  boost: boolean;
  brake: boolean;
  jump: boolean;
  /** True for the single frame a jump was requested. */
  jumpPressed: boolean;
  /** True for the single frame pause was requested. */
  pausePressed: boolean;
}

export interface RunStats {
  score: number;
  distance: number;
  shards: number;
  nearMisses: number;
  cleanHops: number;
  gates: number;
  hits: number;
  topSpeed: number;
  maxChain: number;
  maxMultiplier: number;
  /** Zero-based sector reached. */
  sector: number;
  duration: number;
}

export interface RankInfo {
  grade: 'S' | 'A' | 'B' | 'C' | 'D';
  title: string;
  color: string;
}

export interface Settings {
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  quality: QualityTier;
  skinId: string;
  reducedMotion: boolean;
}

export interface RunRecord {
  score: number;
  distance: number;
  sector: number;
  shards: number;
  rank: string;
  date: string;
}

export interface PersistentData {
  version: 1;
  settings: Settings;
  scores: RunRecord[];
  totalShards: number;
  totalRuns: number;
  bestScore: number;
  bestDistance: number;
}

export interface BikeSkin {
  id: string;
  name: string;
  tagline: string;
  /** Best score needed to unlock this skin. */
  unlockScore: number;
  body: string;
  secondary: string;
  accent: string;
  thruster: string;
  trail: string;
  underglow: string;
  chrome: string;
  swatch: [string, string];
}

export interface ScoreEvent {
  kind: 'shard' | 'nearMiss' | 'cleanHop' | 'gate' | 'cell' | 'shield' | 'hit';
  points: number;
  label: string;
  chain: number;
  multiplier: number;
}

export interface AddRunResult {
  store: PersistentData;
  record: RunRecord;
  isBest: boolean;
  previousBest: number;
  unlockedSkins: string[];
}
