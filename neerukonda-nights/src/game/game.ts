// Game orchestration: modes (title / playing / paused / map / modal), input → fixed
// simulation steps, camera, event handling, saving, and syncing the renderer + audio + UI.

import { Stage, type CameraState } from '../render/scene';
import { MapRenderer } from '../render/minimap';
import { AudioEngine } from '../audio/audio';
import { Input } from './input';
import { Ui } from '../ui/ui';
import { Simulation, type SimEvent } from '../core/simulation';
import { clamp, dist, emptyInput, wrapAngle } from '../core/math';
import { campusLayout, zoneAt, type Layout } from '../core/layout';
import { ITEMS, PLAYER, SAVE_KEY } from '../core/config';
import { MISSIONS } from '../core/missions';
import { parseSave, serializeSave } from '../core/save';
import { boxesNear } from '../core/collision';

const STEP = 1 / 60;
const AUTOSAVE_SEC = 45;

type Mode = 'title' | 'playing' | 'paused' | 'map' | 'modal';

export class Game {
  readonly layout: Layout;
  private stage: Stage;
  private map: MapRenderer;
  private ui: Ui;
  private input: Input;
  private audio: AudioEngine;

  private titleSim: Simulation;
  private sim: Simulation | null = null;
  private state: Mode = 'title';

  private camYaw = 0.8;
  private camPitch = 0.3;
  private camDistCur = 6.4;
  private lastCam: CameraState = { x: 130, y: 44, z: 110, tx: 0, ty: 10, tz: 0, fov: 55 };
  private mouseIdle = 99;

  private acc = 0;
  private last = 0;
  private time = 0;
  private autosaveT = 0;

  private minimapCanvas: HTMLCanvasElement;
  private mapCanvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.layout = campusLayout;
    this.stage = new Stage(canvas, this.layout);
    this.map = new MapRenderer(this.layout);
    this.ui = new Ui();
    this.input = new Input(canvas);
    this.audio = new AudioEngine();
    this.minimapCanvas = document.getElementById('minimap') as HTMLCanvasElement;
    this.mapCanvas = document.getElementById('map-canvas') as HTMLCanvasElement;

    // Living backdrop for the title screen: sunset over campus.
    this.titleSim = new Simulation(this.layout, { seed: 7 });
    this.titleSim.clock = 17.85 * 60;

