// Static world: sky, sun, ground (roads, paths, fields painted on a canvas texture),
// buildings from the layout, Central Plaza roof, lake, hill, gate, trees and lamps.

import * as THREE from 'three';
import { canopyColumns, footprintRect, type BuildingDef, type Layout } from '../core/layout';
import { mulberry32 } from '../core/math';

interface Palette {
  top: number;
  horizon: number;
  sun: number;
  hemiSky: number;
  hemiGround: number;
  sunI: number;
  hemiI: number;
  night: number;
  fog: number;
}

const DAY: Palette = { top: 0x2f7fe0, horizon: 0xc4e6ff, sun: 0xfff3d6, hemiSky: 0xbfd9ff, hemiGround: 0x7a8a5a, sunI: 2.1, hemiI: 0.95, night: 0, fog: 0xbfdcf2 };
const GOLDEN: Palette = { top: 0x4a55b8, horizon: 0xffb36b, sun: 0xffd08a, hemiSky: 0xffd9b0, hemiGround: 0x7a6a4a, sunI: 2.0, hemiI: 0.8, night: 0.05, fog: 0xffc48a };
const SUNSET: Palette = { top: 0x3b2a8c, horizon: 0xff6a52, sun: 0xff9a5c, hemiSky: 0xff9a7a, hemiGround: 0x5a3a5a, sunI: 1.7, hemiI: 0.7, night: 0.3, fog: 0xff8a6e };
const DUSK: Palette = { top: 0x221750, horizon: 0x9a3f7a, sun: 0xff8a5c, hemiSky: 0x7a5aa8, hemiGround: 0x30243a, sunI: 0.6, hemiI: 0.5, night: 0.7, fog: 0x6a3a72 };
const NIGHT: Palette = { top: 0x05061a, horizon: 0x1c1640, sun: 0x9fb4ff, hemiSky: 0x40488a, hemiGround: 0x1a1626, sunI: 0.32, hemiI: 0.5, night: 1, fog: 0x151230 };
const DAWN: Palette = { top: 0x2a3a8a, horizon: 0xff9a8a, sun: 0xffc08a, hemiSky: 0xffc0b0, hemiGround: 0x5a4a5a, sunI: 1.2, hemiI: 0.65, night: 0.25, fog: 0xffa898 };

const KEYS: { h: number; p: Palette }[] = [
  { h: 0, p: NIGHT },
  { h: 5.0, p: NIGHT },
  { h: 6.2, p: DAWN },
  { h: 7.6, p: DAY },
  { h: 15.4, p: DAY },
  { h: 17.2, p: GOLDEN },
  { h: 18.3, p: SUNSET },
  { h: 19.4, p: DUSK },
  { h: 20.6, p: NIGHT },
  { h: 24, p: NIGHT },
];

const tmpA = new THREE.Color();
const tmpB = new THREE.Color();
function mixColor(a: number, b: number, t: number, out: THREE.Color): THREE.Color {
  tmpA.setHex(a);
  tmpB.setHex(b);
  return out.copy(tmpA).lerp(tmpB, t);
}

export function paletteAt(clock: number, out: Palette = { ...DAY }): Palette {
  const h = ((clock % 1440) + 1440) % 1440 / 60;
  let i = 0;
  while (i < KEYS.length - 2 && h >= KEYS[i + 1].h) i++;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  const t = Math.min(1, Math.max(0, (h - a.h) / (b.h - a.h)));
  const c1 = new THREE.Color();
  const c2 = new THREE.Color();
  for (const key of ['top', 'horizon', 'sun', 'hemiSky', 'hemiGround', 'fog'] as const) {
    const col = mixColor(a.p[key], b.p[key], t, c1);
    out[key] = col.getHex();
  }
  out.sunI = a.p.sunI + (b.p.sunI - a.p.sunI) * t;
  out.hemiI = a.p.hemiI + (b.p.hemiI - a.p.hemiI) * t;
  out.night = a.p.night + (b.p.night - a.p.night) * t;
  void c2;
  return out;
}

/** Sun direction for a clock time. Rises in the east (+X), sets in the west (-X). */
export function sunDirectionAt(clock: number, out = new THREE.Vector3()): THREE.Vector3 {
  const h = ((clock % 1440) + 1440) % 1440 / 60;
  const a = ((h - 6) / 12) * Math.PI;
  const y = Math.max(0.1, Math.sin(a)) * 0.9 + 0.12;
  return out.set(Math.cos(a), y, 0.45).normalize();
}

