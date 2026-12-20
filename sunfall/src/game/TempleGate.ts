// SUNFALL // Temple Runner — monumental ancient temple gateway marking each zone boundary.
// Purely visual (no collision). Local origin sits on the road surface at track centre;
// local X = track right, Y = track normal, -Z = travel direction.
// Draw calls: 7 — stone, light stone, gold, rotating sun, cloth, foliage, flames.
// No textures, no shaders, no additive blending, no lights.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TRACK } from '../core/config';
import { getTrackPose, type TrackPose } from '../core/path';
import type { QualityTier, Theme } from '../core/types';

/** Tower centres sit outside the road edge (lateral ±9.1). */
const TOWER_X = TRACK.halfWidth + 2.7;
/** Banner centres: cloth spans 7.0..7.9, clear of the 6.8 keep-out half-width. */
const BANNER_X = TRACK.halfWidth + 1.05;
const EMBLEM_Y = 9.25;

type Parts = THREE.BufferGeometry[];

function hash(n: number): number {
  const s = Math.sin(n * 12.9898 + 4.1414) * 43758.5453;
  return s - Math.floor(s);
}

function pushBox(
  parts: Parts, w: number, h: number, d: number,
  x: number, y: number, z: number, ry = 0, rz = 0,
): void {
  const g = new THREE.BoxGeometry(w, h, d);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  parts.push(g);
}

function pushCyl(
  parts: Parts, rTop: number, rBot: number, h: number, seg: number,
  x: number, y: number, z: number, rx = 0,
): void {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  parts.push(g);
}

function pushCone(
  parts: Parts, r: number, h: number, seg: number,
  x: number, y: number, z: number,
): void {
  const g = new THREE.ConeGeometry(r, h, seg);
  g.translate(x, y, z);
  parts.push(g);
}

/** Hanging low-poly leaf cone: points down, leans by `tilt` and spins by `yaw`. */
function pushLeaf(
  parts: Parts, x: number, y: number, z: number,
  scale: number, yaw: number, tilt: number,
): void {
  const g = new THREE.ConeGeometry(0.19 * scale, 0.44 * scale, 4);
  g.rotateZ(Math.PI + tilt);
  g.rotateY(yaw);
  g.translate(x, y, z);
  parts.push(g);
}

/** Flatten parts into one non-indexed geometry (positions, normals, uvs) — one draw call. */
function merge(parts: Parts): THREE.BufferGeometry {
  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = mergeGeometries(flat);
  if (!merged) throw new Error('TempleGate: failed to merge geometries');
  for (const g of parts) g.dispose();
  for (const g of flat) {
    if (!parts.includes(g)) g.dispose();
  }
  return merged;
}

const _bx = new THREE.Vector3();
const _by = new THREE.Vector3();
const _bz = new THREE.Vector3();
const _basis = new THREE.Matrix4();
const _white = new THREE.Color(1, 1, 1);

export class TempleGate {
  readonly group = new THREE.Group();

  private readonly pose: TrackPose = {
    x: 0, y: 0, z: 0,
    tx: 0, ty: 0, tz: -1,
    rx: 1, rz: 0,
    nx: 0, ny: 1, nz: 0,
    curvature: 0,
  };
  private readonly stoneMat: THREE.MeshStandardMaterial;
  private readonly lightMat: THREE.MeshStandardMaterial;
  private readonly goldMat: THREE.MeshStandardMaterial;
  private readonly sunMat: THREE.MeshStandardMaterial;
  private readonly clothMat: THREE.MeshStandardMaterial;
  private readonly leafMat: THREE.MeshStandardMaterial;
  private readonly flameMat: THREE.MeshBasicMaterial;

  private readonly stoneBase = new THREE.Color();
  private readonly lightBase = new THREE.Color();
  private readonly goldBase = new THREE.Color();
  private readonly clothBase = new THREE.Color();
  private readonly leafBase = new THREE.Color();
  private readonly flameBase = new THREE.Color();
  private readonly applied = {
    building: '', trackBase: '', accent: '', primary: '', secondary: '', window: '',
  };

  private readonly sun: THREE.Mesh;
  private disposed = false;