    this.input.onLockClick = () => {
      if (this.state === 'playing') this.input.requestLock();
    };
    this.ui.onNewGame = () => this.newGame();
    this.ui.onContinue = () => this.continueGame();
    this.ui.onResume = () => this.resume();
    this.ui.onQuit = () => this.quitToTitle();

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  start(): void {
    const save = parseSave(this.readSave());
    this.ui.showTitle(save !== null);
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  private resize(): void {
    this.stage.resize(window.innerWidth, window.innerHeight);
  }

  // ── Save helpers ────────────────────────────────────────────────────────

  private readSave(): string | null {
    try {
      return window.localStorage.getItem(SAVE_KEY);
    } catch {
      return null;
    }
  }

  private saveNow(): void {
    if (!this.sim) return;
    try {
      window.localStorage.setItem(SAVE_KEY, serializeSave(this.sim.toSave()));
    } catch {
      this.ui.toast('Could not save (storage is blocked).', 'bad');
    }
  }

  // ── Mode changes ────────────────────────────────────────────────────────

  private newGame(): void {
    this.audio.ensure();
    this.sim = new Simulation(this.layout, { seed: 20261221 });
    this.beginPlay();
    this.ui.banner('Welcome Back, Bunny', 'ACT 1 · THE SEMESTER BEGINS', 3);
    this.ui.queueDialog('Bunny', 'Back on campus. One semester to clear my name. First, I need money.');
    this.ui.queueDialog('Xerox Anna', 'Bunny! Over here, at the Xerox shop past the Central Plaza. I have a parcel for you.');
  }

  private continueGame(): void {
    this.audio.ensure();
    const save = parseSave(this.readSave());
    if (!save) {
      this.newGame();
      return;
    }
    this.sim = new Simulation(this.layout, { seed: 20261221, save });
    this.beginPlay();
    this.ui.banner('Welcome Back', 'CONTINUING YOUR SEMESTER', 2.4);
  }

  private beginPlay(): void {
    const sim = this.sim;
    if (!sim) return;
    this.state = 'playing';
    this.ui.hideTitle();
    this.ui.showPause(false);
    this.ui.showMap(false);
    this.ui.hideModal();
    this.ui.clearDialogs();
    this.camYaw = sim.player.yaw;
    this.camPitch = 0.3;
    this.camDistCur = 6.4;
    this.mouseIdle = 99;
    this.acc = 0;
    this.autosaveT = 0;
    this.input.requestLock();
  }

  private pause(): void {
    if (this.state !== 'playing' || !this.sim) return;
    this.state = 'paused';
    this.input.exitLock();
    const sim = this.sim;
    const zone = zoneAt(this.layout, sim.player.x, sim.player.z);
    this.ui.showPause(true, {
      zone: zone?.name ?? 'Campus',
      money: sim.money,
      clock: sim.clock,
      done: sim.completedMissions.length,
      total: MISSIONS.length,
      detentions: sim.stats.detentions,
      collectibles: sim.collectibles.filter((c) => sim.collected.has(c.id)).length,
    });
    this.audio.setRadio(0, false, false);
    this.audio.setEngine(false, 0, 0, false, this.time);
  }

  private resume(): void {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.ui.showPause(false);
    this.input.requestLock();
  }

  private quitToTitle(): void {
    if (this.sim && this.state !== 'title') this.saveNow();
    this.state = 'title';
    this.input.exitLock();
    this.ui.showPause(false);
    this.ui.showMap(false);
    this.ui.hideModal();
    this.ui.clearDialogs();
    this.audio.setRadio(0, false, false);
    this.audio.setEngine(false, 0, 0, false, this.time);
    this.ui.showTitle(parseSave(this.readSave()) !== null || this.sim !== null);
  }

  private toggleMap(): void {
    if (this.state === 'playing' && this.sim) {
      this.state = 'map';
      this.input.exitLock();
      this.ui.showMap(true);
      this.map.drawFullMap(this.mapCanvas, this.sim);
      this.audio.setRadio(0, false, false);
      this.audio.setEngine(false, 0, 0, false, this.time);
    } else if (this.state === 'map') {
      this.state = 'playing';
      this.ui.showMap(false);
      this.input.requestLock();
    }
  }

  private openModal(kicker: string, title: string, body: string, actions: { label: string; kind?: 'primary' | 'ghost'; onClick: () => void }[]): void {
    if (this.state === 'playing') this.state = 'modal';
    this.acc = 0;
    this.input.exitLock();
    this.audio.setRadio(0, false, false);
    this.audio.setEngine(false, 0, 0, false, this.time);
    this.ui.showModal(
      kicker,
      title,
      body,
      actions.map((a) => ({
        label: a.label,
        kind: a.kind,
        onClick: () => {
          this.ui.hideModal();
          a.onClick();
        },
      })),
    );
  }

  private backToPlay(): void {
    this.state = 'playing';
    this.input.requestLock();
  }

  private openMissionFailed(title: string, reason: string): void {
    this.openModal('MISSION FAILED', title, reason, [
      {
        label: 'RETRY',
        kind: 'primary',
        onClick: () => {
          if (!this.sim) return;
          this.sim.retryMission();
          this.ui.clearDialogs();
          this.camYaw = this.sim.player.yaw;
          this.backToPlay();
        },
      },
      {
        label: 'ABANDON',
        kind: 'ghost',
        onClick: () => {
          if (!this.sim) return;
          this.sim.abandonMission();
          this.ui.clearDialogs();
          this.backToPlay();
        },
      },
    ]);
  }

  private openActComplete(): void {
    this.openModal(
      'ACT 1 COMPLETE',
      'Sunset Semester',
      'You cleared Act 1 of NEERUKONDA NIGHTS: the parcel, the parottas and the hot envelope. The Warden is asking questions — and Act 2 is next. Keep roaming, find the Maggi packets, try the shops and the radio. Thanks for playing this vertical slice!',
      [
        { label: 'KEEP ROAMING', kind: 'primary', onClick: () => this.backToPlay() },
        { label: 'BACK TO TITLE', kind: 'ghost', onClick: () => this.quitToTitle() },
      ],
    );
  }

  // ── Event handling ──────────────────────────────────────────────────────

  private handleEvents(events: SimEvent[]): void {
    const sim = this.sim;
    for (const e of events) {
      switch (e.type) {
        case 'sfx':
          this.audio.playSfx(e.name);
          break;
        case 'toast':
          this.ui.toast(e.text, e.tone);
          break;
        case 'dialog':
          this.ui.queueDialog(e.speaker, e.text);
          break;
        case 'missionStart':
          this.ui.banner(e.mission.title, `ACT ${e.mission.act} · MISSION`, 2.8);
          break;
        case 'missionStep':
          this.ui.toast(`New objective: ${e.label}`, 'info');
          break;
        case 'missionComplete':
          this.autosaveT = 0;
          this.saveNow();
          break;
        case 'missionFailed':
          this.openMissionFailed(e.mission.title, e.reason);
          break;
        case 'missionAbandoned':
          break;
        case 'save':
          this.autosaveT = 0;
          this.saveNow();
          break;
        case 'wanted':
          break;
        case 'detained':
          this.ui.showOverlay('DETAINED', 'Security walked you to the hostel. 20% pocket money gone.', 2.4);
          break;
        case 'expelled':
          this.ui.showOverlay('EXPELLED', 'Attendance fell below 75%. Back to your room. Barely.', 2.4);
          break;
        case 'vehicleEnter': {
          const v = sim?.vehicles.find((x) => x.id === e.vehicleId);
          if (v) this.camYaw = v.yaw;
          this.mouseIdle = 99;
          if (sim) this.ui.radio(sim.radio);
          break;
        }
        case 'vehicleExit':
          break;
        case 'vehicleWrecked':
          break;
        case 'radio':
          this.ui.radio(e.station);
          break;
        case 'zone':
          if (e.name && e.name !== 'Campus Grounds') this.ui.banner(e.name.toUpperCase(), 'NOW ENTERING', 1.8);
          break;
        case 'actComplete':
          this.openActComplete();
          break;
      }
    }
  }

  // ── Frame loop ──────────────────────────────────────────────────────────

  private frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const dt = clamp((now - this.last) / 1000, 0.0001, 0.05);
    this.last = now;
    this.time += dt;
    if (this.state === 'title') this.frameTitle(dt);
    else if (this.state === 'playing') this.framePlaying(dt);
    else this.framePaused();
    this.input.endFrame();
  };