const STYLE: Record<string, { wall: string; glass: string; accent: string; roof: string }> = {
  academic: { wall: '#f3ead9', glass: '#27506e', accent: '#d9622b', roof: '#c9bca8' },
  hostel: { wall: '#efd9c2', glass: '#2f4f6b', accent: '#c0436f', roof: '#bfae9b' },
  admin: { wall: '#f6e3bd', glass: '#2f4b66', accent: '#b8862f', roof: '#c8b898' },
  library: { wall: '#eee2cf', glass: '#28475f', accent: '#7a4a8c', roof: '#b9a98f' },
  food: { wall: '#ffe0b0', glass: '#5a3524', accent: '#ff2e88', roof: '#d9a76f' },
  hall: { wall: '#e9e4d8', glass: '#33465c', accent: '#19a0a0', roof: '#b7ada0' },
};

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function facadeCanvas(styleName: string): { map: HTMLCanvasElement; glow: HTMLCanvasElement } {
  const s = STYLE[styleName] ?? STYLE.academic;
  const [map, g] = canvas(128, 128);
  const [glow, gg] = canvas(128, 128);
  g.fillStyle = s.wall;
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = 'rgba(0,0,0,0.08)';
  g.fillRect(0, 108, 128, 20);
  g.fillStyle = s.accent;
  g.fillRect(0, 0, 128, 6);
  gg.fillStyle = '#000';
  gg.fillRect(0, 0, 128, 128);
  const rnd = mulberry32(31);
  for (const wx of [8, 40, 72, 104]) {
    g.fillStyle = s.glass;
    g.fillRect(wx, 26, 20, 52);
    g.fillStyle = 'rgba(255,255,255,0.22)';
    g.beginPath();
    g.moveTo(wx, 26);
    g.lineTo(wx + 12, 26);
    g.lineTo(wx, 56);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(20,10,30,0.55)';
    g.lineWidth = 2;
    g.strokeRect(wx, 26, 20, 52);
    if (rnd() > 0.35) {
      gg.fillStyle = rnd() > 0.5 ? '#ffd58a' : '#ffe9b8';
      gg.fillRect(wx + 2, 28, 16, 48);
    }
  }
  return { map, glow };
}

