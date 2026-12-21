// Procedural audio: 4 parody radio stations, synth SFX and an engine loop. No sound files.

import type { SfxName } from '../core/simulation';
import { mulberry32 } from '../core/math';

export interface Station {
  name: string;
  tag: string;
  bpm: number;
  root: number; // MIDI note for the bass root
  prog: number[]; // bar-by-bar root offsets
  minor: boolean;
  bassWave: OscillatorType;
  leadWave: OscillatorType;
  kick: number[];
  snare: number[];
  hat: number[];
  bassPat: number[]; // 16-step pattern of scale-degree offsets (-1 = rest)
  lead: number[]; // 32-step melody (semitone offsets from root+12, -1 = rest)
  talk: boolean;
  color: string;
}

function makeStation(
  cfg: Omit<Station, 'bassPat' | 'lead'> & { seed: number; bassDensity: number; leadDensity: number },
): Station {
  const rnd = mulberry32(cfg.seed);
  const scale = cfg.minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  const bassPat: number[] = [];
  for (let i = 0; i < 16; i++) {
    const strong = i === 0 || i === 8 || i === 6 || i === 10 || i === 12 || i === 14 || i === 3 || i === 11;
    bassPat.push(strong && rnd() < cfg.bassDensity ? (rnd() < 0.6 ? 0 : rnd() < 0.5 ? 7 : 12) : -1);
  }
  const lead: number[] = [];
  for (let i = 0; i < 32; i++) {
    const strong = i % 4 === 0 || i % 8 === 6 || i % 8 === 3;
    if (strong && rnd() < cfg.leadDensity) {
      const deg = Math.floor(rnd() * 7);
      lead.push(scale[deg] + (rnd() < 0.25 ? 12 : 0));
    } else lead.push(-1);
  }
  const { seed, bassDensity, leadDensity, ...rest } = cfg;
  void seed;
  void bassDensity;
  void leadDensity;
  return { ...rest, bassPat, lead };
}

export const STATIONS: Station[] = [
  makeStation({
    name: 'RADIO NEERUKONDA 98.3',
    tag: 'Sunset synthwave · RJ Sandy',
    bpm: 102,
    root: 45,
    prog: [0, 0, -4, 3],
    minor: true,
    bassWave: 'sawtooth',
    leadWave: 'sawtooth',
    kick: [0, 8, 10],
    snare: [4, 12],
    hat: [2, 4, 6, 8, 10, 12, 14],
    talk: false,
    color: '#ff2e88',
    seed: 101,
    bassDensity: 0.9,
    leadDensity: 0.55,
  }),
  makeStation({
    name: 'AUTO FM',
    tag: 'Telugu mass beats · dappu mix',
    bpm: 124,
    root: 50,
    prog: [0, 3, -2, -2],
    minor: false,
    bassWave: 'square',
    leadWave: 'square',
    kick: [0, 3, 6, 8, 11, 14],
    snare: [4, 12, 15],
    hat: [1, 2, 4, 5, 7, 8, 10, 12, 13],
    talk: false,
    color: '#ffb23f',
    seed: 202,
    bassDensity: 0.95,
    leadDensity: 0.65,
  }),
  makeStation({
    name: 'EXAM FM',
    tag: 'Lo-fi study beats · 2 AM library',
    bpm: 76,
    root: 43,
    prog: [0, -2, -4, -5],
    minor: true,
    bassWave: 'triangle',
    leadWave: 'sine',
    kick: [0, 7, 10],
    snare: [4, 12],
    hat: [2, 6, 10, 14],
    talk: false,
    color: '#19c2c2',
    seed: 303,
    bassDensity: 0.7,
    leadDensity: 0.35,
  }),
  makeStation({
    name: 'GOSSIP FM',
    tag: 'Campus talk, non-stop',
    bpm: 90,
    root: 48,
    prog: [0, 0],
    minor: true,
    bassWave: 'triangle',
    leadWave: 'sine',
    kick: [],
    snare: [],
    hat: [],
    talk: true,
    color: '#b48be0',
    seed: 404,
    bassDensity: 0.25,
    leadDensity: 0.1,
  }),
];

