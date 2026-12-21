// Three.js stage: renderer, camera and all moving entities driven by the simulation.

import * as THREE from 'three';
import type { Layout } from '../core/layout';
import { poiById } from '../core/layout';
import { availableMissionFor, nextMission } from '../core/missions';
import type { GuardState, PedState, Simulation } from '../core/simulation';
import type { VehicleState } from '../core/vehicle';
import type { VehicleType } from '../core/config';
import { dist, mulberry32 } from '../core/math';
import { WorldView } from './world';

export interface CameraState {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  fov?: number;
}

interface WheelInfo {
  mesh: THREE.Object3D;
  radius: number;
  spin: number;
}

interface VehicleVisual {
  group: THREE.Group;
  wheels: WheelInfo[];
  siren: THREE.Mesh[];
  type: VehicleType;
  lean: number;
}

interface PersonVisual {
  group: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  shirtMat: THREE.MeshLambertMaterial;
  pantsMat: THREE.MeshLambertMaterial;
  animT: number;
  phase: number;
  flashMats: THREE.MeshLambertMaterial[];
  flashBase: THREE.Color[];
}

const OUTFIT_COLORS: Record<string, [number, number]> = {
  hosteller: [0xff8a3d, 0x2b3350],
  day_scholar: [0x2f7fe0, 0x1e2a46],
  disguise: [0x23233a, 0x111118],
};

const SKINS = [0xc98a5a, 0x9a6238, 0xd9a070, 0x8a5a3a];
const PANTS = [0x2b3350, 0x39415e, 0x3a2f4a, 0x4a3a2a];

const lam = (color: number, extra?: THREE.MeshLambertMaterialParameters): THREE.MeshLambertMaterial =>
  new THREE.MeshLambertMaterial({ color, ...extra });

function box(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function wheel(radius: number, width: number, x: number, y: number, z: number, dark = 0x1c1a22): WheelInfo {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 12), lam(dark));
  mesh.position.set(x, y, z);
  mesh.quaternion.setFromEuler(new THREE.Euler(0, 0, Math.PI / 2));
  mesh.castShadow = true;
  return { mesh, radius, spin: 0 };
}

function makePerson(shirt: number, pants: number, opts: { cap?: boolean; guard?: boolean; skin?: number } = {}): PersonVisual {
  const group = new THREE.Group();
  const skin = opts.skin ?? SKINS[0];
  const shirtMat = lam(shirt);
  const pantsMat = lam(pants);
  const skinMat = lam(skin);
  const shoeMat = lam(0x1b1b24);

  const mkLeg = (x: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.88, 0);
    const leg = box(0.17, 0.78, 0.21, pantsMat, 0, -0.39, 0);
    const shoe = box(0.18, 0.12, 0.3, shoeMat, 0, -0.82, 0.04);
    pivot.add(leg, shoe);
    return pivot;
  };
  const legL = mkLeg(-0.12);
  const legR = mkLeg(0.12);
  group.add(legL, legR);

  const torso = box(0.46, 0.62, 0.27, shirtMat, 0, 1.2, 0);
  group.add(torso);
  if (opts.guard) {
    group.add(box(0.5, 0.16, 0.3, lam(0x10131f), 0, 1.46, 0)); // shoulder band
    group.add(box(0.1, 0.1, 0.02, lam(0xffd166, { emissive: 0x6a4a00, emissiveIntensity: 0.4 }), 0.12, 1.28, 0.145)); // badge
  }

  const mkArm = (x: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 1.46, 0);
    pivot.add(box(0.13, 0.58, 0.16, shirtMat, 0, -0.29, 0));
    pivot.add(box(0.11, 0.14, 0.13, skinMat, 0, -0.63, 0));
    return pivot;
  };
  const armL = mkArm(-0.31);
  const armR = mkArm(0.31);
  group.add(armL, armR);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.195, 12, 10), skinMat);
  head.position.set(0, 1.72, 0);
  head.castShadow = true;
  group.add(head);
  // Hair / cap.
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.205, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), lam(0x1a1418));
  hair.position.set(0, 1.74, -0.01);
  group.add(hair);
  if (opts.cap) {
    const capMat = lam(opts.guard ? 0x10131f : 0xff2e88);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.21, 0.14, 12), capMat);
    cap.position.set(0, 1.87, 0);
    group.add(cap);
    if (opts.guard) group.add(box(0.26, 0.04, 0.22, capMat, 0, 1.82, 0.2));
  } else {
    group.add(box(0.3, 0.08, 0.08, lam(0x2a1a12), 0, 1.68, 0.17)); // moustache-ish? small face detail
  }

  return { group, legL, legR, armL, armR, shirtMat, pantsMat, animT: 0, phase: Math.random() * 10, flashMats: [], flashBase: [] };
}

