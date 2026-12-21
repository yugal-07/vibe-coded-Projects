// Versioned save data. Pure serialize/parse; storage access lives in the game layer.

import { ITEM_ORDER, PLAYER, WORLD, type ItemId } from './config';

export const SAVE_VERSION = 1;

export interface SaveStats {
  missionsDone: number;
  collectibles: number;
  detentions: number;
  playTimeSec: number;
}

export interface SaveData {
  version: number;
  money: number;
  completedMissions: string[];
  attendance: number;
  armor: number;
  inventory: Record<string, number>;
  selectedItem: ItemId;
  clock: number;
  x: number;
  z: number;
  yaw: number;
  collected: string[];
  outfit: string;
  radio: number;
  stats: SaveStats;
}

export function defaultInventory(): Record<ItemId, number> {
  return { chappal: Infinity, water_balloon: 4, chalk: 3, laser: 0, ketchup: 0, duster: 0 };
}

export function defaultSave(start: [number, number, number]): SaveData {
  return {
    version: SAVE_VERSION,
    money: 250,
    completedMissions: [],
    attendance: PLAYER.startAttendance,
    armor: 0,
    inventory: { ...defaultInventory() },
    selectedItem: 'chappal',
    clock: WORLD.startClock,
    x: start[0],
    z: start[1],
    yaw: start[2],
    collected: [],
    outfit: 'hosteller',
    radio: 0,
    stats: { missionsDone: 0, collectibles: 0, detentions: 0, playTimeSec: 0 },
  };
}

export function serializeSave(s: SaveData): string {
  // JSON has no Infinity: store infinite items as -1.
  const inv: Record<string, number> = {};
  for (const [k, v] of Object.entries(s.inventory)) inv[k] = Number.isFinite(v) ? v : -1;
  return JSON.stringify({ ...s, version: SAVE_VERSION, inventory: inv });
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Parse and validate a save string. Returns null for anything malformed. */
export function parseSave(json: string | null | undefined): SaveData | null {
  if (!json) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.version !== SAVE_VERSION) return null;
  for (const key of ['money', 'attendance', 'armor', 'clock', 'x', 'z', 'yaw'] as const) {
    if (!isNum(r[key])) return null;
  }
  if (!Array.isArray(r.completedMissions) || !r.completedMissions.every((m) => typeof m === 'string')) return null;
  if (!Array.isArray(r.collected) || !r.collected.every((c) => typeof c === 'string')) return null;
  if (!r.inventory || typeof r.inventory !== 'object') return null;

  const start = defaultSave([0, 0, 0]);
  const inventory: Record<string, number> = { ...defaultInventory() };
  for (const id of ITEM_ORDER) {
    const value = (r.inventory as Record<string, unknown>)[id];
    if (isNum(value)) inventory[id] = value < 0 ? Infinity : Math.max(0, Math.floor(value));
  }
  const selected = ITEM_ORDER.includes(r.selectedItem as ItemId) ? (r.selectedItem as ItemId) : 'chappal';
  const statsRaw = (r.stats && typeof r.stats === 'object' ? r.stats : {}) as Record<string, unknown>;
  return {
    ...start,
    money: Math.max(0, Math.floor(r.money as number)),
    completedMissions: r.completedMissions as string[],
    attendance: Math.min(100, Math.max(1, r.attendance as number)),
    armor: Math.min(100, Math.max(0, r.armor as number)),
    inventory,
    selectedItem: selected,
    clock: ((r.clock as number) % 1440 + 1440) % 1440,
    x: r.x as number,
    z: r.z as number,
    yaw: r.yaw as number,
    collected: r.collected as string[],
    outfit: typeof r.outfit === 'string' ? r.outfit : start.outfit,
    radio: isNum(r.radio) ? Math.max(0, Math.floor(r.radio)) : 0,
    stats: {
      missionsDone: isNum(statsRaw.missionsDone) ? Math.max(0, Math.floor(statsRaw.missionsDone)) : (r.completedMissions as string[]).length,
      collectibles: isNum(statsRaw.collectibles) ? Math.max(0, Math.floor(statsRaw.collectibles)) : 0,
      detentions: isNum(statsRaw.detentions) ? Math.max(0, Math.floor(statsRaw.detentions)) : 0,
      playTimeSec: isNum(statsRaw.playTimeSec) ? Math.max(0, statsRaw.playTimeSec) : 0,
    },
  };
}