  private frameTitle(dt: number): void {
    if (this.input.hit('KeyN')) this.newGame();
    if (this.input.hit('KeyC')) this.continueGame();

    this.titleSim.step(1 / 60, emptyInput());
    this.stage.sync(this.titleSim, dt);

    const a = this.time * 0.06 + 0.6;
    const r = 132;
    const cam: CameraState = {
      x: Math.cos(a) * r,
      y: 40 + Math.sin(this.time * 0.09) * 7,
      z: Math.sin(a) * r * 0.86 + 12,
      tx: 0,
      ty: 12,
      tz: 0,
      fov: 55,
    };
    this.stage.render(cam);
    if (this.input.hit('KeyM') || this.input.hit('Escape') || this.input.hit('KeyP')) {
      /* no-op on title */
    }
  }

  private buildInputState(): ReturnType<typeof emptyInput> {
    const sim = this.sim as Simulation;
    const input = this.input;
    const s = emptyInput();
    // In the title-screen backdrop `KeyW` etc. do nothing, so use raw key queries here.
    void input;
    s.lookX = Math.sin(this.camYaw);
    s.lookZ = Math.cos(this.camYaw);
    const fwd =
      (input.isDown('KeyW') || input.isDown('ArrowUp') ? 1 : 0) - (input.isDown('KeyS') || input.isDown('ArrowDown') ? 1 : 0);
    const strafe =
      (input.isDown('KeyD') || input.isDown('ArrowRight') ? 1 : 0) - (input.isDown('KeyA') || input.isDown('ArrowLeft') ? 1 : 0);
    if (sim.isDriving) {
      s.throttle = fwd;
      s.steer = strafe;
      s.handbrake = input.isDown('Space');
    } else {
      s.fwd = fwd;
      s.strafe = strafe;
      s.sprint = input.isDown('ShiftLeft') || input.isDown('ShiftRight');
      s.jump = input.hit('Space');
    }
    s.interact = input.hit('KeyE');
    s.attack = input.hit('KeyF') || input.click;
    s.itemPrev = input.hit('KeyQ');
    s.itemNext = input.hit('KeyR');
    s.radioNext = input.hit('KeyT');
    const order = Object.keys(ITEMS);
    for (let i = 0; i < order.length; i++) {
      if (input.hit(`Digit${i + 1}`)) s.selectItem = i;
    }
    return s;
  }

