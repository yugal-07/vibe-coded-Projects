// NEONFALL — single audio facade. Everything audio-related in the game goes through this.

import type { Settings } from '../core/types';
import { MusicEngine, type MusicMode } from './MusicEngine';
import { SfxEngine } from './SfxEngine';
import { EngineSound } from './EngineSound';

export type { MusicMode } from './MusicEngine';

type SfxFacade = {
  pickup(step?: number): void;
  nearMiss(): void;
  cleanHop(): void;
  hit(): void;
  shieldBreak(): void;
  jump(): void;
  land(): void;
  boostStart(): void;
  gate(): void;
  cell(): void;
  shield(): void;
  gameOver(): void;
  countdown(step: number): void;
  uiClick(): void;
};

const RAMP_TIME = 0.04;
const DUCK_LEVEL = 0.35;
const MUSIC_HEADROOM = 0.9;

function safe(fn: () => void): void {
  try {
    fn();
  } catch {
    // Audio failures must never break the game.
  }
}

function clamp01(value: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;
}

function createAudioContext(): AudioContext | null {
  try {
    const g = globalThis as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const Ctor = g.AudioContext ?? g.webkitAudioContext;
    if (typeof Ctor !== 'function') return null;
    return new Ctor();
  } catch {
    return null;
  }
}

export class AudioEngine {
  /** SFX facade: safe before unlock (no-ops) and when destructured. */
  readonly sfx: SfxFacade;

  private masterVolume = 1;
  private musicVolume = 1;
  private sfxVolume = 1;
  private muted = false;
  private paused = false;

  private musicMode: MusicMode = 'menu';
  private intensity = 0;
  private engineSpeed = 0;
  private engineBoosting = false;
  private engineBraking = false;

  private unlocked = false;
  private disposed = false;
  private unlockPromise: Promise<void> | null = null;

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  private realMusic: MusicEngine | null = null;
  private realSfx: SfxEngine | null = null;
  private realEngine: EngineSound | null = null;

  constructor() {
    this.sfx = {
      pickup: (step?: number) => this.sfxCall((s) => s.pickup(step)),
      nearMiss: () => this.sfxCall((s) => s.nearMiss()),
      cleanHop: () => this.sfxCall((s) => s.cleanHop()),
      hit: () => this.sfxCall((s) => s.hit()),
      shieldBreak: () => this.sfxCall((s) => s.shieldBreak()),
      jump: () => this.sfxCall((s) => s.jump()),
      land: () => this.sfxCall((s) => s.land()),
      boostStart: () => this.sfxCall((s) => s.boostStart()),
      gate: () => this.sfxCall((s) => s.gate()),
      cell: () => this.sfxCall((s) => s.cell()),
      shield: () => this.sfxCall((s) => s.shield()),
      gameOver: () => this.sfxCall((s) => s.gameOver()),
      countdown: (step: number) => this.sfxCall((s) => s.countdown(step)),
      uiClick: () => this.sfxCall((s) => s.uiClick()),
    };
  }

  /** Call from a user gesture (click/keydown). Lazily creates the AudioContext, resumes it, wires the graph and starts music. Idempotent, never rejects. */
  unlock(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.unlockPromise) return this.unlockPromise;
    if (this.unlocked) return Promise.resolve();