  constructor(theme: Theme, quality: QualityTier = 'high') {
    this.group.name = 'TempleGate';

    this.stoneMat = new THREE.MeshStandardMaterial({
      color: theme.building, roughness: 0.93, metalness: 0, flatShading: true,
    });
    this.lightMat = new THREE.MeshStandardMaterial({
      color: theme.trackBase, roughness: 0.88, metalness: 0, flatShading: true,
    });
    this.goldMat = new THREE.MeshStandardMaterial({
      color: theme.accent, roughness: 0.85, metalness: 0.35, flatShading: true,
      emissive: new THREE.Color(theme.accent), emissiveIntensity: 0.04,
    });
    this.sunMat = new THREE.MeshStandardMaterial({
      color: theme.accent, roughness: 0.85, metalness: 0.35, flatShading: true,
      emissive: new THREE.Color(theme.accent), emissiveIntensity: 0.06,
    });
    this.clothMat = new THREE.MeshStandardMaterial({
      color: theme.primary, roughness: 0.95, metalness: 0, flatShading: true,
    });
    this.leafMat = new THREE.MeshStandardMaterial({
      color: theme.secondary, roughness: 0.92, metalness: 0, flatShading: true,
    });
    this.flameMat = new THREE.MeshBasicMaterial({ color: theme.window });

    const stone: Parts = [];
    const light: Parts = [];
    const gold: Parts = [];
    const cloth: Parts = [];
    const leaves: Parts = [];
    const flames: Parts = [];
    const sunParts: Parts = [];

    // --- stepped stone towers ---
    for (const side of [-1, 1] as const) {
      const tx = side * TOWER_X;

      // Stacked mass: base 5 m below the road up to ~11.5 m; widest footprint 3.0 m.
      pushBox(stone, 3.0, 5.5, 3.0, tx, -2.25, 0);   // base: y -5.0..0.5
      pushBox(stone, 2.7, 0.95, 2.7, tx, 0.975, 0);  // plinth: 0.5..1.45
      pushBox(stone, 2.4, 5.15, 2.4, tx, 4.025, 0);  // shaft 1: 1.45..6.6
      pushBox(stone, 2.0, 2.2, 2.0, tx, 8.2, 0);     // shaft 2: 7.1..9.3
      pushBox(stone, 1.5, 1.0, 1.5, tx, 10.2, 0);    // top tier: 9.7..10.7

      // Light-stone carved bands, cornices (brazier shelf) and cap.
      pushBox(light, 2.54, 0.35, 2.54, tx, 1.625, 0); // 1.45..1.80
      pushBox(light, 2.9, 0.5, 2.9, tx, 6.85, 0);     // cornice 1: 6.6..7.1
      pushBox(light, 2.3, 0.4, 2.3, tx, 9.5, 0);      // cornice 2: 9.3..9.7
      pushBox(light, 0.98, 0.28, 0.98, tx, 10.84, 0); // cap: 10.7..10.98

      // Gold trim bands and pyramid finial (top at 11.46 m).
      pushBox(gold, 2.5, 0.18, 2.5, tx, 1.91, 0);
      pushBox(gold, 2.5, 0.2, 2.5, tx, 6.48, 0);
      pushBox(gold, 2.1, 0.18, 2.1, tx, 9.12, 0);
      pushBox(gold, 1.6, 0.16, 1.6, tx, 10.6, 0);
      const finial = new THREE.ConeGeometry(0.44, 0.48, 4);
      finial.rotateY(Math.PI / 4);
      finial.translate(tx, 11.22, 0);
      gold.push(finial);

      // Framed niches (light frame + proud dark panel) on shaft 1, shaft 2 and top tier.
      pushBox(light, 0.12, 3.2, 1.3, tx - side * 1.26, 4.1, 0);
      pushBox(stone, 0.1, 2.5, 0.8, tx - side * 1.36, 4.1, 0);
      pushBox(light, 0.1, 1.4, 0.85, tx - side * 1.04, 8.2, 0);
      pushBox(stone, 0.08, 1.0, 0.5, tx - side * 1.11, 8.2, 0);
      for (const sz of [-1, 1] as const) {
        pushBox(light, 1.3, 3.2, 0.12, tx, 4.1, sz * 1.26);
        pushBox(stone, 0.8, 2.5, 0.1, tx, 4.1, sz * 1.36);
        pushBox(light, 0.85, 1.4, 0.1, tx, 8.2, sz * 1.04);
        pushBox(stone, 0.5, 1.0, 0.08, tx, 8.2, sz * 1.11);
        pushBox(light, 0.64, 0.64, 0.08, tx, 10.12, sz * 0.78);
        pushBox(stone, 0.36, 0.42, 0.07, tx, 10.12, sz * 0.84);
      }

      // Hanging cloth banner: 0.9 m wide x 3.22 m tall, gold hem, rod and sun/step motif.
      // Hung 0.1 m clear in front of cornice 1 (z 1.45) on a short gold arm from the corbel.
      const bx = side * BANNER_X;
      const bz = 1.55;
      pushBox(cloth, 0.9, 3.04, 0.08, bx, 6.92, bz);    // y 5.40..8.44
      pushBox(gold, 0.94, 0.18, 0.12, bx, 5.31, bz);    // hem 5.22..5.40
      pushBox(gold, 1.08, 0.12, 0.16, bx, 8.48, bz);    // rod 8.42..8.54, z 1.47..1.63
      pushBox(gold, 0.14, 0.14, 0.58, bx, 8.48, 1.34);  // arm into corbel step 1 (z 1.05..1.63)
      for (const k of [-1, 1] as const) {
        pushBox(gold, 0.14, 0.2, 0.2, bx + k * 0.52, 8.48, bz);
      }
      pushBox(gold, 0.26, 0.26, 0.05, bx, 7.55, bz + 0.06, 0, Math.PI / 4); // sun diamond
      for (const k of [-1, 1] as const) {
        pushBox(gold, 0.07, 0.18, 0.05, bx, 7.55 + k * 0.29, bz + 0.06);
        pushBox(gold, 0.18, 0.07, 0.05, bx + k * 0.29, 7.55, bz + 0.06);
      }
      pushBox(gold, 0.62, 0.085, 0.05, bx, 6.2, bz + 0.06);  // step motif
      pushBox(gold, 0.44, 0.085, 0.05, bx, 6.36, bz + 0.06);
      pushBox(gold, 0.26, 0.085, 0.05, bx, 6.52, bz + 0.06);

      // Torch brazier on the front shoulder of cornice 1.
      const bzT = 1.14;
      pushCyl(light, 0.42, 0.24, 0.48, 8, tx, 7.34, bzT);    // bowl: 7.10..7.58
      pushCyl(gold, 0.47, 0.44, 0.1, 8, tx, 7.61, bzT);      // rim: 7.56..7.66
      pushCone(flames, 0.28, 0.86, 5, tx, 7.95, bzT);        // flame: 7.52..8.38
      pushCone(flames, 0.17, 0.52, 4, tx + 0.08, 7.78, bzT + 0.06);
      pushCone(flames, 0.13, 0.38, 4, tx - 0.09, 7.71, bzT - 0.06);

      // Vines and leaves draping down the pillars (never inside |x| < 6.8).
      const strands: readonly (readonly [number, number, number])[] = quality === 'low'
        ? [[-1.34, 0.55, 6.55], [1.34, 0.5, 6.95]]
        : [[-1.34, 0.55, 6.55], [-0.55, 1.34, 6.5], [1.34, 0.5, 6.95]];
      const segs = quality === 'low' ? 3 : quality === 'medium' ? 4 : 5;
      for (let k = 0; k < strands.length; k++) {
        const [ox, oz, yTop] = strands[k];
        for (let i = 0; i < segs; i++) {
          const h = hash(side * 31 + k * 17 + i * 7 + 1);
          const h2 = hash(side * 13 + k * 29 + i * 11 + 5);
          const y = yTop - (i + 0.5) * 0.62;
          const z = oz + (h - 0.5) * 0.24 + i * 0.03 * (k % 2 === 0 ? 1 : -1);
          const x = tx + side * (ox + (h2 - 0.5) * 0.12);
          pushBox(leaves, 0.11, 0.7, 0.11, x, y, z, 0, (h - 0.5) * 0.25);
          pushLeaf(
            leaves, x + side * (-0.06 + h * 0.12), y - 0.12, z + (h2 - 0.5) * 0.2,
            0.85 + h * 0.4, h2 * Math.PI * 2, (h - 0.5) * 0.9,
          );
        }
        for (let j = 0; j < 2; j++) {
          const h = hash(side * 7 + k * 23 + j * 5 + 3);
          pushLeaf(
            leaves, tx + side * (ox + (h - 0.5) * 0.3), 7.32 + h * 0.08, oz + (h - 0.5) * 0.3,
            1.0 + h * 0.35, h * Math.PI * 2, 0.9 + h * 0.7,
          );
        }
      }
    }

    // --- lintel, corbelled arch ends and stepped roof ---
    // Lintel: y 8.5..9.9, z ±0.98 (recessed 0.02 into shaft 2 so faces never z-fight),
    // x ±8.5 so both ends embed in shaft 2, cornice 2 and top tier.
    pushBox(stone, 17.0, 1.4, 1.96, 0, 9.2, 0);
    for (const side of [-1, 1] as const) {
      pushBox(stone, 1.5, 0.95, 2.2, side * 7.55, 8.025, 0); // corbel step 1: x 6.8..8.3 (into shaft 2), y 7.55..8.5
      pushBox(stone, 0.7, 0.55, 2.1, side * 6.6, 8.225, 0);  // corbel step 2: x 6.25..6.95, y 7.95..8.5
    }
    for (let i = -5; i <= 5; i++) {
      pushBox(light, 0.42, 0.16, 2.06, i * 1.12, 8.42, 0);   // dentils: y 8.34..8.5
    }
    for (const sz of [-1, 1] as const) {
      pushBox(light, 13.2, 0.66, 0.1, 0, 9.2, sz * 1.04);    // carved frieze panel: z 0.99..1.09
      pushBox(gold, 13.2, 0.09, 0.07, 0, 9.595, sz * 1.06);  // gold lines above / below: z to 1.095
      pushBox(gold, 13.2, 0.09, 0.07, 0, 8.805, sz * 1.06);
    }
    pushBox(light, 11.0, 0.55, 1.65, 0, 10.175, 0); // roof step 1: 9.9..10.45
    pushBox(stone, 7.0, 0.45, 1.3, 0, 10.675, 0);   // roof step 2: 10.45..10.9
    pushBox(gold, 3.4, 0.14, 0.95, 0, 10.97, 0);    // ridge cap: 10.9..11.04

    // --- crowning sun emblem: stone rings + clasp blocks framing a rotating gold sun ---
    const sunSeg = quality === 'low' ? 12 : quality === 'medium' ? 16 : 20;
    const torusSeg = quality === 'low' ? 14 : quality === 'medium' ? 18 : 24;
    for (const sz of [-1, 1] as const) {
      const ring = new THREE.TorusGeometry(1.74, 0.13, 6, torusSeg);
      ring.translate(0, EMBLEM_Y, sz * 1.13);
      light.push(ring);
      pushBox(gold, 0.34, 0.34, 0.2, 0, EMBLEM_Y + 1.74, sz * 1.17);
      pushBox(gold, 0.34, 0.34, 0.2, 0, EMBLEM_Y - 1.74, sz * 1.17);
      pushBox(gold, 0.34, 0.34, 0.2, 1.74, EMBLEM_Y, sz * 1.17);
      pushBox(gold, 0.34, 0.34, 0.2, -1.74, EMBLEM_Y, sz * 1.17);
    }
    // Sun discs + 12 rays + raised boss, centred on the local origin so it spins in place.
    pushCyl(sunParts, 1.0, 1.0, 2.3, sunSeg, 0, 0, 0, Math.PI / 2);
    pushCyl(sunParts, 0.46, 0.46, 2.56, Math.max(8, sunSeg >> 1), 0, 0, 0, Math.PI / 2);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const ray = new THREE.BoxGeometry(0.56, 0.22, 2.32);
      ray.rotateZ(a);
      ray.translate(Math.cos(a) * 1.28, Math.sin(a) * 1.28, 0);
      sunParts.push(ray);
    }

