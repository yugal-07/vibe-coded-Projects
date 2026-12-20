import { describe, expect, it } from 'vitest';
import { hash2, hashString, mulberry32, Rng } from '../src/core/rng';
import {
  formatDistance,
  formatMultiplier,
  formatPercent,
  formatScore,
  formatSpeedKmh,
  formatTime,
} from '../src/core/format';
import { getSkin, isSkinUnlocked, SKINS } from '../src/core/skins';
import {
  getSectorTheme,
  sectorAtDistance,
  sectorBaseSpeed,
  sectorLength,
  sectorStartDistance,
  THEMES,
  themeIndexForSector,
} from '../src/core/themes';
import {
  asQualityTier,
  getQualityPreset,
  QUALITY_PRESETS,
  recommendQualityTier,
} from '../src/core/quality';
import type { QualityTier } from '../src/core/types';

const HEX = /^#[0-9a-fA-F]{6}$/;

describe('Rng', () => {
  it('produces the same sequence for the same seed', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    const seqA = Array.from({ length: 20 }, () => a.next());
    const seqB = Array.from({ length: 20 }, () => b.next());
    expect(seqA).toEqual(seqB);

    const c = new Rng(43);
    const seqC = Array.from({ length: 20 }, () => c.next());
    expect(seqC).not.toEqual(seqA);
  });

  it('next() stays in [0, 1)', () => {
    const rng = new Rng(7);
    for (let i = 0; i < 2000; i++) {
      const v = rng.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('range() respects [min, max) bounds', () => {
    const rng = new Rng(99);
    for (let i = 0; i < 1000; i++) {
      const v = rng.range(-5, 5);
      expect(v).toBeGreaterThanOrEqual(-5);
      expect(v).toBeLessThan(5);
    }
  });

  it('int() returns integers within inclusive bounds, hitting both ends', () => {
    const rng = new Rng(1234);
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const v = rng.int(3, 7);
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(7);
      seen.add(v);
    }
    expect(seen.has(3)).toBe(true);
    expect(seen.has(7)).toBe(true);
    // Single-value range is fixed.
    expect(rng.int(5, 5)).toBe(5);
  });

  it('pick() always returns an element of the array', () => {
    const items = ['a', 'b', 'c'] as const;
    const rng = new Rng(55);
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const v = rng.pick(items);
      expect(items).toContain(v);
      seen.add(v);
    }
    expect(seen.size).toBeGreaterThan(1);
    expect(rng.pick(['only'])).toBe('only');
  });

  it('chance(0) is always false and chance(1) is always true', () => {
    const rng = new Rng(2024);
    for (let i = 0; i < 500; i++) {
      expect(rng.chance(0)).toBe(false);
      expect(rng.chance(1)).toBe(true);
    }
  });

  it('fork() is deterministic for equal parents and salt, and yields distinct streams', () => {
    const fa = new Rng(321).fork(11);
    const fb = new Rng(321).fork(11);
    expect(Array.from({ length: 10 }, () => fa.next())).toEqual(
      Array.from({ length: 10 }, () => fb.next()),
    );

    const child1 = new Rng(321).fork(1);
    const child2 = new Rng(321).fork(2);
    expect(Array.from({ length: 10 }, () => child1.next())).not.toEqual(
      Array.from({ length: 10 }, () => child2.next()),
    );

    const parent = new Rng(321);
    const child = new Rng(321).fork(11);
    expect(child.next()).not.toBe(parent.next());
  });

  it('mulberry32 is deterministic for the same seed', () => {
    const a = mulberry32(77);
    const b = mulberry32(77);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it('hashString is deterministic and differs for different strings', () => {
    expect(hashString('neonfall')).toBe(hashString('neonfall'));
    expect(hashString('neonfall')).not.toBe(hashString('neonfalL'));
    expect(hashString('')).not.toBe(hashString('a'));
    expect(Number.isInteger(hashString('anything'))).toBe(true);
  });

  it('hash2 is deterministic and differs for different inputs', () => {
    expect(hash2(1, 2)).toBe(hash2(1, 2));
    expect(hash2(1, 2)).not.toBe(hash2(2, 1));
    expect(hash2(0, 0)).not.toBe(hash2(0, 1));
    expect(Number.isInteger(hash2(123, 456))).toBe(true);
  });
});

describe('format', () => {
  it('formatScore adds commas, rounds and clamps negatives to 0', () => {
    expect(formatScore(0)).toBe('0');
    expect(formatScore(1234.4)).toBe('1,234');
    expect(formatScore(1234.5)).toBe('1,235');
    expect(formatScore(1234567)).toBe('1,234,567');
    expect(formatScore(-50)).toBe('0');
    expect(formatScore(-0.4)).toBe('0');
  });

  it('formatDistance floors and appends " m"', () => {
    expect(formatDistance(0)).toBe('0 m');
    expect(formatDistance(1234.9)).toBe('1,234 m');
    expect(formatDistance(-3)).toBe('0 m');
  });

  it('formatSpeedKmh converts m/s to rounded km/h', () => {
    expect(formatSpeedKmh(0)).toBe('0');
    expect(formatSpeedKmh(10)).toBe('36');
    expect(formatSpeedKmh(12.5)).toBe('45');
    expect(formatSpeedKmh(-5)).toBe('0');
  });

  it('formatTime formats m:ss.t across boundaries', () => {
    expect(formatTime(0)).toBe('0:00.0');
    expect(formatTime(59.9)).toBe('0:59.9');
    expect(formatTime(60)).toBe('1:00.0');
    expect(formatTime(125.3)).toBe('2:05.3');
  });

  it('formatMultiplier uses ×N with a minimum of 1', () => {
    expect(formatMultiplier(0)).toBe('×1');
    expect(formatMultiplier(-4)).toBe('×1');
    expect(formatMultiplier(1)).toBe('×1');
    expect(formatMultiplier(3.6)).toBe('×4');
  });

  it('formatPercent clamps to [0, 1] and rounds', () => {
    expect(formatPercent(0)).toBe('0%');
    expect(formatPercent(0.555)).toBe('56%');
    expect(formatPercent(1)).toBe('100%');
    expect(formatPercent(1.5)).toBe('100%');
    expect(formatPercent(-0.2)).toBe('0%');
  });
});

describe('skins', () => {
  it('defines 4 skins with unique ids', () => {
    expect(SKINS).toHaveLength(4);
    const ids = SKINS.map((s) => s.id);
    expect(new Set(ids).size).toBe(4);
    expect(ids).toContain('azure');
  });

  it('getSkin returns the matching skin and falls back to azure', () => {
    for (const skin of SKINS) {
      expect(getSkin(skin.id)).toBe(skin);
    }
    expect(getSkin('does-not-exist')).toBe(SKINS[0]);
    expect(getSkin('does-not-exist').id).toBe('azure');
  });

  it('isSkinUnlocked respects unlock thresholds', () => {
    const azure = getSkin('azure');
    const crimson = getSkin('crimson');
    const venom = getSkin('venom');
    const solar = getSkin('solar');

    expect(azure.unlockScore).toBe(0);
    expect(crimson.unlockScore).toBe(12000);
    expect(venom.unlockScore).toBe(35000);
    expect(solar.unlockScore).toBe(80000);

    expect(isSkinUnlocked(azure, 0)).toBe(true);
    expect(isSkinUnlocked(crimson, 11999)).toBe(false);
    expect(isSkinUnlocked(crimson, 12000)).toBe(true);
    expect(isSkinUnlocked(venom, 34999)).toBe(false);
    expect(isSkinUnlocked(venom, 35000)).toBe(true);
    expect(isSkinUnlocked(solar, 79999)).toBe(false);
    expect(isSkinUnlocked(solar, 80000)).toBe(true);
  });

  it('all skin colors are hex strings and swatches have 2 entries', () => {
    for (const skin of SKINS) {
      for (const key of ['body', 'secondary', 'accent', 'thruster', 'trail', 'underglow', 'chrome'] as const) {
        expect(skin[key]).toMatch(HEX);
      }
      expect(skin.swatch).toHaveLength(2);
      for (const c of skin.swatch) expect(c).toMatch(HEX);
    }
  });
});

describe('themes', () => {
  const COLOR_KEYS = [
    'skyTop', 'skyMid', 'skyBottom',
    'sunCore', 'sunEdge',
    'primary', 'secondary', 'accent',
    'fog', 'trackBase', 'trackEdge',
    'building', 'window',
    'hemiSky', 'hemiGround', 'particle',
  ] as const;

  it('defines 4 base themes with required fields and valid colors', () => {
    expect(THEMES).toHaveLength(4);
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(4);
    for (const theme of THEMES) {
      expect(typeof theme.id).toBe('string');
      expect(theme.id.length).toBeGreaterThan(0);
      expect(typeof theme.name).toBe('string');
      expect(theme.name.length).toBeGreaterThan(0);
      expect(typeof theme.tagline).toBe('string');
      for (const key of COLOR_KEYS) {
        expect(theme[key], `${theme.id}.${key}`).toMatch(HEX);
      }
      expect(typeof theme.fogDensity).toBe('number');
      expect(theme.fogDensity).toBeGreaterThan(0);
      expect(['rain', 'motes', 'embers', 'rift']).toContain(theme.weather);
      expect(['banded', 'eclipse', 'furnace', 'rift']).toContain(theme.sunStyle);
    }
  });

  it('getSectorTheme returns base themes for sectors 0..3', () => {
    for (let i = 0; i < 4; i++) {
      const sectorTheme = getSectorTheme(i);
      expect(sectorTheme).toEqual(THEMES[i]);
      expect(sectorTheme.name).toBe(THEMES[i].name);
      expect(sectorTheme.name).not.toContain('MK');
    }
  });

  it('getSectorTheme(4) loops palette and includes MK II', () => {
    const t4 = getSectorTheme(4);
    expect(t4.id).toBe(THEMES[0].id);
    expect(t4.name).toContain('MK II');
    expect(t4.name).toContain(THEMES[0].name);
  });

  it('themeIndexForSector loops over 4 themes (including negatives)', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map(themeIndexForSector)).toEqual([
      0, 1, 2, 3, 0, 1, 2, 3, 0,
    ]);
    expect(themeIndexForSector(-1)).toBe(3);
    expect(themeIndexForSector(11)).toBe(3);
  });

  it('sectorLength grows by 260 per loop', () => {
    expect(sectorLength(0)).toBe(1050);
    expect(sectorLength(3)).toBe(1050);
    expect(sectorLength(4)).toBe(1310);
    expect(sectorLength(8)).toBe(1570);
  });

  it('sectorBaseSpeed is strictly increasing', () => {
    let prev = sectorBaseSpeed(0);
    for (let i = 1; i <= 8; i++) {
      const cur = sectorBaseSpeed(i);
      expect(cur).toBeGreaterThan(prev);
      prev = cur;
    }
  });

  it('sectorStartDistance(0)=0 and accumulates sector lengths', () => {
    expect(sectorStartDistance(0)).toBe(0);
    expect(sectorStartDistance(1)).toBe(1050);
    expect(sectorStartDistance(2)).toBe(2100);
    expect(sectorStartDistance(3)).toBe(3150);
    expect(sectorStartDistance(4)).toBe(4200);
    expect(sectorStartDistance(5)).toBe(4200 + 1310);
    let acc = 0;
    for (let i = 0; i < 8; i++) {
      expect(sectorStartDistance(i)).toBe(acc);
      acc += sectorLength(i);
    }
  });

  it('sectorAtDistance resolves boundaries correctly', () => {
    const at0 = sectorAtDistance(0);
    expect(at0.index).toBe(0);
    expect(at0.local).toBe(0);
    expect(at0.progress).toBe(0);
    expect(at0.length).toBe(1050);

    const near = sectorAtDistance(1049.9);
    expect(near.index).toBe(0);
    expect(near.local).toBeCloseTo(1049.9, 6);
    expect(near.progress).toBeLessThan(1);
    expect(near.progress).toBeGreaterThan(0.999);

    const at1050 = sectorAtDistance(1050);
    expect(at1050.index).toBe(1);
    expect(at1050.local).toBe(0);
    expect(at1050.progress).toBe(0);
    expect(at1050.length).toBe(1050);

    const at2100 = sectorAtDistance(2100);
    expect(at2100.index).toBe(2);
    expect(at2100.local).toBe(0);
    expect(at2100.themeIndex).toBe(2);
  });

  it('sectorAtDistance loops correctly beyond 4 sectors', () => {
    const at4200 = sectorAtDistance(4200);
    expect(at4200.index).toBe(4);
    expect(at4200.length).toBe(1310);
    expect(at4200.loop).toBe(1);
    expect(at4200.themeIndex).toBe(0);
    expect(at4200.local).toBe(0);

    // sectorStartDistance(5) = 1050*4 + 1310 = 5510
    const at5510 = sectorAtDistance(5510);
    expect(at5510.index).toBe(5);
    expect(at5510.length).toBe(1310);
    expect(at5510.loop).toBe(1);
    expect(at5510.themeIndex).toBe(1);
    expect(at5510.local).toBe(0);
    expect(at5510.progress).toBe(0);
  });

  it('sectorAtDistance progress stays in [0, 1) and clamps negatives', () => {
    expect(sectorAtDistance(-100).index).toBe(0);
    expect(sectorAtDistance(-100).local).toBe(0);

    for (let d = 0; d <= 12000; d += 37.25) {
      const loc = sectorAtDistance(d);
      expect(loc.index).toBeGreaterThanOrEqual(0);
      expect(loc.local).toBeGreaterThanOrEqual(0);
      expect(loc.local).toBeLessThan(loc.length);
      expect(loc.progress).toBeGreaterThanOrEqual(0);
      expect(loc.progress).toBeLessThan(1);
      expect(loc.themeIndex).toBe(themeIndexForSector(loc.index));
      expect(loc.loop).toBe(Math.floor(loc.index / 4));
    }
  });
});

