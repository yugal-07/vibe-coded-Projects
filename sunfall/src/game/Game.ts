// Game is the conductor: state machine, simulation stepping, camera, audio, UI and post FX.
import * as THREE from 'three';
import { AudioEngine } from '../audio/AudioEngine';
import { PHYSICS, TRACK } from '../core/config';
import { trackPoint } from '../core/path';
import { asQualityTier, getQualityPreset } from '../core/quality';
import { getSkin, isSkinUnlocked } from '../core/skins';
import { addRun, defaultStore, loadStore, saveStore } from '../core/storage';
import { getSectorTheme, sectorAtDistance } from '../core/themes';
import type { GamePhase, InputState, PersistentData, Settings } from '../core/types';
import { GameOverController } from '../ui/GameOverUI';
import { HowToController } from '../ui/HowToUI';
import { HudController } from '../ui/Hud';
import { InputController } from '../ui/InputController';
import { MenuUI } from '../ui/MenuUI';
import { PauseController } from '../ui/PauseUI';
import { SettingsController } from '../ui/SettingsUI';
import { showToast } from '../ui/toast';
import { CameraRig, type PlayerCameraTarget } from './CameraRig';
import { PostFX } from './PostFX';
import { RunSimulation } from './RunSimulation';
import type { SimEvent } from './simContracts';
import { World, type WorldMode } from './World';

export type ProgressCallback = (percent: number, label: string) => void;

const COUNTDOWN_TOTAL = 3.35;
const HINT_DURATION = 6.0;
const DEFAULT_SEED = 0x4e454f4e;

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 16);
  });
}

export class Game {
  phase: GamePhase = 'loading';
  quality: Settings['quality'] = 'high';

  // --- 3D ---
  renderer!: THREE.WebGLRenderer;
  scene!: THREE.Scene;
  rig!: CameraRig;
  postfx!: PostFX;
  world!: World;

  // --- systems ---
  readonly audio = new AudioEngine();
  input!: InputController;
  hud!: HudController;
  menuUI!: MenuUI;
  settingsUI!: SettingsController;
  howToUI!: HowToController;
  pauseUI!: PauseController;
  gameOverUI!: GameOverController;

  // --- state ---
  private store: PersistentData = defaultStore();
  private muted = false;
  private reducedMotion = false;
  private worldSkinId = 'azure';
  private sim!: RunSimulation;
  private attractSim!: RunSimulation;
  private mode: 'attract' | 'run' = 'attract';
  private sectorIndex = 0;
  private time = 0;
  private lastFrameMs = 0;
  private raf = 0;
  private running = false;
  private disposed = false;
  private abort = new AbortController();

  private countdownElapsed = 0;
  private countdownStep = -1;
  private deathTimer = 0;
  private deathHandled = false;
  private slowmoTimer = 0;
  private boostFx = 0;
  private runSeed = DEFAULT_SEED;

  // --- scratch ---
  private readonly cameraTarget: PlayerCameraTarget = {
    s: 0,
    lateral: 0,
    y: 0,
    worldPos: new THREE.Vector3(),
  };
  private readonly attractInput: InputState = {
    steer: 0,
    boost: false,
    brake: false,
    jump: false,
    jumpPressed: false,
    pausePressed: false,
  };

  // --- debug / perf ---
  private fpsSmooth = 60;
  private app: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;

  // ─────────────────────────────── init ───────────────────────────────