    // --- merge into 7 draw calls: 6 static meshes + the rotating sun ---
    this.sun = new THREE.Mesh(merge(sunParts), this.sunMat);
    this.sun.name = 'TempleGateSun';
    this.sun.position.set(0, EMBLEM_Y, 0);
    this.group.add(this.sun);

    const add = (parts: Parts, mat: THREE.Material, name: string): void => {
      const mesh = new THREE.Mesh(merge(parts), mat);
      mesh.name = name;
      this.group.add(mesh);
    };
    add(stone, this.stoneMat, 'TempleGateStone');
    add(light, this.lightMat, 'TempleGateCarving');
    add(gold, this.goldMat, 'TempleGateGold');
    add(cloth, this.clothMat, 'TempleGateBanners');
    add(leaves, this.leafMat, 'TempleGateFoliage');
    add(flames, this.flameMat, 'TempleGateFlames');

    this.update(0, 0, theme, 0);
  }

  /** Place the gate at track distance `s`, aligned with the track tangent and banked to its normal. */
  setS(s: number): void {
    const p = getTrackPose(s, this.pose);
    this.group.position.set(p.x, p.y, p.z);
    // Basis: local X = track right, local Y = track normal, local -Z = tangent.
    _bx.set(p.rx, 0, p.rz);
    _by.set(p.nx, p.ny, p.nz);
    _bz.set(-p.tx, -p.ty, -p.tz);
    _basis.makeBasis(_bx, _by, _bz);
    this.group.quaternion.setFromRotationMatrix(_basis);
  }

  update(_dt: number, time: number, theme: Theme, pulse = 0): void {
    if (this.disposed) return;
    const p = Math.min(1, Math.max(0, pulse));
    this.applyTheme(theme);

    // Sun disc turns slowly about the travel axis.
    this.sun.rotation.z = time * 0.15;
    // Torch flames flicker via material colour only (allocation-free, stays within [0, 1]).
    const flicker = 0.9 + 0.07 * Math.sin(time * 11.3 + 0.7) + 0.03 * Math.sin(time * 17.9 + 2.1);
    this.flameMat.color.copy(this.flameBase).multiplyScalar(flicker);
    // Pulse: lighter sun disc, slightly brightened cloth, faint gold warmth — no glow.
    this.goldMat.color.copy(this.goldBase);
    this.goldMat.emissiveIntensity = 0.04 + 0.03 * p;
    this.sunMat.color.copy(this.goldBase).lerp(_white, 0.26 * p);
    this.sunMat.emissiveIntensity = 0.06 + 0.1 * p;
    this.clothMat.color.copy(this.clothBase).lerp(_white, 0.14 * p);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.group.removeFromParent();
    this.group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[];
      if (Array.isArray(mat)) {
        for (const m of mat) m.dispose();
      } else {
        mat.dispose();
      }
    });
    this.group.clear();
  }

  /** Re-read theme colours only when the palette actually changes (smooth during blends). */
  private applyTheme(theme: Theme): void {
    const a = this.applied;
    if (
      a.building === theme.building && a.trackBase === theme.trackBase &&
      a.accent === theme.accent && a.primary === theme.primary &&
      a.secondary === theme.secondary && a.window === theme.window
    ) return;
    a.building = theme.building;
    a.trackBase = theme.trackBase;
    a.accent = theme.accent;
    a.primary = theme.primary;
    a.secondary = theme.secondary;
    a.window = theme.window;
    this.stoneBase.set(theme.building);
    this.lightBase.set(theme.trackBase);
    this.goldBase.set(theme.accent);
    this.clothBase.set(theme.primary);
    this.leafBase.set(theme.secondary);
    this.flameBase.set(theme.window);
    this.stoneMat.color.copy(this.stoneBase);
    this.lightMat.color.copy(this.lightBase);
    this.leafMat.color.copy(this.leafBase);
    this.goldMat.emissive.copy(this.goldBase);
    this.sunMat.emissive.copy(this.goldBase);
  }
}