function animatePerson(v: PersonVisual, moving: boolean, dt: number): void {
  v.animT += dt * (moving ? 1 : 0);
  const target = moving ? Math.sin(v.animT * 10 + v.phase) * 0.62 : 0;
  const k = Math.min(1, dt * 14);
  v.legL.rotation.x += (target - v.legL.rotation.x) * k;
  v.legR.rotation.x += (-target - v.legR.rotation.x) * k;
  v.armL.rotation.x += (-target * 0.7 - v.armL.rotation.x) * k;
  v.armR.rotation.x += (target * 0.7 - v.armR.rotation.x) * k;
  v.group.position.y = moving ? Math.abs(Math.sin(v.animT * 10 + v.phase)) * 0.04 : 0;
}

function buildVehicleVisual(v: VehicleState): VehicleVisual {
  const group = new THREE.Group();
  const spec = v.spec;
  const w = spec.halfW;
  const l = spec.halfL;
  const wheels: WheelInfo[] = [];
  const siren: THREE.Mesh[] = [];
  const body = lam(v.color);
  const dark = lam(0x22202c);
  const glass = lam(0x1d2a44);
  const light = lam(0xffe9a8, { emissive: 0xffd166, emissiveIntensity: 0.5 });
  const type = v.type;

  const add4Wheels = (r: number, wd: number, offX: number, offZ: number): void => {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const wh = wheel(r, wd, sx * offX, r, sz * offZ);
        wheels.push(wh);
        group.add(wh.mesh);
      }
    }
  };

  if (type === 'cycle') {
    const frame = lam(v.color);
    for (const z of [-0.62, 0.62]) {
      const wh = wheel(0.34, 0.06, 0, 0.34, z, 0x34313c);
      wheels.push(wh);
      group.add(wh.mesh);
    }
    group.add(box(0.06, 0.06, 0.95, frame, 0, 0.62, 0));
    group.add(box(0.06, 0.62, 0.06, frame, 0, 0.5, 0.42));
    group.add(box(0.06, 0.6, 0.06, frame, 0, 0.52, -0.42));
    group.add(box(0.5, 0.05, 0.06, dark, 0, 1.02, 0.48)); // handlebar
    group.add(box(0.18, 0.07, 0.3, dark, 0, 0.9, -0.34)); // seat
    group.add(box(0.06, 0.52, 0.06, frame, 0, 0.78, -0.62));
  } else if (type === 'scooter' || type === 'bike') {
    const big = type === 'bike';
    const wheelR = big ? 0.33 : 0.29;
    for (const z of [-0.66, 0.66]) {
      const wh = wheel(wheelR, 0.13, 0, wheelR, z, 0x1c1a22);
      wheels.push(wh);
      group.add(wh.mesh);
    }
    if (big) {
      group.add(box(0.36, 0.3, 0.7, body, 0, 0.78, 0.05)); // tank
      group.add(box(0.3, 0.5, 0.12, body, 0, 0.72, 0.52)); // front cowl
      group.add(box(0.62, 0.05, 0.06, dark, 0, 1.04, 0.5)); // handlebar
      group.add(box(0.3, 0.1, 0.62, dark, 0, 0.86, -0.42)); // seat
      group.add(box(0.08, 0.08, 0.5, lam(0x8a8a96), 0, 0.38, -0.55)); // exhaust
    } else {
      group.add(box(0.46, 0.1, 0.72, dark, 0, 0.36, 0.05)); // floorboard
      group.add(box(0.44, 0.44, 0.78, body, 0, 0.6, -0.2)); // rear panel
      group.add(box(0.34, 0.56, 0.14, body, 0, 0.74, 0.54)); // front apron
      group.add(box(0.62, 0.05, 0.06, dark, 0, 1.04, 0.54)); // handlebar
      group.add(box(0.4, 0.14, 0.66, dark, 0, 0.88, -0.22)); // seat
    }
    group.add(box(0.16, 0.12, 0.05, light, 0, big ? 0.9 : 0.98, 0.68)); // headlight
  } else if (type === 'auto') {
    add4Wheels(0.26, 0.14, w * 0.86, l * 0.62);
    group.add(box(w * 1.9, 0.5, l * 1.9, lam(0xf2c14e), 0, 0.62, 0)); // yellow lower
    group.add(box(w * 1.8, 0.5, l * 1.5, lam(0x2f8f5e), 0, 0.45, -0.1));
    group.add(box(0.22, 0.5, 0.6, dark, 0, 0.6, l * 0.78)); // front cowl
    group.add(box(w * 1.9, 0.1, l * 1.9, lam(0x1f1f2a), 0, 1.42, -0.1)); // roof
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) group.add(box(0.06, 0.7, 0.06, dark, sx * w * 0.86, 1.05, sz * l * 0.7));
    }
    group.add(box(0.3, 0.08, 0.22, dark, 0, 1.02, l * 0.98)); // handlebar
    group.add(box(0.24, 0.24, 0.05, light, 0, 0.86, l * 0.98));
  } else if (type === 'e_rickshaw') {
    add4Wheels(0.24, 0.12, w * 0.84, l * 0.64);
    group.add(box(w * 1.9, 0.6, l * 1.9, body, 0, 0.62, 0));
    group.add(box(w * 1.8, 0.5, l * 1.45, dark, 0, 0.95, -0.2)); // seats/dark interior
    group.add(box(w * 1.95, 0.1, l * 2.0, lam(0x2b2b38), 0, 1.52, 0)); // roof
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) group.add(box(0.06, 0.82, 0.06, dark, sx * w * 0.88, 1.08, sz * l * 0.86));
    }
    group.add(box(0.3, 0.4, 0.08, glass, 0, 1.2, l * 0.96)); // windscreen
  } else if (type === 'jeep') {
    add4Wheels(0.38, 0.24, w * 0.92, l * 0.62);
    group.add(box(w * 1.9, 0.62, l * 1.95, body, 0, 0.84, 0));
    group.add(box(w * 1.82, 0.5, l * 1.2, glass, 0, 1.38, -0.15));
    group.add(box(w * 1.86, 0.1, l * 1.26, lam(0xf1f0ea), 0, 1.68, -0.15));
    group.add(box(w * 1.7, 0.2, 0.1, lam(0xf1f0ea), 0, 1.15, l * 0.97)); // bull bar
    const bar = box(w * 0.7, 0.1, 0.16, dark, 0, 1.76, 0.2);
    group.add(bar);
    for (const [i, c] of [0xff2a2a, 0x2a6bff].entries()) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshBasicMaterial({ color: c }));
      lamp.position.set((i === 0 ? -1 : 1) * w * 0.32, 1.86, 0.2);
      siren.push(lamp);
      group.add(lamp);
    }
    group.add(box(0.9, 0.16, 0.05, lam(0xffe9a8, { emissive: 0xffd166, emissiveIntensity: 0.6 }), 0, 0.92, l * 0.99));
  } else if (type === 'bus') {
    add4Wheels(0.5, 0.3, w * 0.92, l * 0.64);
    group.add(box(w * 1.9, 1.5, l * 1.96, body, 0, 1.2, 0));
    group.add(box(w * 1.92, 0.56, l * 1.8, glass, 0, 1.72, 0)); // window band
    group.add(box(w * 1.7, 0.1, l * 1.9, lam(0xf3efe6), 0, 2.0, 0)); // roof
    group.add(box(w * 1.7, 0.14, 0.08, lam(0xffe9a8, { emissive: 0xffd166, emissiveIntensity: 0.5 }), 0, 0.78, l * 0.99));
  } else if (type === 'van') {
    add4Wheels(0.34, 0.2, w * 0.9, l * 0.64);
    group.add(box(w * 1.9, 1.1, l * 1.9, body, 0, 1.0, -0.05));
    group.add(box(w * 1.84, 0.56, l * 0.52, glass, 0, 1.42, l * 0.55));
    group.add(box(w * 1.86, 0.14, l * 0.62, body, 0, 1.76, l * 0.45));
    group.add(box(w * 0.5, 0.06, l * 0.08, lam(0xff2e88), 0, 1.22, -l * 0.72));
  } else if (type === 'golf_cart') {
    add4Wheels(0.24, 0.14, w * 0.9, l * 0.62);
    group.add(box(w * 1.8, 0.4, l * 1.8, body, 0, 0.55, 0));
    group.add(box(w * 1.5, 0.14, l * 0.6, dark, 0, 0.85, -0.2));
    group.add(box(w * 1.9, 0.08, l * 1.95, lam(0xf5f2ea), 0, 1.5, 0));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) group.add(box(0.05, 0.62, 0.05, dark, sx * w * 0.86, 1.2, sz * l * 0.8));
    }
    group.add(box(0.4, 0.3, 0.06, glass, 0, 1.18, l * 0.72));
  } else if (type === 'tractor') {
    for (const sx of [-1, 1]) {
      const rw = wheel(0.7, 0.36, sx * w * 0.95, 0.7, -l * 0.45, 0x1c1a22);
      wheels.push(rw);
      group.add(rw.mesh);
      const fw = wheel(0.36, 0.2, sx * w * 0.88, 0.36, l * 0.66, 0x1c1a22);
      wheels.push(fw);
      group.add(fw.mesh);
    }
    group.add(box(w * 1.5, 0.6, l * 1.7, body, 0, 0.95, 0.1));
    group.add(box(w * 1.3, 0.14, l * 0.5, body, 0, 1.4, 0.7));
    group.add(box(w * 1.4, 0.85, l * 0.6, glass, 0, 1.7, -0.45));
    group.add(box(w * 1.5, 0.1, l * 0.68, lam(0xf1efe8), 0, 2.16, -0.45));
    group.add(box(0.1, 0.9, 0.1, dark, w * 0.5, 2.0, 0.6)); // exhaust
  } else {
    // 'car' (Sunset Hatchback) and anything unknown.
    add4Wheels(0.32, 0.2, w * 0.92, l * 0.62);
    group.add(box(w * 1.9, 0.5, l * 1.95, body, 0, 0.66, 0));
    group.add(box(w * 1.78, 0.5, l * 1.3, glass, 0, 1.14, -0.1));
    group.add(box(w * 1.84, 0.12, l * 1.05, body, 0, 1.42, -0.18));
    group.add(box(w * 1.6, 0.16, 0.06, lam(0xffe9a8, { emissive: 0xffd166, emissiveIntensity: 0.6 }), 0, 0.72, l * 0.98));
    group.add(box(0.5, 0.12, 0.06, lam(0xff3a3a), 0, 0.72, -l * 0.99));
  }

  // Soft blob shadow under the vehicle.
  const blob = new THREE.Mesh(
    new THREE.CircleGeometry(Math.max(w, l * 0.6) * 1.15, 16),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false }),
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.04;
  group.add(blob);

  return { group, wheels, siren, type, lean: 0 };
}

