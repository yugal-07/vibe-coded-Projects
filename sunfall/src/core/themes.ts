// Four forgotten districts of the temple. Flat, earthy palettes — torchlight, stone, moss and gold.
import { SECTOR } from './config';
import type { SectorTheme, Theme } from './types';

export const THEMES: readonly SectorTheme[] = [
  {
    id: 'sun-gate',
    name: 'SUN GATE',
    tagline: 'The stone remembers every footstep.',
    skyTop: '#1e4c63',
    skyMid: '#6e8f92',
    skyBottom: '#f0b66e',
    sunCore: '#fff0c8',
    sunEdge: '#e88a45',
    primary: '#c25a30',
    secondary: '#3f6b4f',
    accent: '#e3b24a',
    fog: '#d8ae78',
    fogDensity: 0.0023,
    trackBase: '#b79a6e',
    trackEdge: '#e3b24a',
    building: '#a08565',
    window: '#ffc46b',
    hemiSky: '#ffe0b0',
    hemiGround: '#5d4a32',
    particle: '#ffe3a6',
    weather: 'motes',
    sunStyle: 'banded',
  },
  {
    id: 'jade-canopy',
    name: 'JADE CANOPY',
    tagline: 'The jungle keeps what it catches.',
    skyTop: '#24545c',
    skyMid: '#6fa69a',
    skyBottom: '#dce3bc',
    sunCore: '#fff6d8',
    sunEdge: '#e9cf8a',
    primary: '#c97a3a',
    secondary: '#3f7a4e',
    accent: '#e7c45a',
    fog: '#a8c3a0',
    fogDensity: 0.0028,
    trackBase: '#8f9374',
    trackEdge: '#d7be7c',
    building: '#647462',
    window: '#f5d488',
    hemiSky: '#eaf0d0',
    hemiGround: '#2c4634',
    particle: '#e6f0b8',
    weather: 'rain',
    sunStyle: 'eclipse',
  },
  {
    id: 'ember-temple',
    name: 'EMBER TEMPLE',
    tagline: 'Where the old fires still burn.',
    skyTop: '#2e1b1a',
    skyMid: '#6e3527',
    skyBottom: '#dd7a3c',
    sunCore: '#ffd9a0',
    sunEdge: '#ef6a30',
    primary: '#d95d30',
    secondary: '#5e6b45',
    accent: '#f2b84b',
    fog: '#4d2b20',
    fogDensity: 0.0028,
    trackBase: '#6f5a4a',
    trackEdge: '#e0a055',
    building: '#493a33',
    window: '#ffb35e',
    hemiSky: '#f2a56a',
    hemiGround: '#2a1914',
    particle: '#ffc078',
    weather: 'embers',
    sunStyle: 'furnace',
  },
  {
    id: 'eclipse-sanctum',
    name: 'ECLIPSE SANCTUM',
    tagline: 'Run where the sun cannot follow.',
    skyTop: '#0f1a2b',
    skyMid: '#253c57',
    skyBottom: '#b7a586',
    sunCore: '#f7f0dc',
    sunEdge: '#c9b58a',
    primary: '#c9a45c',
    secondary: '#39584e',
    accent: '#e8dcc0',
    fog: '#162634',
    fogDensity: 0.0026,
    trackBase: '#4a5058',
    trackEdge: '#c9a45c',
    building: '#2b3644',
    window: '#f2d58a',
    hemiSky: '#9fb4cc',
    hemiGround: '#17212c',
    particle: '#f0e6c8',
    weather: 'rift',
    sunStyle: 'eclipse',
  },
];

/** Index into THEMES for a zero-based sector. */
export function themeIndexForSector(sectorIndex: number): number {
  return ((sectorIndex % SECTOR.themeCount) + SECTOR.themeCount) % SECTOR.themeCount;
}

/** Visual theme for a sector (same 4 palettes loop, with a MK.II+ name). */
export function getSectorTheme(sectorIndex: number): SectorTheme {
  const base = THEMES[themeIndexForSector(sectorIndex)];
  const loop = Math.floor(Math.max(0, sectorIndex) / SECTOR.themeCount);
  if (loop === 0) return base;
  const roman = ['', '', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][Math.min(loop + 1, 10)];
  return { ...base, name: `${base.name} // MK ${roman}` };
}

export function sectorLength(sectorIndex: number): number {
  const loop = Math.floor(Math.max(0, sectorIndex) / SECTOR.themeCount);
  return SECTOR.baseLength + loop * SECTOR.lengthPerLoop;
}

/** Speed floor (m/s) for a sector. */
export function sectorBaseSpeed(sectorIndex: number): number {
  return SECTOR.baseSpeedStep * Math.max(0, sectorIndex) + 37;
}

/** Distance at which a sector begins (sector 0 starts at 0). */
export function sectorStartDistance(sectorIndex: number): number {
  let total = 0;
  for (let i = 0; i < sectorIndex; i++) total += sectorLength(i);
  return total;
}

export interface SectorLocation {
  index: number;
  local: number;
  progress: number;
  length: number;
  themeIndex: number;
  loop: number;
}

/** Which sector contains a given run distance. */
export function sectorAtDistance(distance: number): SectorLocation {
  let d = Math.max(0, distance);
  let index = 0;
  while (d >= sectorLength(index)) {
    d -= sectorLength(index);
    index++;
  }
  const length = sectorLength(index);
  return {
    index,
    local: d,
    progress: length > 0 ? d / length : 0,
    length,
    themeIndex: themeIndexForSector(index),
    loop: Math.floor(index / SECTOR.themeCount),
  };
}