describe('quality', () => {
  const TIERS: QualityTier[] = ['low', 'medium', 'high'];

  it('defines presets for every tier with exact contract values', () => {
    for (const tier of TIERS) {
      const p = QUALITY_PRESETS[tier];
      expect(p).toBeDefined();
      expect(p.tier).toBe(tier);
      expect(getQualityPreset(tier)).toEqual(p);
    }

    expect(QUALITY_PRESETS.low.pixelRatioCap).toBe(1);
    expect(QUALITY_PRESETS.medium.pixelRatioCap).toBe(1.5);
    expect(QUALITY_PRESETS.high.pixelRatioCap).toBe(2);

    expect(QUALITY_PRESETS.low.bloom).toBe(false);
    expect(QUALITY_PRESETS.medium.bloom).toBe(true);
    expect(QUALITY_PRESETS.high.bloom).toBe(true);

    expect(QUALITY_PRESETS.low.particleMax).toBe(200);
    expect(QUALITY_PRESETS.medium.particleMax).toBe(450);
    expect(QUALITY_PRESETS.high.particleMax).toBe(900);

    expect(QUALITY_PRESETS.low.speedLineCount).toBe(36);
    expect(QUALITY_PRESETS.medium.speedLineCount).toBe(80);
    expect(QUALITY_PRESETS.high.speedLineCount).toBe(140);

    expect(QUALITY_PRESETS.low.cityDensity).toBe(0.45);
    expect(QUALITY_PRESETS.medium.cityDensity).toBe(0.72);
    expect(QUALITY_PRESETS.high.cityDensity).toBe(1);

    expect(QUALITY_PRESETS.low.trailLength).toBe(14);
    expect(QUALITY_PRESETS.medium.trailLength).toBe(22);
    expect(QUALITY_PRESETS.high.trailLength).toBe(32);

    expect(QUALITY_PRESETS.low.shadowMapSize).toBe(0);
    expect(QUALITY_PRESETS.medium.shadowMapSize).toBe(1024);
    expect(QUALITY_PRESETS.high.shadowMapSize).toBe(2048);

    expect(QUALITY_PRESETS.low.antialias).toBe(false);
    expect(QUALITY_PRESETS.medium.antialias).toBe(true);
    expect(QUALITY_PRESETS.high.antialias).toBe(true);
  });

  it('caps and budgets are ordered low < medium < high', () => {
    const { low, medium, high } = QUALITY_PRESETS;
    expect(low.pixelRatioCap).toBeLessThan(medium.pixelRatioCap);
    expect(medium.pixelRatioCap).toBeLessThan(high.pixelRatioCap);
    expect(low.particleMax).toBeLessThan(medium.particleMax);
    expect(medium.particleMax).toBeLessThan(high.particleMax);
    expect(low.speedLineCount).toBeLessThan(medium.speedLineCount);
    expect(medium.speedLineCount).toBeLessThan(high.speedLineCount);
    expect(low.cityDensity).toBeLessThan(medium.cityDensity);
    expect(medium.cityDensity).toBeLessThan(high.cityDensity);
    expect(low.trailLength).toBeLessThan(medium.trailLength);
    expect(medium.trailLength).toBeLessThan(high.trailLength);
    expect(low.shadowMapSize).toBeLessThan(medium.shadowMapSize);
    expect(medium.shadowMapSize).toBeLessThan(high.shadowMapSize);
  });

  it('getQualityPreset("high").particleMax is 900', () => {
    expect(getQualityPreset('high').particleMax).toBe(900);
  });

  it('asQualityTier passes valid tiers through and falls back to high', () => {
    expect(asQualityTier('low')).toBe('low');
    expect(asQualityTier('medium')).toBe('medium');
    expect(asQualityTier('high')).toBe('high');
    expect(asQualityTier('garbage')).toBe('high');
    expect(asQualityTier('')).toBe('high');
    expect(asQualityTier(null)).toBe('high');
    expect(asQualityTier(undefined)).toBe('high');
    expect(asQualityTier(42)).toBe('high');
    expect(TIERS).toContain(asQualityTier('anything'));
  });

  it('recommendQualityTier returns a valid tier', () => {
    const tier = recommendQualityTier();
    expect(['low', 'medium', 'high']).toContain(tier);
  });
});