  async init(onProgress?: ProgressCallback): Promise<void> {
    const report = (p: number, label: string): void => {
      onProgress?.(p, label);
    };

    this.app = document.getElementById('app');
    this.canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
    if (!this.canvas) throw new Error('Game canvas (#game-canvas) not found');

    this.store = loadStore();
    this.quality = asQualityTier(this.store.settings.quality);
    this.store.settings.quality = this.quality;
    this.worldSkinId = this.store.settings.skinId;
    this.reducedMotion = this.store.settings.reducedMotion;

    report(8, 'READING THE MAPS');
    await nextFrame();

    // Renderer.
    const preset = getQualityPreset(this.quality);
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: preset.antialias,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.setClearColor(0x03010c, 1);

    this.scene = new THREE.Scene();
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    this.rig = new CameraRig(aspect);
    this.postfx = new PostFX(this.renderer, this.scene, this.rig.camera, this.quality);
    this.postfx.setReducedMotion(this.reducedMotion);

    report(22, 'RAISING THE TEMPLES');
    await nextFrame();

    this.world = new World({
      scene: this.scene,
      renderer: this.renderer,
      camera: this.rig.camera,
      quality: this.quality,
      skin: getSkin(this.store.settings.skinId),
      reducedMotion: this.reducedMotion,
      initialSector: 0,
      seed: 20260717,
    });

    report(58, 'CARVING THE STONE');
    await nextFrame();

    this.setupUI();
    this.bindGlobalEvents();
    this.applySettings({ ...this.store.settings }, true);

    report(78, 'WAKING THE GUARDIANS');
    await nextFrame();

    // Attract-mode simulation (the title screen background).
    this.attractSim = new RunSimulation({ seed: 0x41545452, startSector: 0, attract: true });
    this.sim = this.attractSim;
    this.mode = 'attract';

    this.handleResize();
    this.enterMenuInternal();

    // Render one frame synchronously so the menu doesn't flash an empty canvas.
    this.time = 0;
    this.advanceAttract(1 / 60);
    this.renderFrame();

    report(94, 'OPENING THE GATES');
    await nextFrame();

    this.startLoop();
    report(100, 'LINK ESTABLISHED');
  }

  private setupUI(): void {
    this.input = new InputController();
    this.input.setEnabled(false);

    this.hud = new HudController();
    this.menuUI = new MenuUI({
      onStart: () => this.startRun(),
      onSelectSkin: (id) => this.selectSkin(id),
      onMuteToggle: () => this.toggleMute(),
      getStore: () => this.store,
    });
    this.settingsUI = new SettingsController({
      getSettings: () => this.store.settings,
      onChange: (settings) => this.applySettings(settings),
      onResetRecords: () => this.resetRecords(),
    });
    this.howToUI = new HowToController();
    this.pauseUI = new PauseController({
      onResume: () => this.resumeGame(),
      onRestart: () => this.startRun(),
      onQuit: () => this.quitToMenu(),
    });
    this.gameOverUI = new GameOverController({
      onRetry: () => this.startRun(),
      onMenu: () => this.enterMenu(),
    });

    const pauseBtn = document.getElementById('btn-pause');
    pauseBtn?.addEventListener(
      'click',
      () => {
        if (this.phase === 'playing') this.pauseGame();
      },
      { signal: this.abort.signal },
    );
  }

  private bindGlobalEvents(): void {
    const signal = this.abort.signal;
    window.addEventListener('resize', () => this.handleResize(), { signal });
    window.addEventListener('orientationchange', () => this.handleResize(), { signal });
    window.addEventListener('keydown', this.onGlobalKeyDown, { signal, capture: true });
    window.addEventListener('pointerdown', this.onGlobalPointerDown, { signal, capture: true });
    document.addEventListener('visibilitychange', this.onVisibilityChange, { signal });
    window.addEventListener('pagehide', () => this.audio.dispose(), { signal });
  }

  private readonly onGlobalPointerDown = (e: PointerEvent): void => {
    if (this.phase === 'loading') return;
    void this.audio.unlock();
    const target = e.target as Element | null;
    if (target && typeof target.closest === 'function' && target.closest('button')) {
      this.audio.sfx.uiClick();
    }
  };

  private readonly onGlobalKeyDown = (e: KeyboardEvent): void => {
    if (this.phase === 'loading') return;
    void this.audio.unlock();
    if (this.anyModalOpen()) return;
    const code = e.code;
    const key = (e.key || '').toLowerCase();

    if (code === 'Escape' || code === 'KeyP' || key === 'p' || key === 'escape') {
      if (e.repeat) return;
      if (this.phase === 'playing') {
        if (this.deathTimer > 0) return;
        e.preventDefault();
        this.pauseGame();
      } else if (this.phase === 'paused') {
        e.preventDefault();
        this.resumeGame();
      }
      return;
    }

    if (code === 'Enter' || code === 'NumpadEnter') {
      if (e.repeat) return;
      if (this.phase === 'menu' || this.phase === 'gameover') {
        e.preventDefault();
        this.startRun();
      }
      return;
    }

    if (code === 'KeyM' && !e.repeat) {
      this.toggleMute();
    }
  };

