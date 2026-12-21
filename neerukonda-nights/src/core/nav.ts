// Navigation grid + A* used by guards, mission chasers and some AI driving helpers.

import { insideSolid, type WorldColliders } from './collision';
import type { Vec2 } from './math';

export class NavGrid {
  readonly minX: number;
  readonly minZ: number;
  readonly cols: number;
  readonly rows: number;
  readonly cell: number;
  readonly blocked: Uint8Array;

  constructor(colliders: WorldColliders, cell = 4) {
    const [minX, minZ, maxX, maxZ] = colliders.bounds;
    this.minX = minX;
    this.minZ = minZ;
    this.cell = cell;
    this.cols = Math.ceil((maxX - minX) / cell);
    this.rows = Math.ceil((maxZ - minZ) / cell);
    this.blocked = new Uint8Array(this.cols * this.rows);
    // A 0.9 m margin keeps chasers clear of walls.
    for (let iz = 0; iz < this.rows; iz++) {
      for (let ix = 0; ix < this.cols; ix++) {
        const x = minX + (ix + 0.5) * cell;
        const z = minZ + (iz + 0.5) * cell;
        this.blocked[iz * this.cols + ix] = insideSolid(colliders, x, z, 0.9) ? 1 : 0;
      }
    }
  }

  cellOf(x: number, z: number): { ix: number; iz: number } {
    return {
      ix: Math.max(0, Math.min(this.cols - 1, Math.floor((x - this.minX) / this.cell))),
      iz: Math.max(0, Math.min(this.rows - 1, Math.floor((z - this.minZ) / this.cell))),
    };
  }

  isBlocked(ix: number, iz: number): boolean {
    if (ix < 0 || iz < 0 || ix >= this.cols || iz >= this.rows) return true;
    return this.blocked[iz * this.cols + ix] === 1;
  }

  center(ix: number, iz: number): Vec2 {
    return { x: this.minX + (ix + 0.5) * this.cell, z: this.minZ + (iz + 0.5) * this.cell };
  }

  /** Nearest free cell to (ix, iz) by a small spiral search. Returns null if none within radius. */
  nearestFree(ix: number, iz: number, radius = 8): { ix: number; iz: number } | null {
    if (!this.isBlocked(ix, iz)) return { ix, iz };
    for (let r = 1; r <= radius; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          if (!this.isBlocked(ix + dx, iz + dz)) return { ix: ix + dx, iz: iz + dz };
        }
      }
    }
    return null;
  }

  lineFree(ax: number, az: number, bx: number, bz: number): boolean {
    const len = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(len / (this.cell * 0.5)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const c = this.cellOf(ax + (bx - ax) * t, az + (bz - az) * t);
      if (this.isBlocked(c.ix, c.iz)) return false;
    }
    return true;
  }

  /**
   * A* path from (sx, sz) to (tx, tz). Returns waypoints (not including the start).
   * If the target is blocked, the path ends at the closest reachable cell.
   */
  findPath(sx: number, sz: number, tx: number, tz: number, maxExpansions = 12000): Vec2[] {
    const s = this.cellOf(sx, sz);
    const t = this.cellOf(tx, tz);
    const start = this.nearestFree(s.ix, s.iz);
    const goal = this.nearestFree(t.ix, t.iz);
    if (!start || !goal) return [];
    if (start.ix === goal.ix && start.iz === goal.iz) return [{ x: tx, z: tz }];

    const { cols, rows, cell, minX, minZ } = this;
    const n = cols * rows;
    const g = new Float32Array(n).fill(Infinity);
    const f = new Float32Array(n).fill(Infinity);
    const came = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const heap: number[] = [];
    const heapF: number[] = [];

    const push = (node: number, score: number): void => {
      heap.push(node);
      heapF.push(score);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapF[p] <= heapF[i]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        [heapF[p], heapF[i]] = [heapF[i], heapF[p]];
        i = p;
      }
    };
    const pop = (): number => {
      const top = heap[0];
      const lastN = heap.pop()!;
      const lastF = heapF.pop()!;
      if (heap.length > 0) {
        heap[0] = lastN;
        heapF[0] = lastF;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1;
          const r = l + 1;
          let m = i;
          if (l < heap.length && heapF[l] < heapF[m]) m = l;
          if (r < heap.length && heapF[r] < heapF[m]) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          [heapF[m], heapF[i]] = [heapF[i], heapF[m]];
          i = m;
        }
      }
      return top;
    };
    const h = (ix: number, iz: number): number => {
      const dx = Math.abs(ix - goal.ix);
      const dz = Math.abs(iz - goal.iz);
      return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
    };

    const startNode = start.iz * cols + start.ix;
    const goalNode = goal.iz * cols + goal.ix;
    g[startNode] = 0;
    f[startNode] = h(start.ix, start.iz);
    push(startNode, f[startNode]);

    let bestNode = startNode;
    let bestH = h(start.ix, start.iz);
    let expansions = 0;
    let found = false;

    while (heap.length > 0 && expansions < maxExpansions) {
      const cur = pop();
      if (closed[cur]) continue;
      closed[cur] = 1;
      expansions++;
      if (cur === goalNode) {
        found = true;
        bestNode = cur;
        break;
      }
      const cx = cur % cols;
      const cz = (cur / cols) | 0;
      const hh = h(cx, cz);
      if (hh < bestH) {
        bestH = hh;
        bestNode = cur;
      }
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dz === 0) continue;
          const nx = cx + dx;
          const nz = cz + dz;
          if (this.isBlocked(nx, nz)) continue;
          // No corner cutting between two blocked cells.
          if (dx !== 0 && dz !== 0 && (this.isBlocked(cx + dx, cz) || this.isBlocked(cx, cz + dz))) continue;
          const nb = nz * cols + nx;
          if (closed[nb]) continue;
          const ng = g[cur] + (dx !== 0 && dz !== 0 ? Math.SQRT2 : 1);
          if (ng < g[nb]) {
            g[nb] = ng;
            came[nb] = cur;
            f[nb] = ng + h(nx, nz);
            push(nb, f[nb]);
          }
        }
      }
    }

    // Rebuild the cell path.
    const cells: Vec2[] = [];
    for (let node = bestNode; node !== -1 && node !== startNode; node = came[node]) {
      const ix = node % cols;
      const iz = (node / cols) | 0;
      cells.push({ x: minX + (ix + 0.5) * cell, z: minZ + (iz + 0.5) * cell });
    }
    cells.reverse();
    if (found) cells.push({ x: tx, z: tz });
    if (cells.length === 0) return [{ x: tx, z: tz }];

    // String-pull: skip waypoints when the straight line stays free.
    const out: Vec2[] = [];
    let anchorX = sx;
    let anchorZ = sz;
    let i = 0;
    while (i < cells.length) {
      let far = i;
      for (let j = cells.length - 1; j > i; j--) {
        if (this.lineFree(anchorX, anchorZ, cells[j].x, cells[j].z)) {
          far = j;
          break;
        }
      }
      out.push(cells[far]);
      anchorX = cells[far].x;
      anchorZ = cells[far].z;
      i = far + 1;
    }
    return out;
  }
}