function disposeTree(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else if (mat) mat.dispose();
  });
}

const _qTilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2));
const _qSpin = new THREE.Quaternion();
const _axisY = new THREE.Vector3(0, 1, 0);

export type Quality = 'low' | 'medium' | 'high';

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly world: WorldView;
  private layout: Layout;
  private time = 0;

  private vehicleVis = new Map<number, VehicleVisual>();
  private pedVis = new Map<number, PersonVisual>();
  private guardVis = new Map<number, PersonVisual>();
  private playerVis: PersonVisual;
  private outfit = '';
  private collectibleGroup = new THREE.Group();
  private collectibleMeshes: THREE.Object3D[] = [];
  private projectileMeshes = new Map<number, THREE.Mesh>();
  private marker = new THREE.Group();
  private markerRing!: THREE.Mesh;
  private markerBeam!: THREE.Mesh;
  private markerArrow!: THREE.Mesh;
  private beacons = new Map<string, THREE.Mesh>();
  private rnd = mulberry32(5);

  constructor(canvas: HTMLCanvasElement, layout: Layout) {
    this.layout = layout;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.3, 2200);
    this.camera.position.set(40, 40, 130);
    this.world = new WorldView(this.scene, layout);

    // Player.
    this.playerVis = makePerson(OUTFIT_COLORS.hosteller[0], OUTFIT_COLORS.hosteller[1], { skin: SKINS[0] });
    this.scene.add(this.playerVis.group);

    // Mission marker.
    this.markerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.86, 1, 36),
      new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.markerRing.rotation.x = -Math.PI / 2;
    this.markerRing.position.y = 0.12;
    this.markerBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.75, 22, 14, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.markerBeam.position.y = 11;
    this.markerArrow = new THREE.Mesh(new THREE.ConeGeometry(0.7, 1.4, 4), new THREE.MeshBasicMaterial({ color: 0xffd166 }));
    this.markerArrow.rotation.x = Math.PI;
    this.markerArrow.position.y = 8;
    this.marker.add(this.markerRing, this.markerBeam, this.markerArrow);
    this.marker.visible = false;
    this.scene.add(this.marker);

    this.scene.add(this.collectibleGroup);

    // POI beacons (one small octahedron per service POI).
    for (const poi of layout.pois) {
      if (poi.kind === 'landmark') continue;
      const isMission = poi.kind === 'mission';
      const mesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(isMission ? 0.55 : 0.28, 0),
        new THREE.MeshBasicMaterial({ color: isMission ? 0xffd166 : poi.kind === 'save' ? 0x57e28d : 0x19c2c2 }),
      );
      mesh.position.set(poi.at[0], isMission ? 3.4 : 2.5, poi.at[1]);
      mesh.visible = false;
      this.beacons.set(poi.id, mesh);
      this.scene.add(mesh);
    }

    this.collectibleMeshes = [];
  }

  resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  setQuality(q: Quality): void {
    const dpr = Math.min(window.devicePixelRatio || 1, q === 'low' ? 1 : q === 'medium' ? 1.5 : 2);
    this.renderer.setPixelRatio(dpr);
    this.world.setShadows(q !== 'low');
  }

  // ── Sync from the simulation ────────────────────────────────────────────

  sync(sim: Simulation, dt: number): void {
    this.time += dt;
    const t = this.time;
    this.world.update(sim.clock, sim.player.x, sim.player.z);

    // Player.
    const pv = this.playerVis;
    pv.group.position.set(sim.player.x, sim.player.y, sim.player.z);
    pv.group.rotation.y = sim.player.yaw;
    if (sim.outfit !== this.outfit) {
      this.outfit = sim.outfit;
      const cols = OUTFIT_COLORS[sim.outfit] ?? OUTFIT_COLORS.hosteller;
      pv.shirtMat.color.setHex(cols[0]);
      pv.pantsMat.color.setHex(cols[1]);
    }
    const driving = sim.currentVehicle;
    pv.group.visible = !driving;
    if (!driving) {
      const moving = Math.hypot(sim.player.vx, sim.player.vz) > 0.6;
      animatePerson(pv, moving, dt);
      if (sim.player.attackAnim > 0) {
        pv.armR.rotation.x = -2.1 + (0.28 - sim.player.attackAnim) * 3;
      }
      if (!sim.player.onGround) {
        pv.legL.rotation.x = -0.5;
        pv.legR.rotation.x = 0.4;
      }
    }

    // Vehicles.
    const seenV = new Set<number>();
    for (const v of sim.vehicles) {
      seenV.add(v.id);
      let vis = this.vehicleVis.get(v.id);
      if (!vis) {
        vis = buildVehicleVisual(v);
        this.vehicleVis.set(v.id, vis);
        this.scene.add(vis.group);
      }
      vis.group.position.set(v.x, 0, v.z);
      vis.group.rotation.y = v.yaw;
      // Two-wheelers lean into turns; everything tilts a little.
      const twoWheel = v.type === 'cycle' || v.type === 'scooter' || v.type === 'bike';
      const speedK = Math.min(1, Math.abs(v.speed) / Math.max(4, v.spec.maxSpeed * 0.6));
      const targetLean = twoWheel ? v.steer * speedK * 0.34 : v.steer * speedK * 0.04;
      vis.lean += (targetLean - vis.lean) * Math.min(1, dt * 8);
      vis.group.rotation.z = vis.lean;
      if (v.wrecked) vis.group.rotation.z = 0.12;
      for (const wh of vis.wheels) {
        wh.spin += (v.speed * dt) / Math.max(0.1, wh.radius);
        _qSpin.setFromAxisAngle(_axisY, wh.spin);
        wh.mesh.quaternion.copy(_qTilt).multiply(_qSpin);
      }
      if (vis.siren.length === 2) {
        const on = v.ai === 'guard' || v.siren;
        const phase = Math.floor(t * 6) % 2;
        vis.siren[0].visible = on;
        vis.siren[1].visible = on;
        vis.siren[0].scale.setScalar(on && phase === 0 ? 1.7 : 1);
        vis.siren[1].scale.setScalar(on && phase === 1 ? 1.7 : 1);
      }
    }
    for (const [id, vis] of this.vehicleVis) {
      if (!seenV.has(id)) {
        this.scene.remove(vis.group);
        disposeTree(vis.group);
        this.vehicleVis.delete(id);
      }
    }

    // Pedestrians.
    const seenP = new Set<number>();
    for (const ped of sim.peds) {
      seenP.add(ped.id);
      let vis = this.pedVis.get(ped.id);
      if (!vis) {
        vis = makePerson(ped.shirt, ped.pants, { skin: SKINS[ped.id % SKINS.length], cap: ped.id % 5 === 0 });
        this.pedVis.set(ped.id, vis);
        this.scene.add(vis.group);
      }
      this.syncPerson(vis, ped, dt, t);
    }
    for (const [id, vis] of this.pedVis) {
      if (!seenP.has(id)) {
        this.scene.remove(vis.group);
        disposeTree(vis.group);
        this.pedVis.delete(id);
      }
    }

    // Guards.
    const seenG = new Set<number>();
    for (const g of sim.guards) {
      seenG.add(g.id);
      let vis = this.guardVis.get(g.id);
      if (!vis) {
        vis = makePerson(0x27356b, 0x1a2038, { guard: true, cap: true, skin: SKINS[(g.id + 1) % SKINS.length] });
        this.guardVis.set(g.id, vis);
        this.scene.add(vis.group);
      }
      this.syncPerson(vis, g, dt, t);
      const down = g.mode === 'down' || g.mode === 'stunned';
      vis.group.rotation.x = g.mode === 'down' ? -1.45 : g.mode === 'stunned' ? -0.35 : 0;
      vis.group.position.y = g.mode === 'down' ? 0.28 : vis.group.position.y;
      vis.group.visible = !(g.mode === 'leave' && g.temp);
      if (g.hitFlash > 0) vis.shirtMat.color.setHex(0xff5a5a);
      else vis.shirtMat.color.setHex(0x27356b);
    }
    for (const [id, vis] of this.guardVis) {
      if (!seenG.has(id)) {
        this.scene.remove(vis.group);
        disposeTree(vis.group);
        this.guardVis.delete(id);
      }
    }

    // Collectibles.
    if (this.collectibleMeshes.length !== sim.collectibles.length) {
      for (const c of sim.collectibles) {
        const g = new THREE.Group();
        if (c.kind === 'maggi') {
          g.add(box(0.34, 0.44, 0.12, lam(0xffd23f, { emissive: 0x6a5200, emissiveIntensity: 0.35 })));
          g.add(box(0.36, 0.12, 0.13, lam(0xe8573d)));
        } else {
          g.add(box(0.4, 0.05, 0.26, lam(0xf7f7f7)));
          g.add(box(0.41, 0.055, 0.07, lam(0x2f7fe0)));
        }
        g.position.set(c.x, 0.85, c.z);
        this.collectibleGroup.add(g);
        this.collectibleMeshes.push(g);
      }
    }
    for (let i = 0; i < sim.collectibles.length; i++) {
      const c = sim.collectibles[i];
      const mesh = this.collectibleMeshes[i];
      if (!mesh) continue;
      const near = dist(c.x, c.z, sim.player.x, sim.player.z) < 85;
      mesh.visible = near && !sim.collected.has(c.id);
      if (mesh.visible) {
        mesh.rotation.y = t * 2 + i;
        mesh.position.y = 0.85 + Math.sin(t * 3 + i) * 0.12;
      }
    }

    // Projectiles.
    const seenProj = new Set<number>();
    for (const pr of sim.projectiles) {
      seenProj.add(pr.id);
      let mesh = this.projectileMeshes.get(pr.id);
      if (!mesh) {
        const color = pr.kind === 'water_balloon' ? 0x57b8ff : pr.kind === 'ketchup' ? 0xe83a3a : pr.kind === 'laser' ? 0xff2e5a : 0xf5f0e0;
        mesh = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color }));
        this.projectileMeshes.set(pr.id, mesh);
        this.scene.add(mesh);
      }
      mesh.position.set(pr.x, 1.3, pr.z);
    }
    for (const [id, mesh] of this.projectileMeshes) {
      if (!seenProj.has(id)) {
        this.scene.remove(mesh);
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
        this.projectileMeshes.delete(id);
      }
    }

    // Mission marker.
    const info = sim.missionInfo;
    if (info && info.hasTarget) {
      const far = dist(info.x, info.z, sim.player.x, sim.player.z);
      this.marker.visible = far > info.radius + 1;
      this.marker.position.set(info.x, 0, info.z);
      const r = Math.max(1.4, info.radius);
      this.markerRing.scale.setScalar(r);
      (this.markerBeam.material as THREE.MeshBasicMaterial).opacity = 0.16 + 0.08 * Math.sin(t * 4);
      this.markerArrow.position.y = 9 + Math.sin(t * 3) * 0.8;
      this.markerArrow.rotation.y = t * 2;
    } else {
      this.marker.visible = false;
    }

    // POI beacons.
    const giver = nextMission(sim.completedMissions)?.giver;
    for (const poi of this.layout.pois) {
      const mesh = this.beacons.get(poi.id);
      if (!mesh) continue;
      if (poi.kind === 'mission') {
        const isGiver = giver === (poi.npc ?? poi.id);
        mesh.visible = isGiver && !sim.mission;
        mesh.position.y = 3.3 + Math.sin(t * 2.5) * 0.25;
        mesh.rotation.y = t * 1.6;
      } else {
        mesh.visible = sim.mission === null || true;
        mesh.position.y = 2.5 + Math.sin(t * 2 + poi.at[0]) * 0.15;
        mesh.rotation.y = t * 1.3;
      }
    }
    void availableMissionFor;
    void poiById;
  }

  private syncPerson(vis: PersonVisual, e: PedState | GuardState, dt: number, _t: number): void {
    vis.group.position.set(e.x, 0, e.z);
    vis.group.rotation.y = e.yaw;
    const down = 'mode' in e && (e.mode === 'down' || e.mode === 'stunned');
    const stunned = 'stun' in e && e.stun > 0;
    const moving = !down && !stunned && this.isMoving(vis, e.x, e.z, dt);
    if ('mode' in e) animatePerson(vis, moving, dt);
    else {
      // Peds keep their own group rotation.x for sitting; y handled by animatePerson.
      animatePerson(vis, moving, dt);
      vis.group.rotation.x = e.stun > 0 ? -1.3 : 0;
      vis.group.position.y = e.stun > 0 ? 0.3 : vis.group.position.y;
      if (e.hitFlash > 0) vis.shirtMat.color.setHex(0xffffff);
      else vis.shirtMat.color.setHex(e.shirt);
    }
  }

  private lastPos = new WeakMap<PersonVisual, { x: number; z: number }>();
  private isMoving(vis: PersonVisual, x: number, z: number, dt: number): boolean {
    const last = this.lastPos.get(vis);
    this.lastPos.set(vis, { x, z });
    if (!last || dt <= 0) return false;
    return Math.hypot(x - last.x, z - last.z) > 0.25 * dt;
  }

  render(cam: CameraState): void {
    this.camera.position.set(cam.x, cam.y, cam.z);
    this.camera.lookAt(cam.tx, cam.ty, cam.tz);
    if (cam.fov && Math.abs(this.camera.fov - cam.fov) > 0.05) {
      this.camera.fov = cam.fov;
      this.camera.updateProjectionMatrix();
    }
    this.renderer.render(this.scene, this.camera);
  }
}