const midi = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);

interface Bus {
  master: GainNode;
  radio: GainNode;
  sfx: GainNode;
  engine: GainNode;
}

export interface Volumes {
  master: number;
  radio: number;
  sfx: number;
  engine: number;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private bus: Bus | null = null;
  private noiseBuf: AudioBuffer | null = null;
  volumes: Volumes = { master: 0.8, radio: 0.55, sfx: 0.85, engine: 0.6 };
  muted = false;

  // Radio state.
  private station = 0;
  private radioOn = false;
  private radioQuiet = false;
  private step = 0;
  private nextNote = 0;

  // Engine + siren state.
  private engOsc: OscillatorNode | null = null;
  private engOsc2: OscillatorNode | null = null;
  private engGain: GainNode | null = null;
  private engFilter: BiquadFilterNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;

  get ready(): boolean {
    return this.ctx !== null;
  }

  /** Create the audio graph. Call from a user gesture (click / key press). */
  ensure(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volumes.master;
    master.connect(ctx.destination);
    const radio = ctx.createGain();
    radio.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 5;
    radio.connect(comp);
    comp.connect(master);
    const sfx = ctx.createGain();
    sfx.gain.value = this.volumes.sfx;
    sfx.connect(master);
    const engine = ctx.createGain();
    engine.gain.value = this.volumes.engine;
    engine.connect(master);
    this.bus = { master, radio, sfx, engine };

    // Noise buffer for drums, crashes and splashes.
    const len = Math.floor(ctx.sampleRate * 1.2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    // Engine oscillators (always running, gain 0 when not driving).
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 420;
    const eg = ctx.createGain();
    eg.gain.value = 0;
    filt.connect(eg);
    eg.connect(engine);
    const o1 = ctx.createOscillator();
    o1.type = 'sawtooth';
    o1.frequency.value = 50;
    const o2 = ctx.createOscillator();
    o2.type = 'square';
    o2.frequency.value = 25;
    o1.connect(filt);
    o2.connect(filt);
    o1.start();
    o2.start();
    this.engOsc = o1;
    this.engOsc2 = o2;
    this.engGain = eg;
    this.engFilter = filt;

    // Siren oscillator.
    const sg = ctx.createGain();
    sg.gain.value = 0;
    const so = ctx.createOscillator();
    so.type = 'triangle';
    so.frequency.value = 720;
    so.connect(sg);
    sg.connect(engine);
    so.start();
    this.sirenOsc = so;
    this.sirenGain = sg;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.bus && this.ctx) this.bus.master.gain.setTargetAtTime(m ? 0 : this.volumes.master, this.ctx.currentTime, 0.03);
  }