  private readonly onVisibilityChange = (): void => {
    if (document.hidden && this.phase === 'playing' && this.deathTimer <= 0) {
      this.pauseGame();
    }
  };

  private anyModalOpen(): boolean {
    return Boolean(document.querySelector('.modal.is-open'));
  }

  // ───────────────────────────── settings ─────────────────────────────

  private applySettings(next: Settings, initial = false): void {
    const prev = this.store.settings;
    const settings: Settings = {
      masterVolume: Math.max(0, Math.min(1, Number(next.masterVolume) || 0)),
      musicVolume: Math.max(0, Math.min(1, Number(next.musicVolume) || 0)),
      sfxVolume: Math.max(0, Math.min(1, Number(next.sfxVolume) || 0)),
      quality: asQualityTier(next.quality),
      skinId: getSkin(next.skinId).id,
      reducedMotion: Boolean(next.reducedMotion),
    };
    this.store.settings = settings;
    saveStore(this.store);

    this.reducedMotion = settings.reducedMotion;
    this.audio.applySettings(settings);
    this.audio.setMuted(this.muted);

    if (initial) {
      this.quality = settings.quality;
      this.postfx.setReducedMotion(settings.reducedMotion);
      this.world.setReducedMotion(settings.reducedMotion);
      this.settingsUI.sync(settings);
      return;
    }

    if (settings.quality !== prev.quality || settings.quality !== this.quality) {
      this.changeQuality(settings.quality);
    }
    this.postfx.setReducedMotion(settings.reducedMotion);
    this.world.setReducedMotion(settings.reducedMotion);

    if (settings.skinId !== this.worldSkinId) {
      this.worldSkinId = settings.skinId;
      this.world.setSkin(getSkin(settings.skinId));
      this.menuUI?.refresh(this.store, this.muted);
    }
    this.settingsUI.sync(settings);
  }

  private changeQuality(tier: Settings['quality']): void {
    this.quality = tier;
    this.world.setQuality(tier);
    this.postfx.setQuality(tier);
    this.postfx.setReducedMotion(this.reducedMotion);
    this.handleResize();
  }

  private handleResize(): void {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const preset = getQualityPreset(this.quality);
    const rawDpr = window.devicePixelRatio || 1;
    const dpr = Math.max(0.75, Math.min(rawDpr, preset.pixelRatioCap));
    if (this.rig) this.rig.setViewport(w, h);
    if (this.postfx) this.postfx.setSize(w, h, dpr);
    if (this.world) this.world.setPixelRatio(dpr);
  }

  // ───────────────────────────── UI actions ─────────────────────────────

  private selectSkin(skinId: string): void {
    const skin = getSkin(skinId);
    if (!isSkinUnlocked(skin, this.store.bestScore)) {
      showToast(`${skin.name} unlocks at ${skin.unlockScore.toLocaleString('en-US')} points`, 'warn');
      return;
    }
    if (this.store.settings.skinId === skin.id) return;
    this.store = { ...this.store, settings: { ...this.store.settings, skinId: skin.id } };
    saveStore(this.store);
    this.worldSkinId = skin.id;
    this.world.setSkin(skin);
    this.settingsUI.sync(this.store.settings);
    this.menuUI.refresh(this.store, this.muted);
    this.audio.sfx.uiClick();
    showToast(`${skin.name} outfitted`, 'success');
  }

  private toggleMute(): void {
    this.muted = !this.muted;
    void this.audio.unlock();
    this.audio.applySettings(this.store.settings);
    this.audio.setMuted(this.muted);
    this.menuUI?.refresh(this.store, this.muted);
    if (!this.muted) {
      this.audio.applySettings(this.store.settings);
      this.audio.sfx.uiClick();
    }
    showToast(this.muted ? 'Sound muted' : 'Sound on', 'info');
  }