  private framePlaying(dt: number): void {
    const sim = this.sim;
    if (!sim) return;
    const input = this.input;

    // Global keys.
    if (input.hit('KeyP') || input.hit('Escape')) {
      this.pause();
      return;
    }
    if (input.hit('KeyM')) {
      this.toggleMap();
      return;
    }

    // Camera look.
    if (input.locked) {
      if (input.mouseDX !== 0 || input.mouseDY !== 0) this.mouseIdle = 0;
      this.camYaw -= input.mouseDX * 0.0026;
      this.camPitch = clamp(this.camPitch + input.mouseDY * 0.0018, 0.05, 1.05);
    }
    this.camYaw = wrapAngle(this.camYaw);
    this.mouseIdle += dt;

    const vehBefore = sim.currentVehicle;
    if (vehBefore && this.mouseIdle > 1.3) {
      const diff = wrapAngle(vehBefore.yaw - this.camYaw);
      this.camYaw = wrapAngle(this.camYaw + diff * Math.min(1, dt * 2.4));
    }

    const state = this.buildInputState();

    // Fixed simulation steps.
    this.acc += dt;
    let first = true;
    let steps = 0;
    while (this.acc >= STEP && steps < 5) {
      sim.step(STEP, state);
      if (first) {
        input.consumeEdges();
        first = false;
      }
      this.acc -= STEP;
      steps++;
      this.handleEvents(sim.drainEvents());
      if (this.state !== 'playing') break;
    }

    // Auto-save while free-roaming.
    this.autosaveT += dt;
    if (this.autosaveT > AUTOSAVE_SEC) {
      this.autosaveT = 0;
      if (!sim.mission && !sim.isDriving) this.saveNow();
    }

    this.ui.update(dt);

    if (this.state !== 'playing') {
      // A modal opened this frame: render the frozen scene.
      this.acc = 0;
      this.renderFrozen(sim);
      return;
    }

    const cam = this.computeCamera(sim, dt);
    this.lastCam = cam;
    this.stage.sync(sim, dt);
    this.stage.render(cam);

    // Map + HUD.
    this.map.drawMinimap(this.minimapCanvas, sim, this.camYaw);
    const zone = zoneAt(this.layout, sim.player.x, sim.player.z);
    const zoneName = zone?.name ?? 'Campus';
    this.ui.updateHud(sim, zoneName);
    this.ui.setPrompt(this.buildPrompt(sim));

    // Audio.
    const veh = sim.currentVehicle;
    const px = sim.player.x;
    const pz = sim.player.z;
    const sirenNear =
      (sim.wanted.stars > 0 &&
        (sim.guards.some((g) => (g.mode === 'chase' || g.mode === 'search') && dist(g.x, g.z, px, pz) < 70) ||
          sim.vehicles.some((v) => v.ai === 'guard' && dist(v.x, v.z, px, pz) < 80))) ||
      false;
    if (veh && !veh.wrecked) {
      const ratio = Math.abs(veh.speed) / veh.spec.maxSpeed;
      this.audio.setRadio(sim.radio, true, !!veh.siren);
      this.audio.setEngine(true, ratio, state.throttle, sirenNear, this.time);
    } else {
      this.audio.setRadio(sim.radio, true, true);
      this.audio.setEngine(false, 0, 0, sirenNear, this.time);
    }
    this.audio.update();
  }

  private framePaused(): void {
    const sim = this.sim;
    if (this.state === 'map' && (this.input.hit('KeyM') || this.input.hit('Escape'))) {
      this.toggleMap();
      return;
    }
    if (this.state === 'paused' && (this.input.hit('KeyP') || this.input.hit('Escape'))) {
      this.resume();
      return;
    }
    if (this.state === 'modal' && this.input.hit('Enter')) {
      const primary = document.querySelector<HTMLButtonElement>('#modal-actions .btn.primary');
      primary?.click();
      return;
    }
    if (sim && this.state !== 'map') this.renderFrozen(sim);
    else if (sim) this.stage.render(this.lastCam);
  }

