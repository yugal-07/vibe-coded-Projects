// Typed access to the campus layout (the single source of truth for the map).

import raw from '../data/campus.layout.json';
import { buildColliders, pointInPolygon, type Box, type Circle, type Ellipse, type WorldColliders } from './collision';
import { WORLD } from './config';

export interface ZoneDef {
  id: string;
  name: string;
  type: string;
  curfewRestricted: boolean;
  polygon: [number, number][];
}

export interface RoadDef {
  id: string;
  width: number;
  lanes: number;
  points: [number, number][];
  speedLimit: number;
  kind: string;
}

export interface PathDef {
  id: string;
  width: number;
  points: [number, number][];
  closed?: boolean;
}

export interface BuildingDef {
  id: string;
  name: string;
  footprint: [number, number][];
  floors: number;
  height: number;
  style: string;
  entrance: [number, number];
}

export interface StructureDef {
  id: string;
  type: 'elliptical_canopy' | 'amphitheater' | 'gate' | 'lake' | 'hill' | string;
  at: [number, number];
  rx?: number;
  rz?: number;
  radius?: number;
  height?: number;
  columns?: number;
  width?: number;
}

export interface PoiDef {
  id: string;
  name: string;
  kind: string;
  zone: string;
  at: [number, number];
  radius: number;
  actions?: string[];
  npc?: string;
}

export interface PedRouteDef {
  path: string;
  count: number;
  loop?: boolean;
}

export interface GuardRouteDef {
  id: string;
  points: [number, number][];
  closed: boolean;
  count: number;
}

export interface TrafficLoopDef {
  id: string;
  points: [number, number][];
  count: number;
  types: string[];
}

export interface Layout {
  version: number;
  name: string;
  bounds: [number, number, number, number];
  zones: ZoneDef[];
  roads: RoadDef[];
  paths: PathDef[];
  buildings: BuildingDef[];
  structures: StructureDef[];
  pois: PoiDef[];
  pedRoutes: PedRouteDef[];
  guardRoutes: GuardRouteDef[];
  trafficLoops: TrafficLoopDef[];
  spawns: {
    player_start: [number, number, number];
    vehicles: { type: string; at: [number, number]; yaw: number }[];
  };
}

export const campusLayout = raw as unknown as Layout;

export interface FootprintRect {
  cx: number;
  cz: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  w: number;
  d: number;
}

export function footprintRect(footprint: [number, number][]): FootprintRect {
  const xs = footprint.map((p) => p[0]);
  const zs = footprint.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const z0 = Math.min(...zs);
  const z1 = Math.max(...zs);
  return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, x0, z0, x1, z1, w: x1 - x0, d: z1 - z0 };
}

export function zoneAt(layout: Layout, x: number, z: number): ZoneDef | undefined {
  for (const zone of layout.zones) {
    if (pointInPolygon(x, z, zone.polygon)) return zone;
  }
  return undefined;
}

export function poiById(layout: Layout, id: string): PoiDef | undefined {
  return layout.pois.find((p) => p.id === id);
}

export function isCurfewClock(clock: number): boolean {
  const m = ((clock % 1440) + 1440) % 1440;
  return m >= WORLD.curfewStart || m < WORLD.curfewEnd;
}

/** Column positions for the elliptical Central Plaza roof. */
export function canopyColumns(s: StructureDef): { x: number; z: number; h: number }[] {
  if (s.type !== 'elliptical_canopy') return [];
  const rx = (s.rx ?? 78) * 0.84;
  const rz = (s.rz ?? 48) * 0.84;
  const n = s.columns ?? 8;
  const out: { x: number; z: number; h: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.PI / n;
    out.push({ x: s.at[0] + Math.cos(a) * rx, z: s.at[1] + Math.sin(a) * rz, h: s.height ?? 30 });
  }
  return out;
}

export function buildCampusColliders(layout: Layout): WorldColliders {
  const boxes: Box[] = layout.buildings.map((b) => {
    const r = footprintRect(b.footprint);
    return { id: b.id, minX: r.x0, maxX: r.x1, minZ: r.z0, maxZ: r.z1, height: b.height };
  });
  const circles: Circle[] = [];
  const ellipses: Ellipse[] = [];
  for (const s of layout.structures) {
    if (s.type === 'elliptical_canopy') {
      for (const c of canopyColumns(s)) {
        circles.push({ id: `${s.id}_col`, x: c.x, z: c.z, r: 0.8 });
      }
    } else if (s.type === 'lake') {
      ellipses.push({ id: s.id, cx: s.at[0], cz: s.at[1], rx: s.rx ?? 40, rz: s.rz ?? 28 });
    } else if (s.type === 'hill') {
      circles.push({ id: s.id, x: s.at[0], z: s.at[1], r: (s.radius ?? 110) * 0.9 });
    }
  }
  return buildColliders(boxes, circles, ellipses, layout.bounds);
}

/** Direction of a polyline segment, from point a to point b. */
export function segmentDir(a: [number, number], b: [number, number]): { x: number; z: number; len: number } {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len = Math.hypot(dx, dz);
  return { x: dx / Math.max(len, 1e-6), z: dz / Math.max(len, 1e-6), len };
}

export function polylineLength(points: [number, number][]): number {
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    total += Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
  }
  return total;
}
