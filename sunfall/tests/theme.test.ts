import { describe, expect, it } from 'vitest';
import {
  blendThemes,
  lerpHex,
  ThemeManager,
} from '../src/core/themeBlender';
import { THEMES } from '../src/core/themes';
import type { Theme } from '../src/core/types';

const HEX_RE = /^#[0-9a-f]{6}$/;

const COLOR_KEYS = [
  'skyTop',
  'skyMid',
  'skyBottom',
  'sunCore',
  'sunEdge',
  'primary',
  'secondary',
  'accent',
  'fog',
  'trackBase',
  'trackEdge',
  'building',
  'window',
  'hemiSky',
  'hemiGround',
  'particle',
] as const;

function channels(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

describe('lerpHex', () => {
  it('returns the inputs at t=0 and t=1, normalized to lowercase', () => {
    expect(lerpHex('#000000', '#ffffff', 0)).toBe('#000000');
    expect(lerpHex('#000000', '#ffffff', 1)).toBe('#ffffff');
    expect(lerpHex('#4DF3FF', '#FF2D8A', 0)).toBe('#4df3ff');
    expect(lerpHex('#4DF3FF', '#FF2D8A', 1)).toBe('#ff2d8a');
  });

  it('blends #000000 -> #ffffff to #808080 (allowing 7f rounding) at midpoint', () => {
    const mid = lerpHex('#000000', '#ffffff', 0.5);
    expect(mid).toMatch(HEX_RE);
    expect(['#7f7f7f', '#808080']).toContain(mid);
  });

  it('accepts 3-digit hex shorthand', () => {
    expect(lerpHex('#fff', '#000', 0)).toBe('#ffffff');
    expect(lerpHex('#fff', '#000', 1)).toBe('#000000');
    expect(lerpHex('#f00', '#00f', 0.5)).toBe('#800080');
    expect(lerpHex('#000', '#fff', 0.5)).toMatch(/^#(7f|80){3}$/);
  });

  it('clamps t below 0 and above 1', () => {
    expect(lerpHex('#123456', '#abcdef', -1)).toBe('#123456');
    expect(lerpHex('#123456', '#abcdef', 2)).toBe('#abcdef');
    expect(lerpHex('#123456', '#abcdef', -0.001)).toBe('#123456');
    expect(lerpHex('#123456', '#abcdef', 100)).toBe('#abcdef');
  });

  it('always outputs lowercase #rrggbb', () => {
    const pairs: Array<[string, string, number]> = [
      ['#FF00AA', '#00FF00', 0.33],
      ['#fff', '#123456', 0.7],
      ['#000000', '#000000', 0.5],
    ];
    for (const [a, b, t] of pairs) {
      const out = lerpHex(a, b, t);
      expect(out).toMatch(HEX_RE);
      expect(out).toBe(out.toLowerCase());
    }
  });
});

describe('blendThemes', () => {
  const A = THEMES[0];
  const B = THEMES[2];

  it('t=0 deep-equals theme A', () => {
    const blended = blendThemes(A, B, 0);
    expect(blended).toEqual(A);
    expect(blended).not.toBe(A);
  });

  it('t=1 equals theme B', () => {
    const blended = blendThemes(A, B, 1);
    expect(blended).toEqual(B);
    // Fog density is a float interpolation; verify it lands on B's value.
    expect(blended.fogDensity).toBeCloseTo(B.fogDensity, 12);
    expect(blended).not.toBe(B);
  });

  it('interpolates fogDensity linearly at t=0.25', () => {
    const blended = blendThemes(A, B, 0.25);
    const expected = A.fogDensity + (B.fogDensity - A.fogDensity) * 0.25;
    expect(blended.fogDensity).toBeCloseTo(expected, 12);
  });

  it('snaps weather, sunStyle, id, name (and tagline) at t=0.5', () => {
    const before = blendThemes(A, B, 0.49);
    expect(before.weather).toBe(A.weather);
    expect(before.sunStyle).toBe(A.sunStyle);
    expect(before.id).toBe(A.id);
    expect(before.name).toBe(A.name);
    expect(before.tagline).toBe(A.tagline);

    const at = blendThemes(A, B, 0.5);
    expect(at.weather).toBe(B.weather);
    expect(at.sunStyle).toBe(B.sunStyle);
    expect(at.id).toBe(B.id);
    expect(at.name).toBe(B.name);
    expect(at.tagline).toBe(B.tagline);

    const after = blendThemes(A, B, 0.9);
    expect(after.weather).toBe(B.weather);
    expect(after.sunStyle).toBe(B.sunStyle);
    expect(after.id).toBe(B.id);
    expect(after.name).toBe(B.name);
  });

  it('clamps out-of-range t to [0, 1] behavior', () => {
    expect(blendThemes(A, B, -1)).toEqual(A);
    expect(blendThemes(A, B, 2)).toEqual(B);
  });

  it('produces valid hex colors for every theme pair at various t', () => {
    for (let i = 0; i < THEMES.length; i++) {
      for (let j = 0; j < THEMES.length; j++) {
        for (const t of [0, 0.1, 0.25, 0.5, 0.75, 1]) {
          const blended = blendThemes(THEMES[i], THEMES[j], t);
          for (const key of COLOR_KEYS) {
            expect(blended[key]).toMatch(HEX_RE);
          }
          expect(Number.isFinite(blended.fogDensity)).toBe(true);
        }
      }
    }
  });

  it('symmetric midpoint matches within 1 per channel from either direction', () => {
    for (let i = 0; i < THEMES.length; i++) {
      for (let j = i + 1; j < THEMES.length; j++) {
        const ab = blendThemes(THEMES[i], THEMES[j], 0.5);
        const ba = blendThemes(THEMES[j], THEMES[i], 0.5);
        for (const key of COLOR_KEYS) {
          const ca = channels(ab[key]);
          const cb = channels(ba[key]);
          for (let c = 0; c < 3; c++) {
            expect(Math.abs(ca[c] - cb[c])).toBeLessThanOrEqual(1);
          }
        }
        expect(ab.fogDensity).toBeCloseTo(ba.fogDensity, 12);
      }
    }
  });

  it('midpoint colors lie between endpoints per channel', () => {
    const blended = blendThemes(A, B, 0.5);
    for (const key of COLOR_KEYS) {
      const ca = channels(A[key]);
      const cb = channels(B[key]);
      const mid = channels(blended[key]);
      for (let c = 0; c < 3; c++) {
        const lo = Math.min(ca[c], cb[c]);
        const hi = Math.max(ca[c], cb[c]);
        expect(mid[c]).toBeGreaterThanOrEqual(lo);
        expect(mid[c]).toBeLessThanOrEqual(hi);
      }
    }
  });

  it('does not mutate input themes', () => {
    const aCopy: Theme = { ...THEMES[0] };
    const bCopy: Theme = { ...THEMES[1] };
    blendThemes(aCopy, bCopy, 0.37);
    expect(aCopy).toEqual(THEMES[0]);
    expect(bCopy).toEqual(THEMES[1]);
  });
});

describe('ThemeManager', () => {
  it('initial theme matches THEMES[initialSector % 4]', () => {
    expect(new ThemeManager(0).theme).toEqual(THEMES[0]);
    expect(new ThemeManager(2).theme).toEqual(THEMES[2]);
    expect(new ThemeManager(5).theme).toEqual(THEMES[1]);
    expect(new ThemeManager(7).theme).toEqual(THEMES[3]);
    // Default constructor starts on THEMES[0] with the documented duration.
    const def = new ThemeManager();
    expect(def.theme).toEqual(THEMES[0]);
    expect(def.mix).toBe(1);
    expect(def.duration).toBeGreaterThan(0);
  });

  it('update when mix=1 keeps the current theme', () => {
    const tm = new ThemeManager(1);
    const before = { ...tm.theme };
    const after = tm.update(0.5);
    expect(tm.mix).toBe(1);
    expect(after).toEqual(before);
    expect(after).toEqual(THEMES[1]);
    expect(tm.theme).toEqual(THEMES[1]);
  });

  it('transitionTo(2) sets mix 0 and from/to to current/target', () => {
    const tm = new ThemeManager(0);
    tm.transitionTo(2);
    expect(tm.mix).toBe(0);
    expect(tm.from).toEqual(THEMES[0]);
    expect(tm.to).toEqual(THEMES[2]);
    // Snap writes at update(0) -> mix 0 -> theme equals from.
    expect(tm.update(0)).toEqual(THEMES[0]);
  });

  it('successive updates advance mix by dt/duration, capped at 1', () => {
    const tm = new ThemeManager(0, 2.4);
    tm.transitionTo(2);
    tm.update(0.24);
    expect(tm.mix).toBeCloseTo(0.1, 12);
    tm.update(0.24);
    expect(tm.mix).toBeCloseTo(0.2, 12);
    tm.update(10);
    expect(tm.mix).toBe(1);
  });

  it('produces an intermediate blended theme mid-transition', () => {
    const tm = new ThemeManager(0, 1);
    tm.transitionTo(2);
    tm.update(0.5);
    expect(tm.mix).toBeCloseTo(0.5, 12);
    expect(tm.theme.skyBottom).not.toBe(THEMES[0].skyBottom);
    expect(tm.theme.skyBottom).not.toBe(THEMES[2].skyBottom);
    expect(tm.theme.skyBottom).toMatch(HEX_RE);
    expect(tm.theme).toEqual(blendThemes(THEMES[0], THEMES[2], 0.5));
  });

  it('after enough updates the theme equals the target theme', () => {
    const tm = new ThemeManager(0, 0.5);
    tm.transitionTo(3);
    tm.update(0.25);
    tm.update(0.25);
    tm.update(0.25);
    expect(tm.mix).toBe(1);
    expect(tm.theme).toEqual(THEMES[3]);
    // Further updates keep it on the target.
    tm.update(1);
    expect(tm.theme).toEqual(THEMES[3]);
  });

  it('mixing while already transitioning starts from the current blended theme', () => {
    const tm = new ThemeManager(0, 1);
    tm.transitionTo(2);
    tm.update(0.5);
    const mid = { ...tm.theme };
    expect(mid).toEqual(blendThemes(THEMES[0], THEMES[2], 0.5));

    tm.transitionTo(3);
    expect(tm.mix).toBe(0);
    expect(tm.from).toEqual(mid);
    expect(tm.from).not.toEqual(THEMES[0]);
    expect(tm.to).toEqual(THEMES[3]);
    expect(tm.update(0)).toEqual(mid);
  });

  it('snapTo(3) immediately sets theme and mix=1', () => {
    const tm = new ThemeManager(0);
    tm.transitionTo(1);
    tm.update(0.2);
    const snapped = tm.snapTo(3);
    expect(tm.mix).toBe(1);
    expect(snapped).toEqual(THEMES[3]);
    expect(tm.theme).toEqual(THEMES[3]);
    expect(tm.from).toEqual(THEMES[3]);
    expect(tm.to).toEqual(THEMES[3]);
    expect(tm.theme).toBe(snapped);
    // Updates after snap keep the snapped theme.
    expect(tm.update(0.3)).toEqual(THEMES[3]);
  });

  it('wraps looping sector indices (transitionTo(6) targets THEMES[2])', () => {
    const tm = new ThemeManager(1);
    tm.transitionTo(6);
    expect(tm.to).toEqual(THEMES[2]);
    expect(tm.to.id).toBe(THEMES[2].id);
    tm.update(1);
    tm.update(10);
    expect(tm.theme).toEqual(THEMES[2]);
  });

  it('wraps negative sector indices', () => {
    expect(new ThemeManager(-1).theme).toEqual(THEMES[3]);
    const tm = new ThemeManager(0);
    tm.transitionTo(-1);
    expect(tm.to).toEqual(THEMES[3]);
    expect(tm.snapTo(-3)).toEqual(THEMES[1]);
    expect(tm.mix).toBe(1);
  });

  it('honors a custom duration', () => {
    const short = new ThemeManager(0, 0.5);
    short.transitionTo(1);
    short.update(0.125);
    expect(short.mix).toBeCloseTo(0.25, 12);
    short.update(0.125);
    expect(short.mix).toBeCloseTo(0.5, 12);
    short.update(0.5);
    expect(short.mix).toBe(1);

    const long = new ThemeManager(0, 5);
    long.transitionTo(2);
    long.update(1);
    expect(long.mix).toBeCloseTo(0.2, 12);
  });

  it('keeps from/to distinct copies of themes (no aliasing mutation)', () => {
    const tm = new ThemeManager(0);
    tm.transitionTo(2);
    expect(tm.from).not.toBe(THEMES[0]);
    expect(tm.to).not.toBe(THEMES[2]);
    expect(tm.theme).not.toBe(THEMES[0]);
  });
});
