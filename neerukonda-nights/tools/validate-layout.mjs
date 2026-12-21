// Validate src/data/campus.layout.json. Run: npm run validate-map
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const file = join(here, '..', 'src', 'data', 'campus.layout.json');
const layout = JSON.parse(readFileSync(file, 'utf8'));
const errors = [];
const ids = new Set();
const need = (cond, msg) => { if (!cond) errors.push(msg); };

const [minX, minZ, maxX, maxZ] = layout.bounds ?? [];
need(Array.isArray(layout.bounds) && minX < maxX && minZ < maxZ, 'bounds must be [minX, minZ, maxX, maxZ]');
const inBounds = (p) => p[0] >= minX && p[0] <= maxX && p[1] >= minZ && p[1] <= maxZ;

function unique(id, where) {
  need(typeof id === 'string' && id.length > 0, `${where}: missing id`);
  need(!ids.has(id), `duplicate id "${id}"`);
  ids.add(id);
}

for (const z of layout.zones ?? []) {
  unique(z.id, 'zone');
  need(Array.isArray(z.polygon) && z.polygon.length >= 3, `zone ${z.id}: polygon needs 3+ points`);
  for (const p of z.polygon ?? []) need(inBounds(p), `zone ${z.id}: point ${p} outside bounds`);
}

for (const r of layout.roads ?? []) {
  unique(r.id, 'road');
  need(Array.isArray(r.points) && r.points.length >= 2, `road ${r.id}: needs 2+ points`);
  for (const p of r.points ?? []) need(inBounds(p), `road ${r.id}: point ${p} outside bounds`);
}

for (const p of layout.paths ?? []) {
  unique(p.id, 'path');
  need(Array.isArray(p.points) && p.points.length >= 2, `path ${p.id}: needs 2+ points`);
}

const buildingIds = new Set();
for (const b of layout.buildings ?? []) {
  need(typeof b.id === 'string' && b.id.length > 0, 'building: missing id');
  need(!buildingIds.has(b.id), `duplicate building id "${b.id}"`);
  buildingIds.add(b.id);
  need(Array.isArray(b.footprint) && b.footprint.length === 4, `building ${b.id}: footprint needs 4 points`);
  const xs = (b.footprint ?? []).map((p) => p[0]);
  const zs = (b.footprint ?? []).map((p) => p[1]);
  const w = Math.max(...xs) - Math.min(...xs);
  const d = Math.max(...zs) - Math.min(...zs);
  need(w > 2 && d > 2, `building ${b.id}: footprint too small (${w} x ${d})`);
  need(b.height > 0 && b.floors >= 1, `building ${b.id}: bad height/floors`);
  for (const p of b.footprint ?? []) need(inBounds(p), `building ${b.id}: point ${p} outside bounds`);
  for (const other of layout.buildings) {
    if (other.id <= b.id) continue;
    const ox = other.footprint.map((p) => p[0]);
    const oz = other.footprint.map((p) => p[1]);
    const overlapX = Math.min(Math.max(...xs), Math.max(...ox)) - Math.max(Math.min(...xs), Math.min(...ox));
    const overlapZ = Math.min(Math.max(...zs), Math.max(...oz)) - Math.max(Math.min(...zs), Math.min(...oz));
    if (overlapX > 0.01 && overlapZ > 0.01) errors.push(`buildings ${b.id} and ${other.id} overlap`);
  }
  // Building should not sit on a road centre line.
  for (const r of layout.roads ?? []) {
    for (let i = 0; i < r.points.length - 1; i++) {
      const [ax, az] = r.points[i];
      const [bx, bz] = r.points[i + 1];
      const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 4);
      let hit = false;
      for (let s = 0; s <= steps; s++) {
        const t = s / Math.max(1, steps);
        const x = ax + (bx - ax) * t;
        const z = az + (bz - az) * t;
        if (x > Math.min(...xs) - r.width / 2 && x < Math.max(...xs) + r.width / 2 && z > Math.min(...zs) - r.width / 2 && z < Math.max(...zs) + r.width / 2) { hit = true; break; }
      }
      if (hit) { errors.push(`building ${b.id} overlaps road ${r.id}`); break; }
    }
  }
}

for (const s of layout.structures ?? []) unique(s.id, 'structure');

const poiIds = new Set();
for (const p of layout.pois ?? []) {
  need(typeof p.id === 'string' && p.id.length > 0, 'poi: missing id');
  need(!poiIds.has(p.id), `duplicate poi id "${p.id}"`);
  poiIds.add(p.id);
  need(inBounds(p.at), `poi ${p.id}: at ${p.at} outside bounds`);
  need(p.radius > 0, `poi ${p.id}: radius must be > 0`);
}

const pathIds = new Set((layout.paths ?? []).map((p) => p.id));
for (const r of layout.pedRoutes ?? []) need(pathIds.has(r.path), `pedRoutes: unknown path ${r.path}`);

for (const v of layout.spawns?.vehicles ?? []) {
  need(inBounds(v.at), `spawn vehicle ${v.type} at ${v.at} outside bounds`);
}
need(layout.spawns?.player_start?.length === 3, 'spawns.player_start must be [x, z, yaw]');

const counts = {
  zones: (layout.zones ?? []).length,
  roads: (layout.roads ?? []).length,
  paths: (layout.paths ?? []).length,
  buildings: (layout.buildings ?? []).length,
  structures: (layout.structures ?? []).length,
  pois: (layout.pois ?? []).length,
  vehicles: (layout.spawns?.vehicles ?? []).length,
  guards: (layout.guardRoutes ?? []).reduce((n, r) => n + r.count, 0),
  traffic: (layout.trafficLoops ?? []).reduce((n, r) => n + r.count, 0),
};

if (errors.length) {
  console.error(`Layout INVALID (${errors.length} errors):`);
  for (const e of errors) console.error(' - ' + e);
  process.exit(1);
}
console.log(`Layout OK: ${layout.name}`);
console.log(Object.entries(counts).map(([k, v]) => `${k}=${v}`).join('  '));