  private resetRecords(): void {
    const keep = { ...this.store.settings };
    const fresh = defaultStore();
    fresh.settings = keep;
    this.store = fresh;
    saveStore(this.store);
    this.settingsUI.sync(keep);
    this.menuUI.refresh(this.store, this.muted);
  }

  // ───────────────────────────── phase transitions ─────────────────────────────

  private setPhase(phase: GamePhase): void {
    this.phase = phase;
    if (this.app) this.app.dataset.phase = phase;
  }

  private setWorldMode(mode: WorldMode): void {
    void mode;
  }

  private enterMenuInternal(): void {
    this.setPhase('menu');
    this.input.setEnabled(false);
    this.pauseUI.hide();
    this.gameOverUI.hide();
    this.hud.hide();
    this.hud.setCountdown(null);
    this.settingsUI.close();

    this.audio.resume();
    this.audio.setMusicMode('menu');
    this.audio.setIntensity(0.28);
    this.audio.setEngine(0, false, false);

    // Fresh attract loop each visit so the title scene never feels stale.
    const seed = ((Date.now() ^ 0x5f3759df) >>> 0) || 0x41545452;
    this.attractSim.reset({ seed, startSector: 0, attract: true });
    this.sim = this.attractSim;
    this.mode = 'attract';
    this.sectorIndex = 0;
    this.deathTimer = 0;
    this.deathHandled = false;
    this.slowmoTimer = 0;
    this.countdownStep = -1;
    this.countdownElapsed = 0;
    this.boostFx = 0;

    this.world.resetFor(this.sim.player.s, 0, seed);
    this.world.setReducedMotion(this.reducedMotion);
    this.rig.reset();

    this.updateCameraTarget(this.sim.player);
    this.rig.updateAttract(0, this.time, this.cameraTarget, this.reducedMotion);

    this.menuUI.show(this.store);
    this.menuUI.refresh(this.store, this.muted);
    this.lastFrameMs = performance.now();
  }

  /** Return to the title screen (from game over or pause). */
  enterMenu(): void {
    if (this.phase === 'loading') return;
    this.enterMenuInternal();
  }

  /** Start a fresh run with the countdown intro. Callable from menu, results or pause. */
  startRun(): void {
    if (this.phase === 'loading' || this.phase === 'countdown') return;
    void this.audio.unlock();

    this.menuUI.hide();
    this.pauseUI.hide();
    this.gameOverUI.hide();
    this.hud.setCountdown(null);

    const seed = ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0) || DEFAULT_SEED;
    this.runSeed = seed;
    this.sim = new RunSimulation({ seed, startSector: 0 });
    this.mode = 'run';
    this.sectorIndex = 0;
    this.deathTimer = 0;
    this.deathHandled = false;
    this.slowmoTimer = 0;
    this.countdownElapsed = 0;
    this.countdownStep = -1;
    this.boostFx = 0;

    this.world.resetFor(this.sim.player.s, 0, seed);
    this.world.setReducedMotion(this.reducedMotion);
    this.world.setSkin(getSkin(this.store.settings.skinId));
    this.rig.reset();
    this.hud.reset();
    this.hud.show();
    this.updateCameraTarget(this.sim.player);
    this.rig.snap(this.cameraTarget);