    const pending = this.doUnlock().catch(() => {});
    this.unlockPromise = pending;
    void pending.then(() => {
      // Allow a later gesture to retry if we stayed locked (e.g. resume was blocked).
      if (!this.unlocked && this.unlockPromise === pending) this.unlockPromise = null;
    });
    return pending;
  }

  isUnlocked(): boolean {
    return this.unlocked;
  }

  /** Live context state; for diagnostics. */
  get state(): AudioContextState | 'uninitialized' {
    return this.ctx ? this.ctx.state : 'uninitialized';
  }

  /** Apply volume settings (0..1 each). Smooth gain ramps; callable before unlock (stored, applied on unlock). */
  applySettings(volumes: Pick<Settings, 'masterVolume' | 'musicVolume' | 'sfxVolume'>): void {
    this.masterVolume = clamp01(volumes.masterVolume, this.masterVolume);
    this.musicVolume = clamp01(volumes.musicVolume, this.musicVolume);
    this.sfxVolume = clamp01(volumes.sfxVolume, this.sfxVolume);
    this.pushVolumes();
  }

  setMuted(muted: boolean): void {
    this.muted = !!muted;
    this.pushVolumes();
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMusicMode(mode: 'menu' | 'run' | 'gameover'): void {
    this.musicMode = mode;
    if (this.unlocked) safe(() => this.realMusic?.setMode(mode));
  }

  setIntensity(value: number): void {
    this.intensity = value;
    if (this.unlocked) safe(() => this.realMusic?.setIntensity(value));
  }

  setEngine(speedNorm: number, boosting: boolean, braking?: boolean): void {
    this.engineSpeed = Number.isFinite(speedNorm) ? speedNorm : 0;
    this.engineBoosting = !!boosting;
    this.engineBraking = !!braking;
    if (this.unlocked) {
      safe(() => this.realEngine?.setSpeed(this.engineSpeed, this.engineBoosting, this.engineBraking));
    }
  }

  /** Soften music/engine while paused (duck to ~35%). */
  pause(): void {
    if (this.paused) return;
    this.paused = true;
    this.pushVolumes();
  }

  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.pushVolumes();
  }

  /** Convenience wrapper for UI clicks (just sfx.uiClick()). */
  click(): void {
    this.sfx.uiClick();
  }

  /** Periodic tick from Game frame (dt seconds): music.update() and engine.update(dt). Cheap. */
  update(dt: number): void {
    if (!this.unlocked) return;
    safe(() => this.realMusic?.update());
    safe(() => this.realEngine?.update(dt));
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unlockPromise = null;
    this.destroyGraph();
  }

  private async doUnlock(): Promise<void> {
    try {
      if (this.disposed) return;
      if (!this.ctx) {
        const ctx = createAudioContext();
        if (!ctx) return;
        this.ctx = ctx;
        try {
          this.buildGraph(ctx);
        } catch {
          this.destroyGraph();
          return;
        }
      }
      const ctx = this.ctx;
      if (!ctx) return;
      if (ctx.state !== 'running' && typeof ctx.resume === 'function') {
        try {
          await ctx.resume();
        } catch {
          return; // Stay locked; a later gesture can retry.
        }
      }
      if (this.disposed || this.unlocked || this.ctx !== ctx) return;

      this.unlocked = true;
      safe(() => this.realEngine?.start());
      safe(() => this.realMusic?.start(this.musicMode));
      this.pushVolumes();
      safe(() => this.realMusic?.setIntensity(this.intensity));
      safe(() => this.realEngine?.setSpeed(this.engineSpeed, this.engineBoosting, this.engineBraking));
    } catch {
      // Never throw from unlock.
    }
  }

  private buildGraph(ctx: AudioContext): void {
    const master = ctx.createGain();
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -3;
    compressor.ratio.value = 20;

    const music = ctx.createGain();
    const sfx = ctx.createGain();
    const engine = ctx.createGain();

    // master -> limiter -> destination; music/sfx/engine -> master.
    master.connect(compressor);
    compressor.connect(ctx.destination);
    music.connect(master);
    sfx.connect(master);
    engine.connect(master);

    this.masterGain = master;
    this.compressor = compressor;
    this.musicGain = music;
    this.sfxGain = sfx;
    this.engineGain = engine;

    this.realMusic = new MusicEngine(ctx, music);
    this.realSfx = new SfxEngine(ctx, sfx);
    this.realEngine = new EngineSound(ctx, engine);

    // Start at the stored targets immediately so unlock doesn't blip from default gains.
    this.pushVolumes(true);
  }

  private destroyGraph(): void {
    const ctx = this.ctx;
    const music = this.realMusic;
    const sfx = this.realSfx;
    const engine = this.realEngine;
    const nodes: Array<AudioNode | null> = [
      this.masterGain,
      this.compressor,
      this.musicGain,
      this.sfxGain,
      this.engineGain,
    ];

    this.unlocked = false;
    this.realMusic = null;
    this.realSfx = null;
    this.realEngine = null;
    this.masterGain = null;
    this.compressor = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.engineGain = null;

    safe(() => music?.stop());
    safe(() => music?.dispose());
    safe(() => engine?.stop());
    safe(() => engine?.dispose());
    safe(() => sfx?.dispose());
    for (const node of nodes) safe(() => node?.disconnect());

    this.ctx = null;
    if (ctx) {
      safe(() => {
        if (ctx.state !== 'closed' && typeof ctx.close === 'function') {
          void ctx.close().catch(() => {});
        }
      });
    }
  }

  private sfxCall(fn: (sfx: SfxEngine) => void): void {
    if (!this.unlocked || !this.realSfx) return;
    safe(() => fn(this.realSfx as SfxEngine));
  }

  private pushVolumes(immediate = false): void {
    const ctx = this.ctx;
    if (!ctx || !this.masterGain || !this.musicGain || !this.sfxGain || !this.engineGain) return;

    const now = ctx.currentTime;
    const duck = this.paused ? DUCK_LEVEL : 1;
    const targets: Array<[GainNode, number]> = [
      [this.masterGain, this.muted ? 0 : this.masterVolume],
      [this.musicGain, this.musicVolume * MUSIC_HEADROOM * duck],
      [this.sfxGain, this.sfxVolume],
      [this.engineGain, this.sfxVolume * duck],
    ];

    for (const [node, target] of targets) {
      const param = node.gain;
      if (immediate) {
        param.cancelScheduledValues(now);
        param.setValueAtTime(target, now);
      } else {
        param.setTargetAtTime(target, now, RAMP_TIME);
      }
    }
  }
}
