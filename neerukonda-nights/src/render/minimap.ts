// 2D map drawing: a static campus base map (1 px = 1 m), the rotating minimap
// and the full map screen. Drawn with a plain 2D canvas, no Three.js.

import type { Layout } from '../core/layout';
import { footprintRect, poiById } from '../core/layout';
import { availableMissionFor, nextMission } from '../core/missions';
import type { Simulation } from '../core/simulation';

const SERVICE_COLORS: Record<string, string> = {
  save: '#57e28d',
  food: '#57e28d',
  mission: '#ffd166',
  shop_stationery: '#19c2c2',
  pharmacy: '#19c2c2',
  laundry: '#19c2c2',
  repair: '#19c2c2',
};

export class MapRenderer {
  private layout: Layout;
  private base: HTMLCanvasElement;
  private size: number;

  constructor(layout: Layout) {
    this.layout = layout;
    const [minX, minZ, maxX, maxZ] = layout.bounds;
    this.size = Math.round(maxX - minX);
    this.base = this.buildBase();
    void minX;
    void minZ;
    void maxZ;
  }

  private px(x: number): number {
    return x - this.layout.bounds[0];
  }
  private pz(z: number): number {
    return z - this.layout.bounds[1];
  }

  private buildBase(): HTMLCanvasElement {
    const layout = this.layout;
    const c = document.createElement('canvas');
    c.width = c.height = this.size;
    const g = c.getContext('2d')!;
    const S = this.size / (layout.bounds[2] - layout.bounds[0]);
    const poly = (pts: [number, number][]) => {
      g.beginPath();
      pts.forEach((p, i) => (i === 0 ? g.moveTo(this.px(p[0]), this.pz(p[1])) : g.lineTo(this.px(p[0]), this.pz(p[1]))));
      g.closePath();
    };
    g.fillStyle = '#33543b';
    g.fillRect(0, 0, this.size, this.size);

    for (const z of layout.zones) {
      if (['admin_hill', 'xlab_zone', 'library_square', 'hatchlab_zone', 'food_court', 'hostel_valley'].includes(z.id)) {
        poly(z.polygon);
        g.fillStyle = z.id === 'hostel_valley' ? 'rgba(160,150,120,0.25)' : 'rgba(190,170,130,0.4)';
        g.fill();
      }
    }
    // Plaza.
    g.fillStyle = '#d9bd8c';
    g.beginPath();
    g.ellipse(this.px(0), this.pz(0), 86 * S, 56 * S, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#f2ddb8';
    g.lineWidth = 3 * S;
    g.beginPath();
    g.ellipse(this.px(0), this.pz(0), 70 * S, 43 * S, 0, 0, Math.PI * 2);
    g.stroke();

    // Sports ground.
    g.fillStyle = '#3f6e44';
    g.fillRect(this.px(112), this.pz(-280), 136 * S, 116 * S);
    g.strokeStyle = '#c9683f';
    g.lineWidth = 5 * S;
    g.beginPath();
    g.ellipse(this.px(180), this.pz(-228), 54 * S, 38 * S, 0, 0, Math.PI * 2);
    g.stroke();

    // Hill + lake.
    for (const st of layout.structures) {
      if (st.type === 'hill') {
        const cx = this.px(st.at[0]);
        const cz = this.pz(st.at[1]);
        g.fillStyle = '#2c4a30';
        g.beginPath();
        g.arc(cx, cz, (st.radius ?? 110) * 0.9 * S, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = 'rgba(160,200,150,0.35)';
        g.lineWidth = 2;
        for (const r of [0.3, 0.55, 0.8]) {
          g.beginPath();
          g.arc(cx, cz, (st.radius ?? 110) * r * S, 0, Math.PI * 2);
          g.stroke();
        }
        g.fillStyle = 'rgba(220,240,210,0.6)';
        g.font = '700 11px "Barlow Condensed", sans-serif';
        g.textAlign = 'center';
        g.fillText('NEERUKONDA HILL', cx, cz + 4);
      }
    }
    for (const st of layout.structures) {
      if (st.type === 'lake') {
        g.fillStyle = '#3e8fd0';
        g.beginPath();
        g.ellipse(this.px(st.at[0]), this.pz(st.at[1]), (st.rx ?? 42) * S, (st.rz ?? 28) * S, 0, 0, Math.PI * 2);
        g.fill();
      }
    }

    // Roads.
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const r of layout.roads) {
      g.beginPath();
      r.points.forEach((p, i) => (i === 0 ? g.moveTo(this.px(p[0]), this.pz(p[1])) : g.lineTo(this.px(p[0]), this.pz(p[1]))));
      g.strokeStyle = '#e3dccb';
      g.lineWidth = r.width * 0.72 * S;
      g.stroke();
      g.strokeStyle = 'rgba(60,55,80,0.35)';
      g.setLineDash([4 * S, 4 * S]);
      g.lineWidth = 1;
      g.stroke();
      g.setLineDash([]);
    }
    // Paths.
    for (const p of layout.paths) {
      g.beginPath();
      p.points.forEach((pt, i) => (i === 0 ? g.moveTo(this.px(pt[0]), this.pz(pt[1])) : g.lineTo(this.px(pt[0]), this.pz(pt[1]))));
      if (p.closed) g.closePath();
      g.strokeStyle = '#c2ab84';
      g.lineWidth = Math.max(1.4, p.width * 0.7 * S);
      g.stroke();
    }

    // Buildings.
    const special: Record<string, string> = {
      food_court: '#ff7aa8',
      xerox_kiosk: '#ff9ac0',
      stationery_kiosk: '#ff9ac0',
      pharmacy_kiosk: '#ff9ac0',
      laundry_kiosk: '#ff9ac0',
      admin: '#ffd166',
      library: '#b48be0',
      xlab: '#66d6d6',
      ganga: '#ff9a6b',
      vedavathi: '#ff9a6b',
    };
    for (const b of layout.buildings) {
      const r = footprintRect(b.footprint);
      g.fillStyle = special[b.id] ?? '#f1e6d2';
      g.strokeStyle = '#1c1430';
      g.lineWidth = 1.2;
      g.beginPath();
      g.roundRect(this.px(r.x0), this.pz(r.z0), r.w, r.d, 2.5);
      g.fill();
      g.stroke();
    }

    // Labels: buildings and places (readable on the full map).
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const labels: [string, number, number][] = [
      ['CENTRAL PLAZA', 0, 0],
      ['SPORTS GROUND', 180, -228],
      ['HOSTEL VALLEY', 160, 152],
      ['GATE 3', 380, 60],
      ['ACADEMIC ROW', -50, -128],
      ['FOOD COURT', 160, 6],
      ['X-LAB', -165, -248],
      ['LIBRARY', -140, 50],
      ['ADMIN', 175, -98],
      ['HATCHLAB', -65, -258],
    ];
    for (const [text, x, z] of labels) {
      g.font = '800 12px "Barlow Condensed", sans-serif';
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(16,10,30,0.85)';
      g.strokeText(text, this.px(x), this.pz(z));
      g.fillStyle = '#ffe9a8';
      g.fillText(text, this.px(x), this.pz(z));
    }
    g.font = '700 9px "Barlow Condensed", sans-serif';
    for (const b of layout.buildings) {
      if (['food_court', 'ganga', 'vedavathi', 'admin', 'library', 'xlab', 'jc_bose', 'homi_bhabha', 'cv_raman', 'sr_block', 'krishna', 'godavari', 'yamuna', 'sports_store'].includes(b.id)) {
        const r = footprintRect(b.footprint);
        g.lineWidth = 2.6;
        g.strokeStyle = 'rgba(16,10,30,0.8)';
        g.strokeText(b.name.toUpperCase(), this.px(r.cx), this.pz(r.cz));
        g.fillStyle = '#1c1430';
        g.fillText(b.name.toUpperCase(), this.px(r.cx), this.pz(r.cz));
      }
    }
    // Service POIs.
    g.font = '700 9px "Barlow Condensed", sans-serif';
    for (const poi of layout.pois) {
      const col = SERVICE_COLORS[poi.kind];
      if (!col) continue;
      g.fillStyle = col;
      g.strokeStyle = '#120a22';
      g.lineWidth = 1.2;
      g.beginPath();
      g.arc(this.px(poi.at[0]), this.pz(poi.at[1]), 3.4, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    return c;
  }

  /** Rotating minimap. `camYaw` is the camera heading (map rotates so the view is up). */
  drawMinimap(canvas: HTMLCanvasElement, sim: Simulation, camYaw: number): void {
    const g = canvas.getContext('2d')!;
    const W = canvas.width;
    const H = canvas.height;
    const c = W / 2;
    const R = c - 2;
    const k = 1.18; // px per metre
    const halfWorld = R / k;
    g.save();
    g.clearRect(0, 0, W, H);
    g.beginPath();
    g.arc(c, c, R, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = '#274333';
    g.fillRect(0, 0, W, H);
    const theta = camYaw + Math.PI;
    g.translate(c, c);
    g.rotate(theta);
    const bx = this.px(sim.player.x) - halfWorld;
    const bz = this.pz(sim.player.z) - halfWorld;
    g.imageSmoothingEnabled = true;
    g.drawImage(this.base, bx, bz, halfWorld * 2, halfWorld * 2, -R, -R, R * 2, R * 2);
    g.restore();

    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const toScreen = (wx: number, wz: number): { x: number; y: number; d: number } => {
      const dx = wx - sim.player.x;
      const dz = wz - sim.player.z;
      return { x: c + (cosT * dx - sinT * dz) * k, y: c + (sinT * dx + cosT * dz) * k, d: Math.hypot(dx, dz) };
    };
    const blip = (wx: number, wz: number, color: string, size: number, ring = false, clampEdge = false): void => {
      const p = toScreen(wx, wz);
      let x = p.x;
      let y = p.y;
      const vx = x - c;
      const vy = y - c;
      const dd = Math.hypot(vx, vy);
      if (dd > R - 9) {
        if (!clampEdge) return;
        x = c + (vx / dd) * (R - 9);
        y = c + (vy / dd) * (R - 9);
      }
      g.save();
      g.translate(x, y);
      g.rotate(-theta);
      g.fillStyle = color;
      g.strokeStyle = '#120a22';
      g.lineWidth = 2;
      g.beginPath();
      if (ring) {
        g.moveTo(0, -size);
        g.lineTo(size, 0);
        g.lineTo(0, size);
        g.lineTo(-size, 0);
        g.closePath();
      } else {
        g.arc(0, 0, size, 0, Math.PI * 2);
      }
      g.fill();
      g.stroke();
      g.restore();
    };

    // Service POIs.
    for (const poi of this.layout.pois) {
      const col = SERVICE_COLORS[poi.kind];
      if (!col) continue;
      if (poi.kind === 'mission') {
        const giver = nextMission(sim.completedMissions)?.giver;
        if (giver === (poi.npc ?? poi.id) && !sim.mission) blip(poi.at[0], poi.at[1], '#ffd166', 5, true, true);
      } else {
        blip(poi.at[0], poi.at[1], col, 3.4, false, false);
      }
    }
    // Guards.
    if (sim.wanted.stars > 0) {
      for (const gd of sim.guards) {
        if (gd.mode === 'down') continue;
        blip(gd.x, gd.z, '#ff5a5a', 4, false, true);
      }
    }
    // Collectibles nearby.
    for (const col of sim.collectibles) {
      if (sim.collected.has(col.id)) continue;
      if (Math.abs(col.x - sim.player.x) > 55 || Math.abs(col.z - sim.player.z) > 55) continue;
      blip(col.x, col.z, '#ffffff', 1.9, false, false);
    }
    // Mission target (clamped to the rim).
    const info = sim.missionInfo;
    if (info && info.hasTarget) blip(info.x, info.z, '#ffd166', 6, true, true);

    // North marker.
    const nx = c + sinT * (R - 11);
    const ny = c - cosT * (R - 11);
    g.fillStyle = '#ffd166';
    g.font = '800 13px "Barlow Condensed", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.strokeStyle = '#120a22';
    g.lineWidth = 3;
    g.strokeText('N', nx, ny);
    g.fillText('N', nx, ny);

    // Player arrow: always points up.
    g.save();
    g.translate(c, c);
    g.fillStyle = '#ffffff';
    g.strokeStyle = '#120a22';
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(0, -10);
    g.lineTo(7, 8);
    g.lineTo(0, 4);
    g.lineTo(-7, 8);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
  }

  /** Full campus map (static, north up). */
  drawFullMap(canvas: HTMLCanvasElement, sim: Simulation): void {
    const g = canvas.getContext('2d')!;
    const W = canvas.width;
    const H = canvas.height;
    g.clearRect(0, 0, W, H);
    g.drawImage(this.base, 0, 0, W, H);
    const sx = W / this.size;
    const sy = H / this.size;
    const dot = (wx: number, wz: number, color: string, r: number, ring = false): void => {
      const x = this.px(wx) * sx;
      const y = this.pz(wz) * sy;
      g.fillStyle = color;
      g.strokeStyle = '#120a22';
      g.lineWidth = 2.5;
      g.beginPath();
      if (ring) {
        g.moveTo(x, y - r * 1.3);
        g.lineTo(x + r * 1.3, y);
        g.lineTo(x, y + r * 1.3);
        g.lineTo(x - r * 1.3, y);
        g.closePath();
      } else {
        g.arc(x, y, r, 0, Math.PI * 2);
      }
      g.fill();
      g.stroke();
    };
    for (const col of sim.collectibles) {
      if (sim.collected.has(col.id)) continue;
      dot(col.x, col.z, 'rgba(255,255,255,0.85)', 2.4);
    }
    for (const poi of this.layout.pois) {
      const col = SERVICE_COLORS[poi.kind];
      if (!col) continue;
      if (poi.kind === 'mission') {
        const giver = nextMission(sim.completedMissions)?.giver;
        if (giver === (poi.npc ?? poi.id) && !sim.mission) dot(poi.at[0], poi.at[1], '#ffd166', 6, true);
      } else dot(poi.at[0], poi.at[1], col, 4.5);
    }
    if (sim.wanted.stars > 0) for (const gd of sim.guards) if (gd.mode !== 'down') dot(gd.x, gd.z, '#ff5a5a', 5);
    const info = sim.missionInfo;
    if (info && info.hasTarget) {
      dot(info.x, info.z, '#ffd166', 8, true);
      g.font = '800 16px "Barlow Condensed", sans-serif';
      g.textAlign = 'center';
      g.lineWidth = 4;
      g.strokeStyle = '#120a22';
      g.fillStyle = '#ffd166';
      const tx = this.px(info.x) * sx;
      const ty = this.pz(info.z) * sy - 20;
      g.strokeText(info.title.toUpperCase(), tx, ty);
      g.fillText(info.title.toUpperCase(), tx, ty);
    }
    // Player arrow.
    const px = this.px(sim.player.x) * sx;
    const py = this.pz(sim.player.z) * sy;
    const yaw = sim.player.yaw;
    g.save();
    g.translate(px, py);
    g.rotate(-yaw);
    g.fillStyle = '#ffffff';
    g.strokeStyle = '#120a22';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, -13);
    g.lineTo(9, 10);
    g.lineTo(0, 5);
    g.lineTo(-9, 10);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
    void availableMissionFor;
    void poiById;
  }
}