function groundTexture(layout: Layout): THREE.CanvasTexture {
  const [minX, minZ, maxX, maxZ] = layout.bounds;
  const size = 2048;
  const [c, g] = canvas(size, size);
  const span = maxX - minX;
  const sx = (x: number) => ((x - minX) / span) * size;
  const sz = (z: number) => ((z - minZ) / (maxZ - minZ)) * size;
  const s = size / span;
  const poly = (pts: [number, number][], fill: string) => {
    g.beginPath();
    pts.forEach((p, i) => (i === 0 ? g.moveTo(sx(p[0]), sz(p[1])) : g.lineTo(sx(p[0]), sz(p[1]))));
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  };
  const stroke = (pts: [number, number][], width: number, color: string, dash?: number[], closed = false) => {
    g.beginPath();
    pts.forEach((p, i) => (i === 0 ? g.moveTo(sx(p[0]), sz(p[1])) : g.lineTo(sx(p[0]), sz(p[1]))));
    if (closed) g.closePath();
    g.lineWidth = width * s;
    g.strokeStyle = color;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.setLineDash(dash ? dash.map((d) => d * s) : []);
    g.stroke();
    g.setLineDash([]);
  };

  // Grass base with soft patches.
  g.fillStyle = '#7cab5b';
  g.fillRect(0, 0, size, size);
  const rnd = mulberry32(11);
  for (let i = 0; i < 320; i++) {
    g.fillStyle = rnd() > 0.5 ? 'rgba(255,235,160,0.07)' : 'rgba(20,60,30,0.08)';
    const r = 20 + rnd() * 110;
    g.beginPath();
    g.ellipse(rnd() * size, rnd() * size, r, r * 0.55, rnd() * 3, 0, Math.PI * 2);
    g.fill();
  }

  // Paved districts.
  for (const z of layout.zones) {
    if (z.id === 'admin_hill' || z.id === 'xlab_zone' || z.id === 'library_square' || z.id === 'hatchlab_zone') poly(z.polygon, '#d9c7a5');
  }
  poly([[96, 0], [228, 0], [228, 76], [96, 76]], '#e6cfa6');
  poly([[100, 148], [334, 148], [334, 272], [100, 272]], 'rgba(217,199,165,0.55)');

  // Central Plaza paving.
  g.fillStyle = '#e3c795';
  g.beginPath();
  g.ellipse(sx(0), sz(0), 88 * s, 58 * s, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#f2ddb8';
  g.beginPath();
  g.ellipse(sx(0), sz(0), 74 * s, 45 * s, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#c79b6a';
  g.lineWidth = 0.6 * s;
  for (const r of [30, 52]) {
    g.beginPath();
    g.ellipse(sx(0), sz(0), r * 1.55 * s, r * s, 0, 0, Math.PI * 2);
    g.stroke();
  }

  // Sports ground: track + pitch.
  g.fillStyle = '#5d8f4a';
  g.fillRect(sx(112), sz(-280), 136 * s, 116 * s);
  g.strokeStyle = '#c9683f';
  g.lineWidth = 7 * s;
  g.beginPath();
  g.ellipse(sx(180), sz(-228), 54 * s, 38 * s, 0, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = '#6aa657';
  g.beginPath();
  g.ellipse(sx(180), sz(-228), 44 * s, 28 * s, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.7)';
  g.lineWidth = 0.35 * s;
  g.strokeRect(sx(156), sz(-250), 48 * s, 44 * s);
  g.beginPath();
  g.arc(sx(180), sz(-228), 8 * s, 0, Math.PI * 2);
  g.stroke();

  // Lake sand rim (water mesh sits on top).
  const lake = layout.structures.find((st) => st.type === 'lake');
  if (lake) {
    g.fillStyle = '#e0d09c';
    g.beginPath();
    g.ellipse(sx(lake.at[0]), sz(lake.at[1]), ((lake.rx ?? 42) + 3) * s, ((lake.rz ?? 28) + 3) * s, 0, 0, Math.PI * 2);
    g.fill();
  }

  // Roads.
  for (const r of layout.roads) {
    stroke(r.points, r.width + 1.6, 'rgba(30,20,40,0.25)');
    stroke(r.points, r.width, '#3d3b4a');
    stroke(r.points, r.width - 1.2, '#454354');
    stroke(r.points, 0.35, '#ffe9a8', [3.2, 3.6]);
  }

  // Foot paths.
  for (const p of layout.paths) {
    stroke(p.points, p.width + 0.5, '#c8b189', undefined, !!p.closed);
    stroke(p.points, p.width, '#efdcb6', undefined, !!p.closed);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeSign(text: string, bg: string, fg: string, widthM: number): THREE.Mesh {
  const [c, g] = canvas(512, 96);
  g.fillStyle = bg;
  g.beginPath();
  g.roundRect(2, 2, 508, 92, 18);
  g.fill();
  g.strokeStyle = fg;
  g.lineWidth = 4;
  g.stroke();
  g.fillStyle = fg;
  g.font = '800 58px "Barlow Condensed", "Arial Narrow", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text.toUpperCase(), 256, 52);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(widthM, widthM * (96 / 512)), mat);
  return mesh;
}

export class WorldView {
  private skyMat!: THREE.ShaderMaterial;
  private stars!: THREE.Points;
  private sun!: THREE.DirectionalLight;
  private hemi!: THREE.HemisphereLight;
  private facadeMats: THREE.MeshLambertMaterial[] = [];
  private pal: Palette = { ...DAY };
  private sunDir = new THREE.Vector3();
  private skyCol = new THREE.Color();
  private scene: THREE.Scene;

  constructor(scene: THREE.Scene, layout: Layout) {
    this.scene = scene;
    const [minX, minZ, maxX, maxZ] = layout.bounds;
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const size = maxX - minX;

    // Sky dome.
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTop: { value: new THREE.Color(0x2f7fe0) },
        uHorizon: { value: new THREE.Color(0xc4e6ff) },
        uSunColor: { value: new THREE.Color(0xfff3d6) },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        varying vec3 vDir; uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSunColor; uniform vec3 uSunDir;
        void main(){
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uTop, pow(h, 0.55));
          float sd = max(dot(d, normalize(uSunDir)), 0.0);
          col += uSunColor * (pow(sd, 380.0) * 1.7 + pow(sd, 20.0) * 0.32);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), this.skyMat);
    sky.frustumCulled = false;
    scene.add(sky);

    // Stars.
    const starGeo = new THREE.BufferGeometry();
    const starPos = new Float32Array(420 * 3);
    const srnd = mulberry32(77);
    for (let i = 0; i < 420; i++) {
      const a = srnd() * Math.PI * 2;
      const y = 0.08 + srnd() * 0.9;
      const r = Math.sqrt(1 - y * y) * 1400;
      starPos[i * 3] = Math.cos(a) * r;
      starPos[i * 3 + 1] = y * 1400;
      starPos[i * 3 + 2] = Math.sin(a) * r;
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: 0xfff5e0, size: 4.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false }),
    );
    this.stars.frustumCulled = false;
    scene.add(this.stars);

    // Lights.
    this.hemi = new THREE.HemisphereLight(0xbfd9ff, 0x7a8a5a, 0.95);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff3d6, 2.1);
    this.sun.position.set(120, 160, 80);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -85;
    sc.right = 85;
    sc.top = 85;
    sc.bottom = -85;
    sc.near = 10;
    sc.far = 380;
    this.sun.shadow.bias = -0.0006;
    scene.add(this.sun);
    scene.add(this.sun.target);
    scene.fog = new THREE.Fog(0xc4e6ff, 190, 560);

    // Ground.
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshLambertMaterial({ map: groundTexture(layout) }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(cx, 0, cz);
    ground.receiveShadow = true;
    scene.add(ground);

    // Lake water.
    for (const st of layout.structures) {
      if (st.type === 'lake') {
        const water = new THREE.Mesh(
          new THREE.CircleGeometry(1, 48),
          new THREE.MeshPhongMaterial({ color: 0x3f8fd0, specular: 0xbfe6ff, shininess: 90 }),
        );
        water.rotation.x = -Math.PI / 2;
        water.scale.set(st.rx ?? 42, st.rz ?? 28, 1);
        water.position.set(st.at[0], 0.06, st.at[1]);
        scene.add(water);
        const rim = new THREE.Mesh(
          new THREE.RingGeometry(0.98, 1, 48),
          new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, side: THREE.DoubleSide }),
        );
        rim.rotation.x = -Math.PI / 2;
        rim.scale.set(st.rx ?? 42, st.rz ?? 28, 1);
        rim.position.set(st.at[0], 0.08, st.at[1]);
        scene.add(rim);
      }
      if (st.type === 'hill') {
        const hillMat = new THREE.MeshLambertMaterial({ color: 0x6a8f4f, flatShading: true });
        const hill = new THREE.Mesh(new THREE.ConeGeometry(st.radius ?? 110, st.height ?? 38, 26, 1), hillMat);
        hill.position.set(st.at[0], (st.height ?? 38) / 2 - 0.5, st.at[1]);
        scene.add(hill);
        const peak = new THREE.Mesh(new THREE.ConeGeometry(26, 16, 12), new THREE.MeshLambertMaterial({ color: 0x8a8f7a, flatShading: true }));
        peak.position.set(st.at[0] - 6, (st.height ?? 38) + 5, st.at[1] - 4);
        scene.add(peak);
        const hill2 = new THREE.Mesh(new THREE.ConeGeometry(52, 18, 20), hillMat);
        hill2.position.set(st.at[0] + 70, 8.5, st.at[1] + 150);
        scene.add(hill2);
      }
    }

    // Buildings.
    this.buildBuildings(layout);

    // Plaza roof + amphitheater + gate.
    for (const st of layout.structures) {
      if (st.type === 'elliptical_canopy') this.buildCanopy(st.at[0], st.at[1], st.rx ?? 78, st.rz ?? 48, st.height ?? 30);
      if (st.type === 'amphitheater') this.buildAmphitheater(st.at[0], st.at[1], st.radius ?? 16);
      if (st.type === 'gate') this.buildGate(st.at[0], st.at[1]);
    }

    // Trees and lamps.
    this.buildNature(layout);
  }

  // ── Buildings ──────────────────────────────────────────────────────────

  private facadeCache = new Map<string, { map: THREE.CanvasTexture; glow: THREE.CanvasTexture; canvas: { map: HTMLCanvasElement; glow: HTMLCanvasElement } }>();

  private getFacade(style: string): { map: THREE.CanvasTexture; glow: THREE.CanvasTexture } {
    let entry = this.facadeCache.get(style);
    if (!entry) {
      const cv = facadeCanvas(style);
      const mk = (c: HTMLCanvasElement) => {
        const t = new THREE.CanvasTexture(c);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.colorSpace = THREE.SRGBColorSpace;
        return t;
      };
      entry = { map: mk(cv.map), glow: mk(cv.glow), canvas: cv };
      this.facadeCache.set(style, entry);
    }
    return entry;
  }

  private facadeMaterial(style: string, repU: number, repV: number): THREE.MeshLambertMaterial {
    const base = this.getFacade(style);
    const map = base.map.clone();
    map.repeat.set(Math.max(1, Math.round(repU)), Math.max(1, Math.round(repV)));
    map.needsUpdate = true;
    const glow = base.glow.clone();
    glow.repeat.set(Math.max(1, Math.round(repU)), Math.max(1, Math.round(repV)));
    glow.needsUpdate = true;
    const mat = new THREE.MeshLambertMaterial({ map, emissive: 0xffc978, emissiveMap: glow, emissiveIntensity: 0 });
    this.facadeMats.push(mat);
    return mat;
  }

  private buildBuildings(layout: Layout): void {
    const group = new THREE.Group();
    for (const b of layout.buildings) {
      const r = footprintRect(b.footprint);
      const s = STYLE[b.style] ?? STYLE.academic;
      const roofMat = new THREE.MeshLambertMaterial({ color: s.roof });
      const matX = this.facadeMaterial(b.style, Math.max(1, r.d / 4), b.floors);
      const matZ = this.facadeMaterial(b.style, Math.max(1, r.w / 4), b.floors);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(r.w, b.height, r.d), [matX, matX, roofMat, roofMat, matZ, matZ]);
      mesh.position.set(r.cx, b.height / 2, r.cz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);

      // Roof slab.
      const slab = new THREE.Mesh(new THREE.BoxGeometry(r.w + 0.7, 0.55, r.d + 0.7), roofMat);
      slab.position.set(r.cx, b.height + 0.27, r.cz);
      slab.castShadow = true;
      group.add(slab);

      // Hero extras.
      if (b.id === 'ganga' || b.id === 'vedavathi') {
        const accent = new THREE.MeshLambertMaterial({ color: s.accent });
        const tank = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 3.4, 12), accent);
        tank.position.set(r.cx, b.height + 2.3, r.cz);
        group.add(tank);
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 9, 6), new THREE.MeshLambertMaterial({ color: 0xd8d8e0 }));
        mast.position.set(r.cx - r.w * 0.25, b.height + 4.8, r.cz - r.d * 0.2);
        group.add(mast);
        const band = new THREE.Mesh(new THREE.BoxGeometry(r.w + 0.9, 1.3, r.d + 0.9), accent);
        band.position.set(r.cx, b.height - 1.2, r.cz);
        group.add(band);
      } else if (b.id === 'xlab') {
        const topMat = new THREE.MeshLambertMaterial({ color: 0xc0694a });
        const tier = new THREE.Mesh(new THREE.BoxGeometry(r.w * 0.86, 2.2, r.d * 0.82), topMat);
        tier.position.set(r.cx, b.height + 1.6, r.cz);
        group.add(tier);
        const tier2 = new THREE.Mesh(new THREE.BoxGeometry(r.w * 0.58, 2.0, r.d * 0.56), topMat);
        tier2.position.set(r.cx, b.height + 3.6, r.cz);
        group.add(tier2);
      } else if (b.id === 'library') {
        const overhang = new THREE.Mesh(new THREE.BoxGeometry(r.w + 8, 0.8, r.d + 8), new THREE.MeshLambertMaterial({ color: 0xb9a98f }));
        overhang.position.set(r.cx, b.height + 0.9, r.cz);
        overhang.castShadow = true;
        group.add(overhang);
        for (const ox of [-r.w * 0.38, -r.w * 0.13, r.w * 0.13, r.w * 0.38]) {
          const col = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, b.height, 10), new THREE.MeshLambertMaterial({ color: 0xf3ead9 }));
          col.position.set(r.cx + ox, b.height / 2, r.z0 - 3.2);
          col.castShadow = true;
          group.add(col);
        }
      } else if (b.id === 'admin') {
        const portico = new THREE.Mesh(new THREE.BoxGeometry(r.w * 0.46, 1.1, 5.5), new THREE.MeshLambertMaterial({ color: 0xc9a25a }));
        portico.position.set(r.cx, 5.4, r.z0 - 2.4);
        portico.castShadow = true;
        group.add(portico);
        for (const ox of [-r.w * 0.2, r.w * 0.2]) {
          const col = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 5, 10), new THREE.MeshLambertMaterial({ color: 0xf3ead9 }));
          col.position.set(r.cx + ox, 2.5, r.z0 - 4.2);
          group.add(col);
        }
      } else if (b.id === 'food_court') {
        const awning = new THREE.Mesh(new THREE.BoxGeometry(r.w + 2, 0.35, 4.2), new THREE.MeshLambertMaterial({ color: 0xff2e88 }));
        awning.position.set(r.cx, 4.4, r.z0 - 1.6);
        awning.rotation.x = 0.16;
        awning.castShadow = true;
        group.add(awning);
        // Roof sign.
        const roofSign = makeSign('FOOD COURT', '#ff2e88', '#fff4e6', 16);
        roofSign.position.set(r.cx, b.height + 2.6, r.z0 + 0.4);
        roofSign.rotation.y = Math.PI;
        group.add(roofSign);
      }

      // Entrance sign.
      const sign = makeSign(b.name, s.accent, '#fff7ea', Math.min(r.w * 0.72, 13));
      const ent = b.entrance;
      const nearNorth = Math.abs(ent[1] - r.z0) < 4;
      const nearSouth = Math.abs(ent[1] - r.z1) < 4;
      const nearWest = Math.abs(ent[0] - r.x0) < 4;
      const nearEast = Math.abs(ent[0] - r.x1) < 4;
      const signY = Math.min(b.height - 1.2, Math.max(3.4, b.height * 0.62));
      if (nearNorth) {
        sign.position.set(ent[0], signY, r.z0 - 0.35);
        sign.rotation.y = Math.PI;
      } else if (nearSouth) {
        sign.position.set(ent[0], signY, r.z1 + 0.35);
      } else if (nearWest) {
        sign.position.set(r.x0 - 0.35, signY, ent[1]);
        sign.rotation.y = -Math.PI / 2;
      } else if (nearEast) {
        sign.position.set(r.x1 + 0.35, signY, ent[1]);
        sign.rotation.y = Math.PI / 2;
      } else {
        sign.position.set(ent[0], signY, r.z0 - 0.35);
        sign.rotation.y = Math.PI;
      }
      group.add(sign);

      // Door canopy.
      const door = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.25, 2.2), new THREE.MeshLambertMaterial({ color: 0x3a2a4a }));
      const dx = ent[0] - r.cx;
      const dz = ent[1] - r.cz;
      if (nearNorth) door.position.set(ent[0], 2.9, r.z0 - 1.0);
      else if (nearSouth) door.position.set(ent[0], 2.9, r.z1 + 1.0);
      else if (nearWest) {
        door.position.set(r.x0 - 1.0, 2.9, ent[1]);
        door.rotation.y = Math.PI / 2;
      } else if (nearEast) {
        door.position.set(r.x1 + 1.0, 2.9, ent[1]);
        door.rotation.y = Math.PI / 2;
      } else door.position.set(ent[0], 2.9, r.z0 - 1.0);
      void dx;
      void dz;
      group.add(door);
    }
    this.scene.add(group);
  }

  private buildCanopy(cx: number, cz: number, rx: number, rz: number, height: number): void {
    const g = new THREE.Group();
    const fabric = new THREE.MeshLambertMaterial({ color: 0xf7f2e8, side: THREE.DoubleSide, emissive: 0x3a2a48, emissiveIntensity: 0.25 });
    const roof = new THREE.Mesh(new THREE.CircleGeometry(1, 56), fabric);
    roof.rotation.x = -Math.PI / 2;
    roof.scale.set(rx, rz, 1);
    roof.position.set(cx, height, cz);
    roof.castShadow = true;
    g.add(roof);
    const hole = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshBasicMaterial({ color: 0x1c2a4a, side: THREE.DoubleSide }));
    hole.rotation.x = -Math.PI / 2;
    hole.scale.set(rx * 0.3, rz * 0.3, 1);
    hole.position.set(cx, height + 0.25, cz);
    g.add(hole);
    const upper = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.68, 48), new THREE.MeshLambertMaterial({ color: 0xfff6ec, side: THREE.DoubleSide }));
    upper.rotation.x = -Math.PI / 2;
    upper.scale.set(rx, rz, 1);
    upper.position.set(cx, height + 3.2, cz);
    g.add(upper);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.016, 6, 72), new THREE.MeshLambertMaterial({ color: 0xd8d2c8 }));
    rim.rotation.x = -Math.PI / 2;
    rim.scale.set(rx, rz, 30);
    rim.position.set(cx, height, cz);
    g.add(rim);
    const colMat = new THREE.MeshLambertMaterial({ color: 0xf1ebe0 });
    for (const col of canopyColumns({ id: 'roof', type: 'elliptical_canopy', at: [cx, cz], rx, rz, height, columns: 8 })) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.95, height, 10), colMat);
      c.position.set(col.x, height / 2, col.z);
      c.castShadow = true;
      g.add(c);
    }
    // Inner ring columns.
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, height + 3, 8), colMat);
      c.position.set(cx + Math.cos(a) * rx * 0.3, (height + 3) / 2, cz + Math.sin(a) * rz * 0.3);
      g.add(c);
    }
    this.scene.add(g);
  }

  private buildAmphitheater(cx: number, cz: number, radius: number): void {
    const g = new THREE.Group();
    const mats = [new THREE.MeshLambertMaterial({ color: 0xd9b98a }), new THREE.MeshLambertMaterial({ color: 0xc39b6c })];
    for (let i = 0; i < 4; i++) {
      const inner = 4 + i * ((radius - 4) / 4.5);
      const outer = inner + (radius - 4) / 4.2;
      const ring = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 32, 1, -Math.PI * 0.52, Math.PI * 1.04), mats[i % 2]);
      ring.rotation.x = -Math.PI / 2;
      ring.rotation.z = -Math.PI / 2;
      ring.position.set(cx, 0.12 + i * 0.04, cz);
      ring.receiveShadow = true;
      g.add(ring);
    }
    const stage = new THREE.Mesh(new THREE.CircleGeometry(4, 24), new THREE.MeshLambertMaterial({ color: 0x9a5a6a }));
    stage.rotation.x = -Math.PI / 2;
    stage.position.set(cx, 0.2, cz);
    g.add(stage);
    this.scene.add(g);
  }

  private buildGate(cx: number, cz: number): void {
    const g = new THREE.Group();
    const mat = new THREE.MeshLambertMaterial({ color: 0x4a2a5a });
    const gold = new THREE.MeshLambertMaterial({ color: 0xffd166, emissive: 0x6a4a00, emissiveIntensity: 0.3 });
    for (const dz of [-6.5, 6.5]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.6, 8, 1.6), mat);
      pillar.position.set(cx, 4, cz + dz);
      pillar.castShadow = true;
      g.add(pillar);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(2, 1.5, 15.5), mat);
    beam.position.set(cx, 8.4, cz);
    beam.castShadow = true;
    g.add(beam);
    const sign = makeSign('GATE 3', '#ff2e88', '#fff4e6', 11);
    sign.position.set(cx - 1.1, 8.4, cz);
    sign.rotation.y = -Math.PI / 2;
    g.add(sign);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), gold);
    lamp.position.set(cx, 9.6, cz);
    g.add(lamp);
    this.scene.add(g);
  }

  private buildNature(layout: Layout): void {
    const rnd = mulberry32(2027);
    const [minX, minZ, maxX, maxZ] = layout.bounds;
    const lake = layout.structures.find((s) => s.type === 'lake');
    const gatePts: [number, number][] = [];
    // Along paths.
    for (const p of layout.paths) {
      for (let i = 0; i < p.points.length; i++) {
        const a = p.points[i];
        const b = p.points[(i + 1) % p.points.length];
        if (!p.closed && i === p.points.length - 1) break;
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const nx = -(b[1] - a[1]) / len;
        const nz = (b[0] - a[0]) / len;
        for (let d = 8; d < len; d += 16) {
          const side = rnd() > 0.5 ? 1 : -1;
          const off = 2.6 + rnd() * 1.4;
          const x = a[0] + ((b[0] - a[0]) * d) / len + nx * off * side;
          const z = a[1] + ((b[1] - a[1]) * d) / len + nz * off * side;
          if (!this.treeBlocked(layout, x, z, lake)) gatePts.push([x, z]);
        }
      }
    }
    // Along roads (sparser).
    for (const r of layout.roads) {
      for (let i = 0; i < r.points.length - 1; i++) {
        const a = r.points[i];
        const b = r.points[i + 1];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const nx = -(b[1] - a[1]) / len;
        const nz = (b[0] - a[0]) / len;
        for (let d = 12; d < len; d += 34) {
          const side = (Math.floor(d / 34) + i) % 2 === 0 ? 1 : -1;
          const off = r.width / 2 + 3.2 + rnd() * 1.6;
          const x = a[0] + ((b[0] - a[0]) * d) / len + nx * off * side;
          const z = a[1] + ((b[1] - a[1]) * d) / len + nz * off * side;
          if (!this.treeBlocked(layout, x, z, lake)) gatePts.push([x, z]);
        }
      }
    }
    // Random scatter on open grass.
    for (let i = 0; i < 260 && gatePts.length < 300; i++) {
      const x = minX + 25 + rnd() * (maxX - minX - 50);
      const z = minZ + 25 + rnd() * (maxZ - minZ - 50);
      const inPlaza = (x * x) / (98 * 98) + (z * z) / (66 * 66) < 1;
      const inField = x > 106 && x < 254 && z > -286 && z < -158;
      const inHostelYard = x > 6 && x < 324 && z > 160 && z < 214;
      if (inPlaza || inField || inHostelYard) continue;
      if (!this.treeBlocked(layout, x, z, lake)) gatePts.push([x, z]);
    }

    const count = gatePts.length;
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 3.6, 6);
    trunkGeo.translate(0, 1.8, 0);
    const crownGeo = new THREE.ConeGeometry(2.9, 4.6, 7);
    crownGeo.translate(0, 5.2, 0);
    const crown2Geo = new THREE.ConeGeometry(2.0, 3.4, 7);
    crown2Geo.translate(0, 7.6, 0);
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x7a5230 });
    const crownMat = new THREE.MeshLambertMaterial({ color: 0x4f9a4a, flatShading: true });
    const crown2Mat = new THREE.MeshLambertMaterial({ color: 0x66b45c, flatShading: true });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, count);
    const crowns2 = new THREE.InstancedMesh(crown2Geo, crown2Mat, count);
    trunks.castShadow = true;
    crowns.castShadow = true;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    gatePts.forEach((p, i) => {
      const sc = 0.8 + rnd() * 0.55;
      q.setFromAxisAngle(up, rnd() * Math.PI * 2);
      m.compose(new THREE.Vector3(p[0], 0, p[1]), q, new THREE.Vector3(sc, sc * (0.9 + rnd() * 0.3), sc));
      trunks.setMatrixAt(i, m);
      crowns.setMatrixAt(i, m);
      crowns2.setMatrixAt(i, m);
      col.setHSL(0.28 + rnd() * 0.06, 0.42 + rnd() * 0.12, 0.36 + rnd() * 0.08);
      crowns.setColorAt(i, col);
      crowns2.setColorAt(i, col.clone().offsetHSL(0, 0, 0.06));
    });
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    crowns2.instanceMatrix.needsUpdate = true;
    this.scene.add(trunks, crowns, crowns2);

    // Street lights along the roads.
    const lampPos: [number, number][] = [];
    for (const r of layout.roads) {
      for (let i = 0; i < r.points.length - 1; i++) {
        const a = r.points[i];
        const b = r.points[i + 1];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const nx = -(b[1] - a[1]) / len;
        const nz = (b[0] - a[0]) / len;
        for (let d = 16; d < len; d += 44) {
          const side = Math.floor(d / 44) % 2 === 0 ? 1 : -1;
          const off = r.width / 2 + 1.2;
          lampPos.push([a[0] + ((b[0] - a[0]) * d) / len + nx * off * side, a[1] + ((b[1] - a[1]) * d) / len + nz * off * side]);
        }
      }
    }
    const poleGeo = new THREE.CylinderGeometry(0.1, 0.14, 6.4, 6);
    poleGeo.translate(0, 3.2, 0);
    const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshLambertMaterial({ color: 0x3a3550 }), lampPos.length);
    const bulbGeo = new THREE.SphereGeometry(0.34, 8, 6);
    const bulbs = new THREE.InstancedMesh(bulbGeo, new THREE.MeshBasicMaterial({ color: 0xffe6a8 }), lampPos.length);
    lampPos.forEach((p, i) => {
      m.makeTranslation(p[0], 0, p[1]);
      poles.setMatrixAt(i, m);
      m.makeTranslation(p[0], 6.6, p[1]);
      bulbs.setMatrixAt(i, m);
    });
    this.scene.add(poles, bulbs);
  }

  private treeBlocked(layout: Layout, x: number, z: number, lake: { at: [number, number]; rx?: number; rz?: number } | undefined): boolean {
    const [minX, minZ, maxX, maxZ] = layout.bounds;
    if (x < minX + 4 || x > maxX - 4 || z < minZ + 4 || z > maxZ - 4) return true;
    for (const b of layout.buildings) {
      const r = footprintRect(b.footprint);
      if (x > r.x0 - 3 && x < r.x1 + 3 && z > r.z0 - 3 && z < r.z1 + 3) return true;
    }
    for (const r of layout.roads) {
      for (let i = 0; i < r.points.length - 1; i++) {
        const a = r.points[i];
        const b = r.points[i + 1];
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const l2 = dx * dx + dz * dz;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)) : 0;
        const d = Math.hypot(x - (a[0] + dx * t), z - (a[1] + dz * t));
        if (d < r.width / 2 + 1.6) return true;
      }
    }
    for (const st of layout.structures) {
      if (st.type === 'elliptical_canopy') {
        const e = ((x - st.at[0]) ** 2) / ((st.rx ?? 78) ** 2) + ((z - st.at[1]) ** 2) / ((st.rz ?? 48) ** 2);
        if (e < 1.02) return true;
      }
      if (st.type === 'hill' && Math.hypot(x - st.at[0], z - st.at[1]) < (st.radius ?? 110) * 0.93) return true;
    }
    if (lake && ((x - lake.at[0]) / ((lake.rx ?? 42) + 6)) ** 2 + ((z - lake.at[1]) / ((lake.rz ?? 28) + 6)) ** 2 < 1) return true;
    return false;
  }

  // ── Per-frame update: sky palette, sun, fog, emissive windows ──────────

  update(clock: number, focusX: number, focusZ: number): void {
    const pal = paletteAt(clock, this.pal);
    sunDirectionAt(clock, this.sunDir);
    this.skyMat.uniforms.uTop.value.setHex(pal.top);
    this.skyMat.uniforms.uHorizon.value.setHex(pal.horizon);
    this.skyMat.uniforms.uSunColor.value.setHex(pal.sun);
    (this.skyMat.uniforms.uSunDir.value as THREE.Vector3).copy(this.sunDir);

    this.sun.color.setHex(pal.sun);
    this.sun.intensity = pal.sunI;
    this.hemi.color.setHex(pal.hemiSky);
    this.hemi.groundColor.setHex(pal.hemiGround);
    this.hemi.intensity = pal.hemiI;
    this.sun.position.set(focusX + this.sunDir.x * 180, this.sunDir.y * 190, focusZ + this.sunDir.z * 180);
    this.sun.target.position.set(focusX, 0, focusZ);

    const fog = this.scene.fog as THREE.Fog;
    fog.color.setHex(pal.fog);
    fog.near = 190 - pal.night * 40;
    fog.far = 560 - pal.night * 140;
    this.scene.background = this.skyCol.setHex(pal.horizon);
    (this.stars.material as THREE.PointsMaterial).opacity = pal.night;
    this.stars.rotation.y = clock * 0.0002;
    for (const mat of this.facadeMats) mat.emissiveIntensity = pal.night * 1.05;
  }

  setShadows(enabled: boolean): void {
    this.sun.castShadow = enabled;
  }
}
