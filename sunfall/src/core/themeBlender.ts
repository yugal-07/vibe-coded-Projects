// Smoothly blends one sector's Theme into the next (no hard palette cuts mid-run).
import { THEMES } from './themes';
import type { Theme } from './types';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** Blend two hex colors in sRGB. t=0 -> a, t=1 -> b. */
export function lerpHex(a: string, b: string, t: number): string {
  const k = Math.max(0, Math.min(1, t));
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  return rgbToHex(ar + (br - ar) * k, ag + (bg - ag) * k, ab + (bb - ab) * k);
}

/** Blend every color + scalar of two themes. Weather/sunStyle/id/name snap at t >= 0.5. */
export function blendThemes(a: Theme, b: Theme, t: number): Theme {
  const k = Math.max(0, Math.min(1, t));
  const useB = k >= 0.5;
  return {
    id: useB ? b.id : a.id,
    name: useB ? b.name : a.name,
    tagline: useB ? b.tagline : a.tagline,
    skyTop: lerpHex(a.skyTop, b.skyTop, k),
    skyMid: lerpHex(a.skyMid, b.skyMid, k),
    skyBottom: lerpHex(a.skyBottom, b.skyBottom, k),
    sunCore: lerpHex(a.sunCore, b.sunCore, k),
    sunEdge: lerpHex(a.sunEdge, b.sunEdge, k),
    primary: lerpHex(a.primary, b.primary, k),
    secondary: lerpHex(a.secondary, b.secondary, k),
    accent: lerpHex(a.accent, b.accent, k),
    fog: lerpHex(a.fog, b.fog, k),
    fogDensity: a.fogDensity + (b.fogDensity - a.fogDensity) * k,
    trackBase: lerpHex(a.trackBase, b.trackBase, k),
    trackEdge: lerpHex(a.trackEdge, b.trackEdge, k),
    building: lerpHex(a.building, b.building, k),
    window: lerpHex(a.window, b.window, k),
    hemiSky: lerpHex(a.hemiSky, b.hemiSky, k),
    hemiGround: lerpHex(a.hemiGround, b.hemiGround, k),
    particle: lerpHex(a.particle, b.particle, k),
    weather: useB ? b.weather : a.weather,
    sunStyle: useB ? b.sunStyle : a.sunStyle,
  };
}

/** Holds the live blended theme and runs cross-fades when the sector changes. */
export class ThemeManager {
  /** The current, already-blended theme. Read this every frame. */
  theme: Theme;
  from: Theme;
  to: Theme;
  mix = 1;
  /** Cross-fade duration in seconds. */
  readonly duration: number;

  constructor(initialSector = 0, duration = 2.4) {
    this.duration = Math.max(0.01, duration);
    const base = THEMES[((initialSector % THEMES.length) + THEMES.length) % THEMES.length];
    this.theme = { ...base };
    this.from = { ...base };
    this.to = { ...base };
  }

  /** Begin fading toward the theme for `sectorIndex`. */
  transitionTo(sectorIndex: number): void {
    const target = THEMES[((sectorIndex % THEMES.length) + THEMES.length) % THEMES.length];
    this.from = { ...this.theme };
    this.to = { ...target };
    this.mix = 0;
  }

  /** Advance the blend and return the current theme. */
  update(dt: number): Theme {
    if (this.mix < 1) {
      this.mix = Math.min(1, this.mix + dt / this.duration);
      this.theme = blendThemes(this.from, this.to, this.mix);
    } else {
      this.theme = { ...this.to };
    }
    return this.theme;
  }

  /** Snap immediately to a sector's theme (used when entering menu/restarting). */
  snapTo(sectorIndex: number): Theme {
    const base = THEMES[((sectorIndex % THEMES.length) + THEMES.length) % THEMES.length];
    this.theme = { ...base };
    this.from = { ...base };
    this.to = { ...base };
    this.mix = 1;
    return this.theme;
  }
}
