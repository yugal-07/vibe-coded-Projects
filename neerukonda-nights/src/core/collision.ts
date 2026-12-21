// Lightweight 2D collision for the campus: boxes (buildings), circles (columns),
// ellipses (lake) and a bounds rectangle. No physics engine.

export interface Box {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
}

export interface Circle {
  id: string;
  x: number;
  z: number;
  r: number;
}

export interface Ellipse {
  id: string;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
}

export interface WorldColliders {
  boxes: Box[];
  circles: Circle[];
  ellipses: Ellipse[];
  bounds: [number, number, number, number];
  grid: Map<number, Box[]>;
  cell: number;
}

const CELL = 32;
const GRID_OFFSET = 128;

function cellKey(ix: number, iz: number): number {
  return (ix + GRID_OFFSET) * 1024 + (iz + GRID_OFFSET);
}

export function buildColliders(
  boxes: Box[],
  circles: Circle[],
  ellipses: Ellipse[],
  bounds: [number, number, number, number],
): WorldColliders {
  const grid = new Map<number, Box[]>();
  for (const b of boxes) {
    const ix0 = Math.floor(b.minX / CELL);
    const ix1 = Math.floor(b.maxX / CELL);
    const iz0 = Math.floor(b.minZ / CELL);
    const iz1 = Math.floor(b.maxZ / CELL);
    for (let ix = ix0; ix <= ix1; ix++) {
      for (let iz = iz0; iz <= iz1; iz++) {
        const k = cellKey(ix, iz);
        const list = grid.get(k);
        if (list) list.push(b);
        else grid.set(k, [b]);
      }
    }
  }
  return { boxes, circles, ellipses, bounds, grid, cell: CELL };
}

/** Boxes near a circle of radius r around (x, z). May contain the same box only once. */
export function boxesNear(c: WorldColliders, x: number, z: number, r: number): Box[] {
  const ix0 = Math.floor((x - r) / CELL);
  const ix1 = Math.floor((x + r) / CELL);
  const iz0 = Math.floor((z - r) / CELL);
  const iz1 = Math.floor((z + r) / CELL);
  const out: Box[] = [];
  const seen = new Set<Box>();
  for (let ix = ix0; ix <= ix1; ix++) {
    for (let iz = iz0; iz <= iz1; iz++) {
      const list = c.grid.get(cellKey(ix, iz));
      if (!list) continue;
      for (const b of list) {
        if (!seen.has(b)) {
          seen.add(b);
          out.push(b);
        }
      }
    }
  }
  return out;
}

/** True if the point is inside any building/column/lake/hill/bounds margin. */
export function insideSolid(c: WorldColliders, x: number, z: number, margin = 0): boolean {
  const [minX, minZ, maxX, maxZ] = c.bounds;
  if (x < minX + margin || x > maxX - margin || z < minZ + margin || z > maxZ - margin) return true;
  for (const b of boxesNear(c, x, z, margin + 0.5)) {
    if (x > b.minX - margin && x < b.maxX + margin && z > b.minZ - margin && z < b.maxZ + margin) return true;
  }
  for (const k of c.circles) {
    const dx = x - k.x;
    const dz = z - k.z;
    const rr = k.r + margin;
    if (dx * dx + dz * dz < rr * rr) return true;
  }
  for (const e of c.ellipses) {
    const u = (x - e.cx) / (e.rx + margin);
    const v = (z - e.cz) / (e.rz + margin);
    if (u * u + v * v < 1) return true;
  }
  return false;
}

/** Push a circle (position p, radius r) out of every solid it overlaps. Returns true on contact. */
export function resolveCircle(p: { x: number; z: number }, r: number, c: WorldColliders): boolean {
  let hit = false;
  const [minX, minZ, maxX, maxZ] = c.bounds;
  if (p.x < minX + r) {
    p.x = minX + r;
    hit = true;
  } else if (p.x > maxX - r) {
    p.x = maxX - r;
    hit = true;
  }
  if (p.z < minZ + r) {
    p.z = minZ + r;
    hit = true;
  } else if (p.z > maxZ - r) {
    p.z = maxZ - r;
    hit = true;
  }

  for (const b of boxesNear(c, p.x, p.z, r + 0.5)) {
    const nx = Math.max(b.minX, Math.min(p.x, b.maxX));
    const nz = Math.max(b.minZ, Math.min(p.z, b.maxZ));
    let dx = p.x - nx;
    let dz = p.z - nz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    hit = true;
    if (d2 > 1e-9) {
      const d = Math.sqrt(d2);
      const push = r - d;
      p.x += (dx / d) * push;
      p.z += (dz / d) * push;
    } else {
      // Centre is inside the box: leave by the nearest face.
      const left = p.x - b.minX;
      const right = b.maxX - p.x;
      const top = p.z - b.minZ;
      const bottom = b.maxZ - p.z;
      const m = Math.min(left, right, top, bottom);
      if (m === left) p.x = b.minX - r;
      else if (m === right) p.x = b.maxX + r;
      else if (m === top) p.z = b.minZ - r;
      else p.z = b.maxZ + r;
    }
  }

  for (const k of c.circles) {
    const dx = p.x - k.x;
    const dz = p.z - k.z;
    const rr = r + k.r;
    const d2 = dx * dx + dz * dz;
    if (d2 >= rr * rr) continue;
    hit = true;
    if (d2 > 1e-9) {
      const d = Math.sqrt(d2);
      p.x = k.x + (dx / d) * rr;
      p.z = k.z + (dz / d) * rr;
    } else {
      p.x = k.x + rr;
    }
  }

  for (const e of c.ellipses) {
    const rx = e.rx + r;
    const rz = e.rz + r;
    const u = (p.x - e.cx) / rx;
    const v = (p.z - e.cz) / rz;
    const f = u * u + v * v;
    if (f >= 1) continue;
    hit = true;
    if (f < 1e-9) {
      // Exactly at the centre: leave through the east edge.
      p.x = e.cx + rx;
      continue;
    }
    const k = (1 + 1e-6) / Math.sqrt(f);
    p.x = e.cx + (p.x - e.cx) * k;
    p.z = e.cz + (p.z - e.cz) * k;
  }
  return hit;
}

/** True when nothing solid blocks the straight line a -> b. Used for AI sight and melee checks. */
export function lineClear(c: WorldColliders, ax: number, az: number, bx: number, bz: number): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.ceil(len / 2));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = ax + dx * t;
    const z = az + dz * t;
    if (insideSolid(c, x, z, 0.1)) return false;
  }
  return true;
}

export function pointInPolygon(x: number, z: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const zi = poly[i][1];
    const xj = poly[j][0];
    const zj = poly[j][1];
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