  private renderFrozen(sim: Simulation): void {
    this.stage.sync(sim, 0);
    this.stage.render(this.lastCam);
  }

  private computeCamera(sim: Simulation, dt: number): CameraState {
    const veh = sim.currentVehicle;
    let tx = sim.player.x;
    let ty = 1.45 + sim.player.y;
    let tz = sim.player.z;
    let want = 6.4;
    let fov = 60;
    if (veh) {
      tx = veh.x;
      tz = veh.z;
      const ratio = Math.min(1, Math.abs(veh.speed) / veh.spec.maxSpeed);
      const big = veh.spec.halfL > 2.5;
      want = 8.6 + ratio * 1.8 + (big ? 3.4 : 0);
      ty = 2.1 + (big ? 1.3 : 0);
      fov = 61 + ratio * 9;
    }
    // Portrait / narrow windows: widen the view so the scene does not feel like a slit.
    const aspect = this.stage.camera.aspect;
    const narrow = Math.max(0, 0.75 - aspect);
    fov = Math.min(82, fov + narrow * 38);
    want *= 1 + narrow * 0.55;
    this.camDistCur += (want - this.camDistCur) * Math.min(1, dt * 5);
    const cos = Math.cos(this.camPitch);
    const sin = Math.sin(this.camPitch);
    const fx = Math.sin(this.camYaw);
    const fz = Math.cos(this.camYaw);
    let dist = this.camDistCur;
    let cx = tx;
    let cy = ty + 3;
    let cz = tz;
    for (let i = 0; i < 14; i++) {
      cx = tx - fx * dist * cos;
      cz = tz - fz * dist * cos;
      cy = ty + dist * sin + 0.6;
      if (!this.cameraBlocked(sim, cx, cy, cz)) break;
      dist *= 0.82;
      if (dist < 1.4) break;
    }
    cy = Math.max(0.8, cy);
    return { x: cx, y: cy, z: cz, tx, ty: ty + 0.45, tz, fov };
  }

  private cameraBlocked(sim: Simulation, x: number, y: number, z: number): boolean {
    for (const b of boxesNear(sim.colliders, x, z, 0.8)) {
      if (x > b.minX - 0.5 && x < b.maxX + 0.5 && z > b.minZ - 0.5 && z < b.maxZ + 0.5 && y < b.height + 0.8) return true;
    }
    return false;
  }

  private buildPrompt(sim: Simulation): string {
    if (sim.currentVehicle) return 'E — Exit vehicle';
    const p = sim.player;
    let nearVeh: { name: string } | null = null;
    let bd = PLAYER.vehicleEnterRange;
    for (const v of sim.vehicles) {
      if (v.wrecked) continue;
      const d = dist(p.x, p.z, v.x, v.z) - v.spec.halfL * 0.4;
      if (d < bd) {
        bd = d;
        nearVeh = v.spec;
      }
    }
    if (nearVeh) return `E — Ride ${nearVeh.name}`;
    const poi = sim.nearbyPoi();
    if (!poi) return '';
    const step = sim.mission ? sim.mission.def.steps[sim.mission.stepIndex] : null;
    if (step && (step.type === 'talk' || step.type === 'collect') && step.poi === poi.id) {
      return step.type === 'collect' ? `E — Pick up the ${poi.name}` : `E — Talk to ${poi.name}`;
    }
    switch (poi.kind) {
      case 'mission':
        return `E — Talk to ${poi.name}`;
      case 'save':
        return 'E — Sleep & save (attendance full)';
      case 'food':
        return 'E — Eat Maggi (₹60, +40% attendance)';
      case 'shop_stationery':
        return 'E — Buy supplies (₹40–80)';
      case 'pharmacy':
        return 'E — Buy tonic (₹40, +25% attendance)';
      case 'laundry':
        return 'E — Wash & change outfit (₹80)';
      case 'repair':
        return 'E — Repair nearest vehicle (₹80)';
      default:
        return '';
    }
  }
}