    this.input.setEnabled(false);
    this.input.reset();
    this.setPhase('countdown');
    this.audio.resume();
    this.audio.setMusicMode('run');
    this.audio.setIntensity(0.4);
    this.audio.setEngine(0, false, false);
    this.lastFrameMs = performance.now();
  }

  pauseGame(): void {
    if (this.phase !== 'playing' || this.deathTimer > 0) return;
    this.setPhase('paused');
    this.input.setEnabled(false);
    this.audio.pause();
    const theme = getSectorTheme(this.sim.sectorIndex);
    this.pauseUI.show(
      {
        score: this.sim.score.score,
        distance: this.sim.player.s,
        sectorName: theme.name,
        shards: this.sim.score.shards,
      },
      this.store.bestScore,
    );
  }

  resumeGame(): void {
    if (this.phase !== 'paused') return;
    this.pauseUI.hide();
    this.audio.resume();
    this.setPhase('playing');
    this.input.reset();
    this.input.setEnabled(true);
    this.updateCameraTarget(this.sim.player);
    this.rig.snap(this.cameraTarget);
    this.lastFrameMs = performance.now();
  }

  quitToMenu(): void {
    if (this.phase !== 'paused' && this.phase !== 'playing') return;
    this.audio.resume();
    this.input.setEnabled(false);
    this.pauseUI.hide();
    this.hud.hide();
    this.enterMenuInternal();
  }

  private finishRun(): void {
    if (this.phase === 'gameover') return;
    const stats = this.sim.stats();
    const rank = this.sim.score.grade();
    const result = addRun(this.store, stats, rank.grade);
    this.store = result.store;
    saveStore(this.store);

    this.setPhase('gameover');
    this.input.setEnabled(false);
    this.hud.hide();
    this.hud.setCountdown(null);
    this.audio.setMusicMode('gameover');
    this.audio.setIntensity(0.2);
    this.audio.setEngine(0, false, false);
    this.audio.sfx.gameOver();

    this.gameOverUI.show({
      stats,
      rank,
      isBest: result.isBest,
      previousBest: result.previousBest,
      unlockedSkins: result.unlockedSkins.map((id) => getSkin(id)),
      store: this.store,
      record: { score: result.record.score, date: result.record.date },
    });
    this.lastFrameMs = performance.now();
  }

  // ───────────────────────────── loop ─────────────────────────────

  private startLoop(): void {
    if (this.running) return;
    this.running = true;
    this.lastFrameMs = performance.now();
    const frame = (now: number): void => {
      if (!this.running || this.disposed) return;
      this.raf = requestAnimationFrame(frame);
      let dt = (now - this.lastFrameMs) / 1000;
      this.lastFrameMs = now;
      if (!Number.isFinite(dt) || dt < 0) dt = 0;
      if (dt > 0.1) dt = 0.1;
      if (dt > 0) {
        const inst = 1 / dt;
        this.fpsSmooth += (inst - this.fpsSmooth) * Math.min(1, dt * 4);
      }
      this.tick(dt);
    };
    this.raf = requestAnimationFrame(frame);
  }

  private tick(dt: number): void {
    if (this.phase === 'paused') {
      this.renderFrame();
      return;
    }
    this.time += dt;
    this.audio.update(dt);

    switch (this.phase) {
      case 'menu':
        this.advanceAttract(Math.min(dt, 0.05));
        this.audio.setMusicMode('menu');
        this.audio.setIntensity(0.28);
        this.audio.setEngine(0, false, false);
        this.updatePostFx(dt, 0);
        this.renderFrame();
        break;
      case 'countdown':
        this.tickCountdown(Math.min(dt, 0.05));
        break;
      case 'playing':
        this.tickPlaying(Math.min(dt, 0.05));
        break;
      case 'gameover':
        this.tickGameOver(Math.min(dt, 0.05));
        break;
      default:
        this.renderFrame();
        break;
    }
  }

  private renderFrame(): void {
    this.postfx.render();
  }

  private advanceAttract(dt: number): void {
    const sim = this.attractSim;
    const input = this.computeAttractInput(sim);
    sim.step(dt, input);
    const events = sim.drainEvents();
    for (const ev of events) {
      this.world.handleEvent(ev, sim.player);
      if (ev.type === 'sector') this.world.setSector(ev.sector, true);
    }
    const target = this.updateCameraTarget(sim.player);
    this.rig.updateAttract(dt, this.time, target, this.reducedMotion);
    this.world.update({
      dt,
      time: this.time,
      player: sim.player,
      mode: 'attract',
      obstacles: sim.spawner.obstacles,
      pickups: sim.spawner.pickups,
      reducedMotion: this.reducedMotion,
    });
  }

  private tickCountdown(dt: number): void {
    this.countdownElapsed += dt;
    const t = this.countdownElapsed;
    const step = t < 0.9 ? 3 : t < 1.8 ? 2 : t < 2.7 ? 1 : 0;
    if (step !== this.countdownStep) {
      this.countdownStep = step;
      if (step > 0) {
        const sub = step === 3 ? 'EYES AHEAD' : step === 2 ? 'MIND THE STONE' : 'DON\'T LOOK BACK';
        this.hud.setCountdown(String(step), 'THE TEMPLE WAKES', sub);
      } else {
        this.hud.setCountdown('RUN', 'THE TEMPLE WAKES', 'DON\'T LOOK BACK');
      }
      this.audio.sfx.countdown(step);
    }

    const target = this.updateCameraTarget(this.sim.player);
    this.rig.updateCountdown(dt, target, this.countdownElapsed, this.reducedMotion);
    this.world.update({
      dt,
      time: this.time,
      player: this.sim.player,
      mode: 'countdown',
      obstacles: this.sim.spawner.obstacles,
      pickups: this.sim.spawner.pickups,
      reducedMotion: this.reducedMotion,
    });
    this.writeHud(false);
    this.audio.setEngine(0, false, false);
    this.audio.setIntensity(0.4);
    this.updatePostFx(dt, 0);
    this.renderFrame();

    if (this.countdownElapsed >= COUNTDOWN_TOTAL) {
      this.hud.setCountdown(null);
      this.setPhase('playing');
      this.input.reset();
      this.input.setEnabled(true);
      this.lastFrameMs = performance.now();
    }
  }

  private tickPlaying(dt: number): void {
    const sim = this.sim;
    const player = sim.player;
    let simDt = dt;
    if (this.slowmoTimer > 0) {
      this.slowmoTimer = Math.max(0, this.slowmoTimer - dt);
      simDt = dt * 0.35;
    }

    const input = this.input.sample(dt);

    if (this.deathTimer <= 0) {
      sim.step(simDt, input);
      const events = sim.drainEvents();
      for (const ev of events) this.handleRunEvent(ev, sim);
      if (sim.over && !this.deathHandled) {
        this.deathHandled = true;
        this.deathTimer = 1.25;
        this.slowmoTimer = 0;
        this.input.setEnabled(false);
      }
    } else {
      this.deathTimer -= dt;
      if (this.deathTimer <= 0) {
        this.finishRun();
        return;
      }
    }

    const dying = this.deathTimer > 0;
    const target = this.updateCameraTarget(player);
    if (dying) this.rig.updateGameOver(dt, target, this.reducedMotion);
    else this.rig.updateChase(dt, target, player.speedNorm, player.boosting, this.reducedMotion);

    this.world.update({
      dt,
      time: this.time,
      player,
      mode: dying ? 'gameover' : 'run',
      obstacles: sim.spawner.obstacles,
      pickups: sim.spawner.pickups,
      reducedMotion: this.reducedMotion,
    });

    const engineActive = !dying;
    this.audio.setEngine(player.speedNorm, player.boosting && engineActive, player.braking && engineActive);
    this.audio.setIntensity(
      Math.max(0.25, Math.min(1, 0.35 + player.speedNorm * 0.4 + (player.boosting ? 0.25 : 0))),
    );

    this.writeHud(engineActive);
    this.updatePostFx(dt, player.boosting && engineActive ? 1 : 0);
    this.renderFrame();
  }

  private tickGameOver(dt: number): void {
    const sim = this.sim;
    const target = this.updateCameraTarget(sim.player);
    this.rig.updateGameOver(dt, target, this.reducedMotion);
    this.world.update({
      dt,
      time: this.time,
      player: sim.player,
      mode: 'gameover',
      obstacles: sim.spawner.obstacles,
      pickups: sim.spawner.pickups,
      reducedMotion: this.reducedMotion,
    });
    this.audio.setEngine(0, false, false);
    this.updatePostFx(dt, 0);
    this.renderFrame();
  }

  private updatePostFx(dt: number, targetBoost: number): void {
    const k = 1 - Math.exp(-6 * Math.max(0, dt));
    this.boostFx += (Math.max(0, Math.min(1, targetBoost)) - this.boostFx) * k;
    this.postfx.update(dt, { boost: this.boostFx });
  }

  private handleRunEvent(ev: SimEvent, sim: RunSimulation): void {
    const player = sim.player;
    this.world.handleEvent(ev, player);

    switch (ev.type) {
      case 'shard':
        this.hud.showScoreEvent(ev.event);
        this.audio.sfx.pickup(Math.min(12, sim.score.shards % 13));
        break;
      case 'nearMiss':
        this.hud.showScoreEvent(ev.event);
        this.audio.sfx.nearMiss();
        this.rig.fovKick(3.2);
        this.rig.shake(0.06);
        break;
      case 'cleanHop':
        this.hud.showScoreEvent(ev.event);
        this.audio.sfx.cleanHop();
        this.rig.fovKick(1.6);
        break;
      case 'cell':
        this.hud.showScoreEvent(ev.event);
        this.audio.sfx.cell();
        break;
      case 'shield':
        this.hud.showScoreEvent(ev.event);
        this.audio.sfx.shield();
        break;
      case 'jump':
        this.audio.sfx.jump();
        break;
      case 'land':
        if (ev.impact > 8) this.rig.shake(0.05);
        this.audio.sfx.land();
        break;
      case 'boostStart':
        this.audio.sfx.boostStart();
        this.rig.fovKick(4.5);
        break;
      case 'hit':
        this.hud.showScoreEvent(ev.event);
        this.hud.flashDamage();
        this.postfx.triggerHit();
        this.rig.shake(ev.fatal ? 1.0 : 0.55);
        this.audio.sfx.hit();
        if (ev.fatal) {
          this.audio.sfx.shieldBreak();
          this.slowmoTimer = 0;
        } else {
          this.slowmoTimer = 0.16;
        }
        break;
      case 'gate':
        this.hud.showScoreEvent(ev.event);
        this.audio.sfx.gate();
        this.rig.fovKick(5);
        this.rig.shake(0.12);
        break;
      case 'sector': {
        this.sectorIndex = ev.sector;
        this.world.setSector(ev.sector, true);
        const theme = getSectorTheme(ev.sector);
        this.hud.showSectorBanner(theme.name, theme.tagline, 'ENTERING');
        break;
      }
      default:
        break;
    }
  }

  private updateCameraTarget(player: RunSimulation['player']): PlayerCameraTarget {
    trackPoint(player.s, player.lateral, 0.05 + player.y + 1.05, this.cameraTarget.worldPos);
    this.cameraTarget.s = player.s;
    this.cameraTarget.lateral = player.lateral;
    this.cameraTarget.y = player.y;
    return this.cameraTarget;
  }

  private writeHud(active: boolean): void {
    const sim = this.sim;
    const p = sim.player;
    const s = sim.score;
    const theme = getSectorTheme(sim.sectorIndex);
    const loc = sectorAtDistance(p.s);
    const counting = this.phase !== 'playing';
    const hints = this.phase === 'playing' && active && s.duration < HINT_DURATION;
    this.hud.update({
      score: s.score,
      multiplier: s.multiplier,
      chain: s.chain,
      chainRatio: s.comboRatio,
      distance: Math.max(0, p.s),
      sectorIndex: sim.sectorIndex,
      sectorName: theme.name,
      sectorProgress: loc.progress,
      shards: s.shards,
      time: s.duration,
      speedKmh: (counting ? 0 : p.speed) * (100 / PHYSICS.maxSpeed),
      boost: p.boost,
      boosting: active && p.boosting,
      braking: active && p.braking,
      shield: p.shield,
      shieldMax: PHYSICS.shieldMax,
      hintVisible: hints,
      reducedMotion: this.reducedMotion,
    });
  }

  // ───────────────────────────── attract-mode autopilot ─────────────────────────────

  private computeAttractInput(sim: RunSimulation): InputState {
    const p = sim.player;
    const obstacles = sim.spawner.obstacles;
    const pickups = sim.spawner.pickups;
    const lanes = TRACK.laneCenters;
    const out = this.attractInput;
    out.steer = 0;
    out.boost = false;
    out.brake = false;
    out.jump = false;
    out.jumpPressed = false;
    out.pausePressed = false;

    const look = 48;
    let bestLane = p.lateral;
    let bestScore = -Infinity;

    for (let li = 0; li < lanes.length; li++) {
      const laneX = lanes[li];
      let solidDist = look;
      let barricadeDist = look;
      for (let i = 0; i < obstacles.length; i++) {
        const o = obstacles[i];
        if (o.s < p.s - 1) continue;
        const d = o.s - p.s;
        if (d > look) break;
        if (Math.abs(o.lateral - laneX) >= o.halfWidth + 0.95) continue;
        if (o.jumpable) {
          if (d < barricadeDist) barricadeDist = d;
        } else if (d < solidDist) {
          solidDist = d;
        }
      }
      let score = Math.min(solidDist, look) * 2.0 + Math.min(barricadeDist, look) * 0.45;
      score -= Math.abs(laneX - p.lateral) * 4.2;
      for (let i = 0; i < pickups.length; i++) {
        const pk = pickups[i];
        if (pk.collected || pk.s < p.s + 2) continue;
        const d = pk.s - p.s;
        if (d > 26) break;
        if (pk.kind === 'shard' && Math.abs(pk.lateral - laneX) < 1.4) score += 1.1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestLane = laneX;
      }
    }

    // Jump decision: if something jumpable is right in front of the bike and no solid blocks us.
    let jumpDist = Infinity;
    let solidNear = Infinity;
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      if (o.s < p.s - 0.5) continue;
      const d = o.s - p.s;
      if (d > 26) break;
      if (Math.abs(o.lateral - p.lateral) < o.halfWidth + 0.9) {
        if (o.jumpable) jumpDist = Math.min(jumpDist, d);
        else solidNear = Math.min(solidNear, d);
      }
    }
    // Also look at barricades in the lane we're heading into, for early jumps.
    if (bestLane !== p.lateral) {
      for (let i = 0; i < obstacles.length; i++) {
        const o = obstacles[i];
        if (!o.jumpable || o.s < p.s - 0.5) continue;
        const d = o.s - p.s;
        if (d > 26) break;
        if (Math.abs(o.lateral - bestLane) < o.halfWidth + 0.9) {
          jumpDist = Math.min(jumpDist, d + Math.abs(bestLane - p.lateral) * 2.2);
        }
      }
    }
    const jumpAt = Math.max(8.0, p.speed * 0.32);
    const wantJump = p.grounded && jumpDist < jumpAt && jumpDist > -0.4 && solidNear > 8.5;

    const dx = bestLane - p.lateral;
    const steer = Math.max(-1, Math.min(1, dx * 0.9));
    // Do not jump sideways into something: only jump when reasonably lined up.
    out.steer = Math.abs(dx) < 0.25 ? steer * 0.35 : steer;
    out.jumpPressed = wantJump && Math.abs(dx) < 1.6;
    out.jump = out.jumpPressed;
    return out;
  }

  // ───────────────────────────── debug & teardown ─────────────────────────────

  /** Snapshot used by automated smoke tests / debugging. */
  getDebugState(): {
    phase: GamePhase;
    mode: string;
    fps: number;
    score: number;
    distance: number;
    sector: number;
    shield: number;
    boost: number;
    speedKmh: number;
    over: boolean;
    deathTimer: number;
    quality: Settings['quality'];
    skin: string;
    muted: boolean;
    unlockedSkins: number;
    audioState: string;
  } {
    const sim = this.sim;
    return {
      phase: this.phase,
      mode: this.mode,
      fps: Math.round(this.fpsSmooth),
      score: Math.round(sim?.score?.score ?? 0),
      distance: Math.floor(sim?.player?.s ?? 0),
      sector: sim?.sectorIndex ?? 0,
      shield: sim?.player?.shield ?? 0,
      boost: sim?.player ? Math.round(sim.player.boost) : 0,
      speedKmh: Math.round((sim?.player?.speed ?? 0) * 3.6),
      over: Boolean(sim?.over),
      deathTimer: this.deathTimer,
      quality: this.quality,
      skin: this.store.settings.skinId,
      muted: this.muted,
      unlockedSkins: this.store.scores.length,
      audioState: this.audio.state,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.abort.abort();
    this.input?.dispose();
    this.menuUI?.dispose();
    this.settingsUI?.dispose();
    this.howToUI?.dispose();
    this.pauseUI?.dispose();
    this.gameOverUI?.dispose();
    this.world?.dispose();
    this.postfx?.dispose();
    this.audio.dispose();
    this.renderer?.dispose();
    void this.setWorldMode;
    void this.runSeed;
  }
}