  applyVolumes(): void {
    if (!this.bus || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.bus.master.gain.setTargetAtTime(this.muted ? 0 : this.volumes.master, t, 0.03);
    this.bus.sfx.gain.setTargetAtTime(this.volumes.sfx, t, 0.03);
    this.bus.engine.gain.setTargetAtTime(this.volumes.engine, t, 0.03);
    this.updateRadioGain();
  }

  private updateRadioGain(): void {
    if (!this.bus || !this.ctx) return;
    let g = 0;
    if (this.radioOn) g = this.volumes.radio * (this.radioQuiet ? 0.22 : 1) * (STATIONS[this.station].talk ? 0.7 : 1);
    this.bus.radio.gain.setTargetAtTime(g, this.ctx.currentTime, 0.12);
  }

  setRadio(station: number, on: boolean, quiet: boolean): void {
    const changed = station !== this.station || on !== this.radioOn;
    this.station = ((station % STATIONS.length) + STATIONS.length) % STATIONS.length;
    this.radioOn = on;
    this.radioQuiet = quiet;
    if (changed && this.ctx) {
      this.step = 0;
      this.nextNote = this.ctx.currentTime + 0.08;
    }
    this.updateRadioGain();
  }

  /** Call every frame. Schedules radio notes a little ahead. */
  update(): void {
    const ctx = this.ctx;
    if (!ctx || !this.radioOn || !this.bus) return;
    if (ctx.state === 'suspended') return;
    const st = STATIONS[this.station];
    const stepDur = 60 / st.bpm / 4;
    if (this.nextNote < ctx.currentTime - 0.5) this.nextNote = ctx.currentTime + 0.05;
    let guard = 0;
    while (this.nextNote < ctx.currentTime + 0.16 && guard++ < 8) {
      this.playStep(st, this.step, this.nextNote);
      this.step++;
      this.nextNote += stepDur;
    }
  }

  private playStep(st: Station, step: number, t: number): void {
    const bus = this.bus as Bus;
    const bar = Math.floor(step / 16);
    const s = step % 16;
    const root = st.root + st.prog[bar % st.prog.length];
    const stepDur = 60 / st.bpm / 4;

    if (st.kick.includes(s)) this.kick(t, st.talk ? 0.2 : 0.5);
    if (st.snare.includes(s)) this.noiseHit(t, 0.11, 1700, 'bandpass', 0.24);
    if (st.hat.includes(s)) this.noiseHit(t, 0.035, 7500, 'highpass', 0.075);

    const bp = st.bassPat[s];
    if (bp >= 0) this.tone(midi(root - 12 + bp), stepDur * 1.7, st.bassWave, 0.13, t, bus.radio, 520);

    const lead = st.lead[step % st.lead.length];
    if (lead >= 0) {
      const note = root + 24 + lead;
      this.tone(midi(note), stepDur * 1.8, st.leadWave, st.talk ? 0.035 : 0.055, t, bus.radio, 2600);
      // Soft echo.
      this.tone(midi(note), stepDur * 2.2, st.leadWave, 0.018, t + stepDur * 1.5, bus.radio, 2100);
    }

    if (s === 0) {
      const chord = st.minor ? [0, 3, 7, 10] : [0, 4, 7, 11];
      const barDur = stepDur * 16;
      for (const c of chord) this.tone(midi(root + 12 + c), barDur, 'triangle', st.talk ? 0.03 : 0.024, t, bus.radio, 1400, 0.25);
    }
  }

  private tone(
    freq: number,
    dur: number,
    type: OscillatorType,
    gain: number,
    t: number,
    dest: AudioNode,
    cutoff?: number,
    attack = 0.008,
  ): void {
    const ctx = this.ctx as AudioContext;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + Math.min(attack, dur * 0.4));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    if (cutoff) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = cutoff;
      g.connect(f);
      f.connect(dest);
    } else g.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  private kick(t: number, gain: number): void {
    const ctx = this.ctx as AudioContext;
    const bus = this.bus as Bus;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.11);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g);
    g.connect(bus.radio);
    o.start(t);
    o.stop(t + 0.2);
  }

  private noiseHit(t: number, dur: number, freq: number, type: BiquadFilterType, gain: number, dest?: AudioNode): void {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(dest ?? (this.bus as Bus).radio);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  /** Simple non-positional SFX built from tones and noise. */
  playSfx(name: SfxName): void {
    const ctx = this.ctx;
    const bus = this.bus;
    if (!ctx || !bus) return;
    const t = ctx.currentTime + 0.01;
    const s = bus.sfx;
    const T = (f: number, d: number, type: OscillatorType, g: number, at = t, slideTo?: number): void => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f, at);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), at + d);
      const gn = ctx.createGain();
      gn.gain.setValueAtTime(g, at);
      gn.gain.exponentialRampToValueAtTime(0.0001, at + d);
      o.connect(gn);
      gn.connect(s);
      o.start(at);
      o.stop(at + d + 0.03);
    };
    switch (name) {
      case 'pickup':
        T(660, 0.09, 'triangle', 0.22);
        T(990, 0.12, 'triangle', 0.22, t + 0.07);
        break;
      case 'hit':
        this.noiseHit(t, 0.09, 340, 'lowpass', 0.42, s);
        T(150, 0.1, 'square', 0.18, t, 70);
        break;
      case 'splash':
        this.noiseHit(t, 0.22, 2100, 'bandpass', 0.3, s);
        break;
      case 'throw':
        this.noiseHit(t, 0.08, 1300, 'bandpass', 0.14, s);
        break;
      case 'eat':
        T(420, 0.08, 'triangle', 0.2);
        T(520, 0.08, 'triangle', 0.2, t + 0.09);
        break;
      case 'buy':
        T(880, 0.08, 'triangle', 0.2);
        T(1320, 0.16, 'triangle', 0.22, t + 0.07);
        break;
      case 'save':
        T(523, 0.14, 'sine', 0.22);
        T(659, 0.14, 'sine', 0.22, t + 0.12);
        T(784, 0.3, 'sine', 0.24, t + 0.24);
        break;
      case 'phone':
        for (let i = 0; i < 2; i++) {
          T(1200, 0.12, 'square', 0.09, t + i * 0.26);
          T(1500, 0.12, 'square', 0.09, t + i * 0.26 + 0.12);
        }
        break;
      case 'objective':
        T(784, 0.1, 'triangle', 0.18);
        T(988, 0.16, 'triangle', 0.2, t + 0.08);
        break;
      case 'fanfare':
        [523, 659, 784, 1047].forEach((f, i) => T(f, i === 3 ? 0.42 : 0.16, 'sawtooth', 0.13, t + i * 0.12));
        break;
      case 'fail':
        [392, 330, 262].forEach((f, i) => T(f, 0.24, 'sawtooth', 0.14, t + i * 0.16));
        break;
      case 'enter':
        T(180, 0.08, 'square', 0.2);
        T(120, 0.1, 'square', 0.16, t + 0.06);
        break;
      case 'exit':
        T(140, 0.08, 'square', 0.16);
        break;
      case 'radio':
        this.noiseHit(t, 0.07, 3000, 'bandpass', 0.16, s);
        T(880, 0.06, 'square', 0.08, t + 0.05);
        break;
      case 'deny':
        T(160, 0.14, 'square', 0.18);
        T(130, 0.16, 'square', 0.18, t + 0.13);
        break;
      case 'detained':
        T(392, 0.3, 'sawtooth', 0.18);
        T(294, 0.5, 'sawtooth', 0.2, t + 0.28);
        break;
      case 'expelled':
        T(440, 0.5, 'sawtooth', 0.18, t, 110);
        break;
      case 'wanted':
        T(700, 0.2, 'square', 0.11, t, 980);
        T(980, 0.24, 'square', 0.11, t + 0.2, 700);
        break;
      case 'crash':
        this.noiseHit(t, 0.28, 500, 'lowpass', 0.55, s);
        T(90, 0.2, 'sawtooth', 0.22, t, 40);
        break;
    }
  }

  /** Engine + siren state each frame. */
  setEngine(active: boolean, rpm01: number, throttle: number, siren: boolean, t = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.engOsc || !this.engGain || !this.engOsc2 || !this.engFilter || !this.sirenOsc || !this.sirenGain) return;
    const now = ctx.currentTime;
    const rpm = Math.max(0, Math.min(1.25, rpm01));
    this.engOsc.frequency.setTargetAtTime(46 + rpm * 150 + throttle * 12, now, 0.06);
    this.engOsc2.frequency.setTargetAtTime((46 + rpm * 150 + throttle * 12) * 0.5, now, 0.06);
    this.engFilter.frequency.setTargetAtTime(320 + rpm * 900, now, 0.08);
    this.engGain.gain.setTargetAtTime(active ? 0.05 + rpm * 0.055 + Math.abs(throttle) * 0.02 : 0, now, 0.08);
    this.sirenOsc.frequency.setTargetAtTime(siren ? (Math.floor(t * 2.6) % 2 === 0 ? 880 : 660) : 660, now, 0.03);
    this.sirenGain.gain.setTargetAtTime(siren ? 0.045 : 0, now, 0.1);
  }
}
