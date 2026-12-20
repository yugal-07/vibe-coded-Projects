// NEONFALL — quality tier presets shared by renderer, PostFX, weather and city modules.

import type { QualityTier } from './types';

export interface QualityPreset {
  tier: QualityTier;
  label: string;
  /** Max renderer pixel ratio. */
  pixelRatioCap: number;
  /** Renderer creation hint. */
  antialias: boolean;
  /** PostFX bloom enabled. */
  bloom: boolean;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  chromaticAberration: boolean;
  speedBlur: boolean;
  /** Maximum live particles. */
  particleMax: number;
  /** Multiplier for weather spawn density. */
  weatherDensity: number;
  speedLineCount: number;
  /** Multiplier for building instances. */
  cityDensity: number;
  /** Trail history points. */
  trailLength: number;
  /** Shadow map size; 0 disables shadows. */
  shadowMapSize: number;
  /** Internal render scale. */
  resolutionScale: number;
}

export const QUALITY_PRESETS: Record<QualityTier, QualityPreset> = {
  high: {
    tier: 'high',
    label: 'High',
    pixelRatioCap: 2,
    antialias: true,
    bloom: true,
    bloomStrength: 0.85,
    bloomRadius: 0.7,
    bloomThreshold: 0.6,
    chromaticAberration: true,
    speedBlur: true,
    particleMax: 900,
    weatherDensity: 1,
    speedLineCount: 140,
    cityDensity: 1,
    trailLength: 32,
    shadowMapSize: 2048,
    resolutionScale: 1,
  },
  medium: {
    tier: 'medium',
    label: 'Medium',
    pixelRatioCap: 1.5,
    antialias: true,
    bloom: true,
    bloomStrength: 0.6,
    bloomRadius: 0.55,
    bloomThreshold: 0.68,
    chromaticAberration: false,
    speedBlur: true,
    particleMax: 450,
    weatherDensity: 0.55,
    speedLineCount: 80,
    cityDensity: 0.72,
    trailLength: 22,
    shadowMapSize: 1024,
    resolutionScale: 1,
  },
  low: {
    tier: 'low',
    label: 'Low',
    pixelRatioCap: 1,
    antialias: false,
    bloom: false,
    bloomStrength: 0,
    bloomRadius: 0,
    bloomThreshold: 1,
    chromaticAberration: false,
    speedBlur: false,
    particleMax: 200,
    weatherDensity: 0.25,
    speedLineCount: 36,
    cityDensity: 0.45,
    trailLength: 14,
    shadowMapSize: 0,
    resolutionScale: 0.85,
  },
};

export function getQualityPreset(tier: QualityTier): QualityPreset {
  return QUALITY_PRESETS[tier] ?? QUALITY_PRESETS.high;
}

interface NavigatorHints {
  hardwareConcurrency?: number;
  deviceMemory?: number;
}

/** Pick a sensible default tier from device hints (safe in node/tests). */
export function recommendQualityTier(): QualityTier {
  if (typeof navigator === 'undefined') return 'high';
  const nav = navigator as Navigator & NavigatorHints;
  const memory = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : undefined;
  const cores = typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : undefined;

  let coarsePointer = false;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    coarsePointer = window.matchMedia('(pointer: coarse)').matches;
  }

  if (memory !== undefined && memory <= 2) return 'low';
  if (coarsePointer || (cores !== undefined && cores <= 4) || (memory !== undefined && memory <= 4)) {
    return 'medium';
  }
  return 'high';
}

/** Clamp any arbitrary value to a valid tier. */
export function asQualityTier(value: unknown): QualityTier {
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (v === 'low' || v === 'medium' || v === 'high') return v;
  }
  return 'high';
}
