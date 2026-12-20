// NEONFALL — procedural synthwave soundtrack (WebAudio, zero audio files).
//
// 112 BPM, 4/4, 16th-note grid, A minor / F major colours, one chord per bar:
//   Am – F – C – G – Am – F – Dm – E   (8-bar progression)
//
// Run super-cycle (32 bars = 4 sections, chord = bar % 8):
//   bars  0– 7  B      full groove + lead phrase A (call)
//   bars  8–15  C      full groove variation + lead phrase B (response / lift)
//   bars 16–19  Dbreak break: no drums/bass, pad + slow arp + sparse lead
//   bars 20–23  Dlift  riser resolves, drums/bass return, 16th hats + open offbeats
//   bars 24–27  A1     build: kick/bass/arp, soft hats, no snare/lead
//   bars 28–31  A2     build: snare returns, 16th hat ghosts at high intensity, riser into bar 0
//
// Menu: dreamy pads, slow 8th arp, soft half-time kick/hats, filtered lead fragments.
// Gameover: descending Am–G–F–E pads, slow filtered arp, tolling bell (5th of each chord), no drums.
//
// Internal graph:
//   voices → layer gates → [filters / drive / sidechain duck] → dry ─┐
//   sends → reverbIn → convolver → reverbOut ─────────────────────────┼→ compressor → makeup → musicGain(0.55) → destination
//   sends → delayIn → ping-pong L/R (dotted 8th, LP, feedback 0.32) → delayOut ─┘

export type MusicMode = 'menu' | 'run' | 'gameover';

type LayerName = 'kick' | 'snare' | 'hat' | 'bass' | 'pad' | 'arp' | 'lead' | 'fx';
type Section = 'menu' | 'gameover' | 'B' | 'C' | 'Dbreak' | 'Dlift' | 'A1' | 'A2';
type LeadNote = readonly [start: number, len: number, midi: number];

interface Chord {
  pad: number[];
  arp: number[];
  bass: number;
}

const BPM = 112;
/** BPM added at full intensity — a slight tempo rush without breaking the delay grid. */
const TEMPO_LIFT = 4;
const TICK_MS = 25;
const LOOKAHEAD = 0.12;
const CROSSFADE = 0.4;
const MASTER_GAIN = 0.55;
const HIGH_INTENSITY = 0.72;

const MODE_INTENSITY: Record<MusicMode, number> = { menu: 0.35, run: 0.68, gameover: 0.2 };
const LAYER_NAMES: readonly LayerName[] = ['kick', 'snare', 'hat', 'bass', 'pad', 'arp', 'lead', 'fx'];

const LAYER_TARGETS: Record<Section, Record<LayerName, number>> = {
  menu: { kick: 0.34, snare: 0, hat: 0.22, bass: 0.34, pad: 0.86, arp: 0.58, lead: 0.34, fx: 0 },
  gameover: { kick: 0, snare: 0, hat: 0, bass: 0, pad: 0.9, arp: 0.5, lead: 0, fx: 0.6 },
  B: { kick: 1, snare: 0.9, hat: 0.85, bass: 0.9, pad: 0.52, arp: 0.78, lead: 0.92, fx: 0.75 },
  C: { kick: 1, snare: 0.95, hat: 0.95, bass: 0.95, pad: 0.5, arp: 0.85, lead: 0.96, fx: 0.75 },
  Dbreak: { kick: 0, snare: 0, hat: 0, bass: 0, pad: 0.74, arp: 0.62, lead: 0.55, fx: 0.55 },
  Dlift: { kick: 1, snare: 0.88, hat: 0.92, bass: 0.95, pad: 0.48, arp: 0.85, lead: 0, fx: 0.85 },
  A1: { kick: 0.9, snare: 0, hat: 0.55, bass: 0.8, pad: 0.58, arp: 0.72, lead: 0, fx: 0.7 },
  A2: { kick: 1, snare: 0.82, hat: 0.85, bass: 0.9, pad: 0.54, arp: 0.8, lead: 0, fx: 0.8 },
};

// Am – F – C – G – Am – F – Dm – E. Pad includes a low octave-2 root; arp sits an octave above it.
const CHORDS: Chord[] = [
  { pad: [45, 57, 60, 64, 69], arp: [69, 72, 76, 81], bass: 45 }, // Am
  { pad: [41, 53, 57, 60, 65], arp: [65, 69, 72, 77], bass: 41 }, // F
  { pad: [48, 52, 55, 60, 64], arp: [64, 67, 72, 76], bass: 36 }, // C
  { pad: [43, 55, 59, 62, 67], arp: [67, 71, 74, 79], bass: 43 }, // G
  { pad: [45, 57, 60, 64, 69], arp: [69, 72, 76, 81], bass: 45 }, // Am
  { pad: [41, 53, 57, 60, 65], arp: [65, 69, 72, 77], bass: 41 }, // F
  { pad: [38, 50, 53, 57, 62], arp: [62, 65, 69, 74], bass: 38 }, // Dm
  { pad: [40, 52, 56, 59, 64], arp: [64, 68, 71, 76], bass: 40 }, // E (V, G# for dark tension)
];

// Gameover: descending Am – G – F – E; the bell rings each chord's 5th (E D C B).
const GAMEOVER_CHORDS: Chord[] = [
  CHORDS[0],
  CHORDS[3],
  CHORDS[1],
  CHORDS[7],
];
const GAMEOVER_BELL = [76, 74, 72, 71];

// 16-bar lead melody in A minor pentatonic (A C D E G): phrase A = call (bars 0–7), phrase B = response (bars 8–15).
const LEAD: LeadNote[][] = [
  // Phrase A — call
  [[2, 2, 69], [4, 2, 72], [6, 4, 76], [10, 2, 74], [12, 2, 72], [14, 2, 74]], // Am
  [[0, 6, 76], [8, 2, 72], [10, 2, 69], [12, 2, 67], [14, 2, 69]], // F
  [[0, 4, 67], [4, 2, 76], [6, 2, 74], [8, 4, 72], [14, 2, 74]], // C
  [[0, 3, 76], [3, 3, 74], [6, 2, 72], [8, 4, 69], [12, 4, 67]], // G
  [[0, 2, 69], [2, 2, 72], [4, 4, 76], [8, 2, 74], [10, 2, 72], [12, 3, 69]], // Am
  [[0, 2, 72], [2, 2, 74], [4, 4, 76], [8, 2, 74], [10, 2, 72], [12, 2, 69], [14, 2, 72]], // F
  [[0, 4, 74], [4, 2, 76], [6, 2, 74], [8, 2, 72], [10, 2, 69], [12, 2, 67], [14, 2, 69]], // Dm
  [[0, 8, 76], [8, 2, 74], [10, 2, 76], [12, 4, 74]], // E
  // Phrase B — response + lift/climax
  [[0, 2, 69], [2, 2, 72], [4, 2, 76], [6, 2, 81], [8, 4, 79], [12, 2, 76], [14, 2, 74]], // Am
  [[0, 2, 72], [2, 2, 74], [4, 2, 76], [6, 2, 79], [8, 4, 76], [12, 2, 74], [14, 2, 72]], // F
  [[0, 4, 79], [4, 2, 76], [6, 2, 79], [8, 4, 81], [12, 2, 79], [14, 2, 76]], // C
  [[0, 4, 74], [4, 2, 76], [6, 2, 79], [8, 4, 76], [12, 4, 74]], // G
  [[0, 2, 76], [2, 2, 81], [4, 2, 79], [6, 2, 76], [8, 2, 74], [10, 2, 76], [12, 2, 72], [14, 2, 69]], // Am
  [[0, 4, 72], [4, 2, 69], [6, 2, 72], [8, 2, 74], [10, 2, 76], [12, 4, 79]], // F
  [[0, 2, 76], [2, 2, 74], [4, 2, 72], [6, 2, 74], [8, 4, 69], [12, 2, 72], [14, 2, 74]], // Dm
  [[0, 6, 76], [8, 2, 74], [10, 2, 76], [12, 4, 74]], // E
];

// Break (bars 16–19): sparse echo of the motif, leaves room for the riser.
const BREAK_LEAD: LeadNote[][] = [
  [[0, 6, 76], [8, 2, 74], [10, 2, 72], [12, 4, 69]], // Am
  [[0, 6, 72], [8, 4, 69], [12, 4, 67]], // F
  [[0, 4, 76], [4, 4, 74], [8, 4, 72], [12, 4, 67]], // C
  [[0, 8, 74]], // G
];

// Menu: filtered lead fragments on bars 1, 4 and 6 of the 8-bar progression.
const MENU_LEAD: Array<LeadNote[] | null> = [
  null,
  [[0, 6, 76], [8, 2, 72], [10, 2, 69], [12, 2, 67], [14, 2, 69]],
  null,
  null,
  [[0, 2, 69], [2, 2, 72], [4, 4, 76], [8, 2, 74], [10, 2, 72], [12, 3, 69]],
  null,
  [[0, 4, 74], [4, 2, 76], [6, 2, 74], [8, 2, 72], [10, 2, 69], [12, 2, 67], [14, 2, 69]],
  null,
];

// Bass: 16th-note pattern as semitone offsets from the chord root (octave 2). Step 14 is the fifth.
const BASS_PATTERN = [0, 0, 12, 0, 0, 12, 0, 0, 0, 0, 12, 0, 0, 12, 7, 12];
// Arp: chord-tone index per 16th step.
const ARP_PATTERN = [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 2, 3, 1, 2];
const ARP_PATTERN_C = [0, 1, 2, 3, 2, 3, 1, 2, 0, 1, 2, 3, 2, 1, 3, 2];
const ARP_SLOW = [0, 1, 2, 3, 2, 1, 2, 3];

// ---------------------------------------------------------------------------
// Local synth helpers (kept private so this file has no external audio deps).
// ---------------------------------------------------------------------------

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function createNoiseBuffer(ctx: BaseAudioContext, seconds = 2): AudioBuffer {
  const sr = ctx.sampleRate || 44100;
  const len = Math.max(1, Math.floor(sr * seconds));
  const buf = ctx.createBuffer(1, len, sr);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

function createReverbImpulse(ctx: BaseAudioContext, seconds = 2.6, decay = 2.6): AudioBuffer {
  const sr = ctx.sampleRate || 44100;
  const len = Math.max(1, Math.floor(sr * seconds));
  const buf = ctx.createBuffer(2, len, sr);
  const preDelay = Math.floor(sr * 0.012);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const x = Math.random() * 2 - 1;
      lp += (x - lp) * 0.3; // darken the tail
      const env = Math.pow(1 - i / len, decay);
      data[i] = i < preDelay ? 0 : lp * env;
    }
  }
  return buf;
}

function createDistortionCurve(amount = 3.2): Float32Array<ArrayBuffer> {
  const n = 1024;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const norm = Math.tanh(amount) || 1;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = Math.tanh(amount * x) / norm;
  }
  return curve;
}

/** Cancels future automation without jumping the current value. */
function holdParam(param: AudioParam, time: number): void {
  const p = param as AudioParam & { cancelAndHoldAtTime?: (cancelTime: number) => AudioParam };
  if (typeof p.cancelAndHoldAtTime === 'function') {
    p.cancelAndHoldAtTime(time);
  } else {
    const cur = param.value;
    param.cancelScheduledValues(time);
    param.setValueAtTime(cur, time);
  }
}

function startTimer(fn: () => void): number {
  if (typeof window !== 'undefined' && typeof window.setInterval === 'function') {
    return window.setInterval(fn, TICK_MS);
  }
  return globalThis.setInterval(fn, TICK_MS) as unknown as number;
}

function stopTimer(id: number): void {
  if (typeof window !== 'undefined' && typeof window.clearInterval === 'function') {
    window.clearInterval(id);
    return;
  }
  (globalThis.clearInterval as unknown as (handle: number) => void)(id);
}

// ---------------------------------------------------------------------------

export class MusicEngine {
  private readonly ctx: AudioContext;
  private readonly destination: AudioNode;

  private readonly master: GainNode;
  private readonly comp: DynamicsCompressorNode;
  private readonly compMakeup: GainNode;
  private readonly dry: GainNode;
  private readonly duck: GainNode;
  private readonly reverbIn: GainNode;
  private readonly convolver: ConvolverNode;
  private readonly reverbOut: GainNode;
  private readonly delayIn: GainNode;
  private readonly delayOut: GainNode;
  private readonly gates: Record<LayerName, GainNode>;
  private readonly padFilter: BiquadFilterNode;
  private readonly hatFilter: BiquadFilterNode;
  private readonly arpFilter: BiquadFilterNode;
  private readonly arpTrim: GainNode;
  private readonly leadFilter: BiquadFilterNode;
  private readonly leadTrim: GainNode;
  private readonly padLfo: OscillatorNode;
  private readonly padLfoGain: GainNode;
  private readonly allNodes: AudioNode[];
  private readonly noiseBuffer: AudioBuffer;

  private mode: MusicMode = 'menu';
  private active = false;
  private disposed = false;
  private timer: number | null = null;
  private bar = 0;
  private step = 0;
  private nextStepTime = 0;

  private intensity = MODE_INTENSITY.menu;
  private intensityTarget = MODE_INTENSITY.menu;
  private appliedIntensity = MODE_INTENSITY.menu;
  private explicitIntensity = false;
  private lastTime = 0;

  private appliedSection: Section = 'menu';
  private lastLeadFreq = 0;
  private leadPrevEnd = -1;
  private sustained: Array<{ out: GainNode; end: number; stop: (when: number) => void }> = [];
  private voices: Array<{ node: OscillatorNode | AudioBufferSourceNode; end: number }> = [];

  constructor(ctx: AudioContext, destination: AudioNode) {
    this.ctx = ctx;
    this.destination = destination;
    this.noiseBuffer = createNoiseBuffer(ctx, 2);

    const g = (value: number): GainNode => {
      const n = ctx.createGain();
      n.gain.value = value;
      return n;
    };

    // Master: compressor → makeup → musicGain(0.55) → destination.
    this.master = g(0);
    this.master.connect(destination);
    this.compMakeup = g(1.38);
    this.compMakeup.connect(this.master);
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -16;
    this.comp.knee.value = 10;
    this.comp.ratio.value = 4;
    this.comp.attack.value = 0.005;
    this.comp.release.value = 0.18;
    this.comp.connect(this.compMakeup);

    this.dry = g(1);
    this.dry.connect(this.comp);

    // Sidechain pump bus shared by bass and pad.
    this.duck = g(1);
    this.duck.connect(this.dry);

    // Reverb send bus.
    this.reverbIn = g(1);
    this.convolver = ctx.createConvolver();
    this.convolver.buffer = createReverbImpulse(ctx, 2.6, 2.6);
    this.reverbOut = g(0.7);
    this.reverbIn.connect(this.convolver);
    this.convolver.connect(this.reverbOut);
    this.reverbOut.connect(this.comp);

    // Stereo ping-pong delay: dotted 8th L → R, lowpass in each pass, 0.32 feedback.
    this.delayIn = g(1);
    this.delayOut = g(0.52);
    this.delayOut.connect(this.comp);
    const delayTime = (60 / BPM) * 0.75;
    const dL = ctx.createDelay(1.5);
    dL.delayTime.value = delayTime;
    const dR = ctx.createDelay(1.5);
    dR.delayTime.value = delayTime;
    const fL = ctx.createBiquadFilter();
    fL.type = 'lowpass';
    fL.frequency.value = 3200;
    const fR = ctx.createBiquadFilter();
    fR.type = 'lowpass';
    fR.frequency.value = 2900;
    const pL = ctx.createStereoPanner();
    pL.pan.value = -0.8;
    const pR = ctx.createStereoPanner();
    pR.pan.value = 0.8;
    const fb = g(0.32);
    this.delayIn.connect(dL);
    dL.connect(fL).connect(pL).connect(this.delayOut);
    fL.connect(dR);
    dR.connect(fR).connect(pR).connect(this.delayOut);
    fR.connect(fb).connect(dL);

    // Layer gates (mode/section crossfades act here).
    const layer = (): GainNode => g(0);
    this.gates = {
      kick: layer(),
      snare: layer(),
      hat: layer(),
      bass: layer(),
      pad: layer(),
      arp: layer(),
      lead: layer(),
      fx: layer(),
    };

    // Drums.
    this.gates.kick.connect(this.dry);
    this.gates.snare.connect(this.dry);
    const snareVerb = g(0.24);
    this.gates.snare.connect(snareVerb).connect(this.reverbIn);
    this.hatFilter = ctx.createBiquadFilter();
    this.hatFilter.type = 'highpass';
    this.hatFilter.frequency.value = 6500 + 2200 * this.intensity;
    this.hatFilter.Q.value = 0.7;
    this.gates.hat.connect(this.hatFilter).connect(this.dry);

    // Bass: gentle tanh drive, then into the sidechain duck.
    const driveIn = g(0.65);
    const shaper = ctx.createWaveShaper();
    shaper.curve = createDistortionCurve(3.2);
    shaper.oversample = '2x';
    const driveOut = g(0.62);
    this.gates.bass.connect(driveIn).connect(shaper).connect(driveOut).connect(this.duck);

    // Pad: lowpass with slow LFO sweep → duck; reverb send off the filter.
    this.padFilter = ctx.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.Q.value = 0.6;
    this.padFilter.frequency.value = 560 + 760 * this.intensity;
    this.gates.pad.connect(this.padFilter).connect(this.duck);
    const padVerb = g(0.45);
    this.padFilter.connect(padVerb).connect(this.reverbIn);
    this.padLfo = ctx.createOscillator();
    this.padLfo.type = 'sine';
    this.padLfo.frequency.value = 0.07; // ~14 s sweep
    this.padLfoGain = g(240);
    this.padLfo.connect(this.padLfoGain).connect(this.padFilter.frequency);
    this.padLfo.start();

    // Arp: lowpass (intensity-opened) → trim → dry + delay + reverb.
    this.arpFilter = ctx.createBiquadFilter();
    this.arpFilter.type = 'lowpass';
    this.arpFilter.Q.value = 1.4;
    this.arpFilter.frequency.value = 750 + 3600 * this.intensity;
    this.arpTrim = g(0.5 + 0.6 * this.intensity);
    this.gates.arp.connect(this.arpFilter).connect(this.arpTrim).connect(this.dry);
    const arpDelay = g(0.3);
    this.arpTrim.connect(arpDelay).connect(this.delayIn);
    const arpVerb = g(0.18);
    this.arpTrim.connect(arpVerb).connect(this.reverbIn);

    // Lead: lowpass → trim → dry + delay + reverb.
    this.leadFilter = ctx.createBiquadFilter();
    this.leadFilter.type = 'lowpass';
    this.leadFilter.Q.value = 1.1;
    this.leadFilter.frequency.value = 1500 + 3200 * this.intensity;
    this.leadTrim = g(0.62 + 0.45 * this.intensity);
    this.gates.lead.connect(this.leadFilter).connect(this.leadTrim).connect(this.dry);
    const leadDelay = g(0.28);
    this.leadTrim.connect(leadDelay).connect(this.delayIn);
    const leadVerb = g(0.22);
    this.leadTrim.connect(leadVerb).connect(this.reverbIn);

    // FX (risers, swells, crashes, gameover bell).
    this.gates.fx.connect(this.dry);
    const fxDelay = g(0.12);
    this.gates.fx.connect(fxDelay).connect(this.delayIn);
    const fxVerb = g(0.3);
    this.gates.fx.connect(fxVerb).connect(this.reverbIn);

    this.allNodes = [
      this.master,
      this.compMakeup,
      this.comp,
      this.dry,
      this.duck,
      this.reverbIn,
      this.convolver,
      this.reverbOut,
      this.delayIn,
      this.delayOut,
      dL,
      dR,
      fL,
      fR,
      pL,
      pR,
      fb,
      ...LAYER_NAMES.map((n) => this.gates[n]),
      this.hatFilter,
      driveIn,
      shaper,
      driveOut,
      this.padFilter,
      this.padLfoGain,
      this.arpFilter,
      this.arpTrim,
      this.leadFilter,
      this.leadTrim,
      snareVerb,
      padVerb,
      arpDelay,
      arpVerb,
      leadDelay,
      leadVerb,
      fxDelay,
      fxVerb,
    ];

    this.lastTime = ctx.currentTime;
    this.appliedSection = this.sectionFor(0);
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  start(mode: MusicMode = this.mode): void {
    if (this.disposed) return;
    if (this.active) {
      if (mode !== this.mode) this.setMode(mode);
      return;
    }
    if (mode !== this.mode) {
      this.mode = mode;
      this.explicitIntensity = false;
    }
    if (!this.explicitIntensity) this.intensityTarget = MODE_INTENSITY[mode];
    this.intensity = this.intensityTarget;

    const now = this.ctx.currentTime;
    this.active = true;
    this.bar = 0;
    this.step = 0;
    this.lastLeadFreq = 0;
    this.leadPrevEnd = -1;
    this.sustained = [];
    this.voices = [];
    this.lastTime = now;
    this.appliedIntensity = -1; // force intensity params to apply on first update
    this.appliedSection = this.sectionFor(0);

    this.rampParam(this.master.gain, MASTER_GAIN, now, 0.22);
    this.snapGates(LAYER_TARGETS[this.appliedSection], now);
    this.nextStepTime = now + 0.08;

    this.update();
    if (this.timer === null) this.timer = startTimer(() => this.update());
  }

  stop(): void {
    if (this.disposed) return;
    if (this.timer !== null) {
      stopTimer(this.timer);
      this.timer = null;
    }
    this.bar = 0;
    this.step = 0;
    this.lastLeadFreq = 0;
    this.leadPrevEnd = -1;
    if (!this.active) return;
    this.active = false;
    const now = this.ctx.currentTime;
    this.rampParam(this.master.gain, 0, now, 0.15);
    // Cut every sounding voice just after the fade so a quick restart starts clean.
    for (const v of this.voices) {
      try {
        v.node.stop(now + 0.16);
      } catch {
        /* already stopped */
      }
    }
    this.voices = [];
    this.sustained = [];
  }

  setMode(mode: MusicMode): void {
    if (this.disposed) return;
    if (mode === this.mode) return;
    this.mode = mode;
    this.explicitIntensity = false;
    this.intensityTarget = MODE_INTENSITY[mode];
    this.bar = 0;
    this.step = 0;
    this.lastLeadFreq = 0;
    this.leadPrevEnd = -1;
    this.appliedSection = this.sectionFor(0);
    if (this.active) {
      const now = this.ctx.currentTime;
      this.fadeOutPads(now, CROSSFADE + 0.05);
      this.rampGates(LAYER_TARGETS[this.appliedSection], now, CROSSFADE);
      this.nextStepTime = Math.max(this.nextStepTime, now + 0.02);
    }
  }

  setIntensity(value: number): void {
    if (this.disposed) return;
    this.intensityTarget = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
    this.explicitIntensity = true;
  }

  update(): void {
    if (!this.active || this.disposed) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    this.updateIntensity(now);

    if (ctx.state !== 'running') {
      // Suspended/interrupted: hold the grid at the resumed "now" so nothing bursts on resume.
      this.nextStepTime = now + 0.06;
      return;
    }

    const horizon = now + LOOKAHEAD;
    let guard = 0;
    while (this.nextStepTime < horizon && guard++ < 8) {
      const stepDur = 60 / (BPM + TEMPO_LIFT * this.intensity) / 4;
      const t = Math.max(this.nextStepTime, now);
      this.scheduleStep(this.step, this.bar, t, stepDur);
      this.step += 1;
      if (this.step >= 16) {
        this.step = 0;
        this.bar += 1;
      }
      // Re-anchor on t (not +=) so a late/resumed tick resumes cleanly instead of stacking steps.
      this.nextStepTime = t + stepDur;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    try {
      this.padLfo.stop();
    } catch {
      /* ignore */
    }
    for (const n of this.allNodes) {
      try {
        n.disconnect();
      } catch {
        /* ignore */
      }
    }
  }

  // -------------------------------------------------------------------------
  // Param helpers
  // -------------------------------------------------------------------------

  private rampParam(param: AudioParam, value: number, when: number, dur: number): void {
    const t = Math.max(when, this.ctx.currentTime);
    const cur = param.value;
    holdParam(param, t);
    param.setValueAtTime(cur, t);
    param.linearRampToValueAtTime(value, t + Math.max(0.001, dur));
  }

  private smooth(param: AudioParam, value: number, now: number, tau: number): void {
    holdParam(param, now);
    param.setTargetAtTime(value, now, tau);
  }

  private rampGates(targets: Record<LayerName, number>, when: number, dur: number): void {
    for (const name of LAYER_NAMES) this.rampParam(this.gates[name].gain, targets[name], when, dur);
  }

  private snapGates(targets: Record<LayerName, number>, now: number): void {
    for (const name of LAYER_NAMES) {
      const p = this.gates[name].gain;
      holdParam(p, now);
      p.setValueAtTime(targets[name], now);
    }
  }

  /**
   * Section gates at a bar boundary: layers that jump up from silence open just before the
   * downbeat so the first kick/snare is not swallowed; everything else ramps gently.
   */
  private applySectionGates(section: Section, when: number): void {
    const targets = LAYER_TARGETS[section];
    const now = this.ctx.currentTime;
    for (const name of LAYER_NAMES) {
      const param = this.gates[name].gain;
      const target = targets[name];
      const cur = param.value;
      if (target - cur > 0.2) {
        const at = Math.max(now, when - 0.12);
        const dur = Math.max(0.02, when - at + 0.005);
        this.rampParam(param, target, at, dur);
      } else {
        this.rampParam(param, target, Math.max(when, now), 0.25);
      }
    }
  }

  private updateIntensity(now: number): void {
    const dt = Math.min(0.25, Math.max(0, now - this.lastTime));
    this.lastTime = now;
    if (dt > 0) {
      const k = 1 - Math.exp(-dt / 0.35);
      this.intensity += (this.intensityTarget - this.intensity) * k;
      if (Math.abs(this.intensityTarget - this.intensity) < 0.0005) this.intensity = this.intensityTarget;
    }
    if (this.appliedIntensity < 0 || Math.abs(this.intensity - this.appliedIntensity) > 0.003) {
      this.applyIntensity(now);
    }
  }

  private applyIntensity(now: number): void {
    const i = this.intensity;
    this.appliedIntensity = i;
    this.smooth(this.arpFilter.frequency, 750 + 3600 * i, now, 0.14);
    this.smooth(this.leadFilter.frequency, 1500 + 3200 * i, now, 0.14);
    this.smooth(this.padFilter.frequency, 560 + 760 * i, now, 0.14);
    this.smooth(this.hatFilter.frequency, 6500 + 2200 * i, now, 0.14);
    this.smooth(this.arpTrim.gain, 0.5 + 0.6 * i, now, 0.14);
    this.smooth(this.leadTrim.gain, 0.62 + 0.45 * i, now, 0.14);
  }

  // -------------------------------------------------------------------------
  // Arrangement
  // -------------------------------------------------------------------------

  private sectionFor(bar: number): Section {
    if (this.mode === 'menu') return 'menu';
    if (this.mode === 'gameover') return 'gameover';
    const c = ((bar % 32) + 32) % 32;
    if (c < 8) return 'B';
    if (c < 16) return 'C';
    if (c < 20) return 'Dbreak';
    if (c < 24) return 'Dlift';
    if (c < 28) return 'A1';
    return 'A2';
  }

  private scheduleStep(step: number, bar: number, t: number, stepDur: number): void {
    const mode = this.mode;
    const section = this.sectionFor(bar);

    if (step === 0 && section !== this.appliedSection) {
      this.appliedSection = section;
      this.applySectionGates(section, t);
    }

    if (step === 0) {
      if (this.voices.length > 48) this.voices = this.voices.filter((v) => v.end > t);
      const chord = mode === 'gameover' ? GAMEOVER_CHORDS[bar % 4] : CHORDS[bar % 8];
      this.pad(t, stepDur * 16, chord.pad, mode);
    }

    if (mode === 'run') this.runStep(step, bar, section, t, stepDur);
    else if (mode === 'menu') this.menuStep(step, bar, t, stepDur);
    else this.gameoverStep(step, bar, t, stepDur);
  }

  private runStep(step: number, bar: number, section: Section, t: number, sd: number): void {
    const cycle = bar % 32;
    const chord = CHORDS[bar % 8];
    const inten = this.intensity;
    const high = inten > HIGH_INTENSITY;

    // ---- Kick: 4-on-floor with syncopated ghosts ----
    if (section === 'B' || section === 'C' || section === 'Dlift' || section === 'A1' || section === 'A2') {
      if (step % 4 === 0) {
        this.kick(t, section === 'A1' ? 0.9 : 1, 1);
      } else if (section === 'C' && step === 14) {
        this.kick(t, 0.55, 0.55);
      } else if (section === 'C' && step === 7 && cycle % 2 === 0) {
        this.kick(t, 0.42, 0.4);
      } else if ((section === 'B' || section === 'Dlift') && step === 14 && bar % 2 === 1) {
        this.kick(t, 0.5, 0.5);
      } else if (section === 'A1' && step === 14 && bar % 4 === 3) {
        this.kick(t, 0.45, 0.45);
      } else if (section === 'A2' && step === 14) {
        this.kick(t, 0.5, 0.5);
      }
    }

    // ---- Snare on 2 & 4, fills at section boundaries ----
    const rollStart = (section === 'Dlift' && cycle === 23) || (section === 'A2' && cycle === 31);
    if (section === 'B' || section === 'C') {
      if (step === 4) this.snare(t, 1);
      else if (step === 12) this.snare(t, 0.95);
      else if (cycle === 7 && step >= 13) this.snare(t, 0.3 + (step - 13) * 0.12); // fill into C
    } else if (section === 'Dlift' || section === 'A2') {
      const sv = section === 'Dlift' ? 0.95 : 0.9;
      if (rollStart) {
        if (step >= 8) this.snare(t, 0.26 + (step - 8) * 0.075); // rising snare roll
        else if (step === 4) this.snare(t, sv);
      } else if (step === 4) {
        this.snare(t, sv);
      } else if (step === 12) {
        this.snare(t, sv * 0.94);
      }
    }

    // ---- Hats: 8ths/16ths, open offbeats in energetic sections, extra 16ths above 0.72 ----
    if (section === 'B') {
      if (step % 2 === 0) this.hat(t, step % 4 === 0 ? 0.85 : 0.62, false);
      else if (high) this.hat(t, 0.28, false);
    } else if (section === 'C') {
      if (step % 4 === 2) this.hat(t, 0.55 + 0.3 * inten, true);
      else if (step % 4 === 0) this.hat(t, 0.85, false);
      else this.hat(t, 0.42, false);
    } else if (section === 'Dlift' || section === 'A2') {
      if (step % 4 === 2) this.hat(t, 0.5 + 0.28 * inten, true);
      else if (step % 4 === 0) this.hat(t, 0.85, false);
      else if (section === 'Dlift' || high) this.hat(t, section === 'Dlift' ? 0.34 : 0.3, false);
    } else if (section === 'A1') {
      if (step % 2 === 0) this.hat(t, step % 4 === 0 ? 0.8 : 0.52, false);
      else if (high) this.hat(t, 0.26, false);
    }

    // ---- Bass: 16th root-locked pattern (8ths while building) ----
    if (section === 'B' || section === 'C' || section === 'Dlift' || section === 'A2') {
      const vel = step % 4 === 0 ? 1 : step % 2 === 0 ? 0.86 : 0.74;
      this.bass(t, chord.bass + BASS_PATTERN[step], sd * (step % 4 === 0 ? 0.92 : 0.8), vel);
    } else if (section === 'A1' && step % 2 === 0) {
      this.bass(t, chord.bass + BASS_PATTERN[step], sd * 1.65, step % 4 === 0 ? 0.95 : 0.8);
    }

    // ---- Arp: 16th plucks cycling chord tones an octave up (8ths in the break) ----
    if (section === 'Dbreak') {
      if (step % 2 === 0) {
        const idx = ARP_SLOW[(step / 2) % 8] % chord.arp.length;
        this.pluck(t, chord.arp[idx], step % 4 === 0 ? 0.85 : 0.68, sd * 3.0);
      }
    } else {
      const pat = section === 'C' ? ARP_PATTERN_C : ARP_PATTERN;
      const idx = pat[step] % chord.arp.length;
      let midi = chord.arp[idx];
      if (section === 'C' && (step === 6 || step === 14)) midi += 12; // sparkle at the bar's peak
      const vel = step % 4 === 0 ? 1 : step % 2 === 0 ? 0.8 : 0.64;
      this.pluck(t, midi, vel, Math.min(0.24, sd * 1.35));
    }

    // ---- Lead: 16-bar melody in B/C, sparse echoes in the break ----
    let notes: LeadNote[] | null = null;
    if (cycle < 16) notes = LEAD[cycle];
    else if (cycle < 20) notes = BREAK_LEAD[cycle - 16];
    if (notes) this.scheduleLeadNotes(notes, step, bar, t, sd);

    // ---- Ear candy: risers, reverse swells, crashes ----
    if (step === 0) {
      if (cycle === 19) this.riser(t, sd * 16, 0.22); // break → lift
      else if (cycle === 31) this.riser(t, sd * 16, 0.2); // build → cycle restart
      else if (cycle === 0 || cycle === 8 || cycle === 20) this.crash(t, cycle === 0 ? 0.11 : 0.13);
      else if (cycle === 28) this.crash(t, 0.08);
    } else if (step === 8 && (cycle === 7 || cycle === 15 || cycle === 23 || cycle === 27)) {
      this.swell(t, sd * 8, cycle === 23 ? 0.16 : 0.14);
    }
  }

  private menuStep(step: number, bar: number, t: number, sd: number): void {
    const chord = CHORDS[bar % 8];
    if (step === 0) this.kick(t, 0.62, 0.62);
    else if (step === 10 && bar % 2 === 1) this.kick(t, 0.3, 0);
    if (step === 4 || step === 12) this.hat(t, 0.5, false);
    if (step === 0 || step === 8) this.bass(t, chord.bass, sd * 7.0, 0.8);
    if (step % 2 === 0) {
      const idx = ARP_SLOW[(step / 2) % 8] % chord.arp.length;
      this.pluck(t, chord.arp[idx], step % 4 === 0 ? 0.8 : 0.62, sd * 3.2);
    }
    const frag = MENU_LEAD[bar % 8];
    if (frag) this.scheduleLeadNotes(frag, step, bar, t, sd, 0.85);
  }

  private gameoverStep(step: number, bar: number, t: number, sd: number): void {
    const chord = GAMEOVER_CHORDS[bar % 4];
    if (step === 0) this.bell(t, GAMEOVER_BELL[bar % 4]);
    if (step % 4 === 0) {
      const idx = [0, 1, 2, 3][step / 4] % chord.arp.length;
      this.pluck(t, chord.arp[idx], 0.72, sd * 5.2);
    }
  }

  private scheduleLeadNotes(notes: LeadNote[], step: number, bar: number, t: number, sd: number, velScale = 1): void {
    for (const n of notes) {
      if (n[0] !== step) continue;
      const abs = bar * 16 + step;
      const legato = this.leadPrevEnd === abs && this.lastLeadFreq > 0;
      const vel = (step % 4 === 0 ? 1 : step % 2 === 0 ? 0.9 : 0.82) * velScale;
      this.lead(t, n[2], n[1] * sd - 0.012, vel, legato);
      this.leadPrevEnd = abs + n[1];
      this.lastLeadFreq = midiToFreq(n[2]);
    }
  }

  // -------------------------------------------------------------------------
  // Instruments — every voice has a scheduled lifetime.
  // -------------------------------------------------------------------------

  /** Registers a source so stop() can silence everything still ringing. */
  private reg<T extends OscillatorNode | AudioBufferSourceNode>(src: T, end: number): T {
    this.voices.push({ node: src, end });
    return src;
  }

  private pumpDuck(t: number, amount: number): void {
    if (amount <= 0.2) return;
    const p = this.duck.gain;
    const floor = 1 - 0.58 * Math.min(1, amount);
    const at = Math.max(t, this.ctx.currentTime);
    const cur = p.value;
    holdParam(p, at);
    p.setValueAtTime(cur, at); // anchor the dip to the kick, not to the previous recovery ramp
    p.linearRampToValueAtTime(floor, at + 0.028);
    p.linearRampToValueAtTime(1, at + 0.3);
  }

  private kick(t: number, vel: number, pump: number): void {
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = vel;
    out.connect(this.gates.kick);

    const osc = this.reg(ctx.createOscillator(), t + 0.37);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.055);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.22);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.9, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.4, t + 0.1);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.34);
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + 0.37);

    const click = this.reg(ctx.createBufferSource(), t + 0.03);
    click.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.18 * vel, t);
    cg.gain.exponentialRampToValueAtTime(0.0008, t + 0.018);
    click.connect(hp).connect(cg).connect(out);
    click.start(t, Math.random() * 1.5);
    click.stop(t + 0.03);

    this.pumpDuck(t, pump);
  }

  private snare(t: number, vel: number): void {
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = vel;
    out.connect(this.gates.snare);

    // Filtered noise crack.
    const src = this.reg(ctx.createBufferSource(), t + 0.2);
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800;
    bp.Q.value = 0.7;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 600;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.linearRampToValueAtTime(0.5, t + 0.003);
    ng.gain.exponentialRampToValueAtTime(0.0008, t + 0.16);
    src.connect(bp).connect(hp).connect(ng).connect(out);
    src.start(t, Math.random() * 1.5);
    src.stop(t + 0.2);

    // Short triangle body.
    const osc = this.reg(ctx.createOscillator(), t + 0.12);
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(215, t);
    osc.frequency.exponentialRampToValueAtTime(150, t + 0.07);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.linearRampToValueAtTime(0.32, t + 0.004);
    og.gain.exponentialRampToValueAtTime(0.0008, t + 0.1);
    osc.connect(og).connect(out);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  private hat(t: number, vel: number, open: boolean): void {
    const ctx = this.ctx;
    const peak = (open ? 0.26 : 0.24) * vel;
    const decay = open ? 0.24 : 0.055;
    const src = this.reg(ctx.createBufferSource(), t + decay + 0.03);
    src.buffer = this.noiseBuffer;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0008, t + decay);
    src.connect(g).connect(this.gates.hat);
    src.start(t, Math.random() * 1.7);
    src.stop(t + decay + 0.03);
  }

  private bass(t: number, midi: number, dur: number, vel: number): void {
    const ctx = this.ctx;
    const freq = midiToFreq(midi);
    const base = 360 + 440 * this.intensity; // ~360–800 Hz base cutoff
    const peak = Math.min(base * 2.4, 1800);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 2.2;
    lp.frequency.setValueAtTime(peak, t);
    lp.frequency.exponentialRampToValueAtTime(base * 0.8, t + Math.min(0.2, dur + 0.03));

    const amp = ctx.createGain();
    const lvl = 0.52 * vel;
    const holdEnd = t + Math.max(0.02, dur - 0.03);
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.linearRampToValueAtTime(lvl, t + 0.006);
    amp.gain.setValueAtTime(lvl, holdEnd);
    amp.gain.linearRampToValueAtTime(0.0001, t + dur + 0.02);

    const saw = this.reg(ctx.createOscillator(), t + dur + 0.07);
    saw.type = 'sawtooth';
    saw.frequency.value = freq;
    saw.detune.value = -4;
    const sg = ctx.createGain();
    sg.gain.value = 0.55;
    const sq = this.reg(ctx.createOscillator(), t + dur + 0.07);
    sq.type = 'square';
    sq.frequency.value = freq;
    sq.detune.value = 5;
    const qg = ctx.createGain();
    qg.gain.value = 0.42;

    saw.connect(sg).connect(lp);
    sq.connect(qg).connect(lp);
    lp.connect(amp).connect(this.gates.bass);

    const end = t + dur + 0.07;
    saw.start(t);
    saw.stop(end);
    sq.start(t);
    sq.stop(end);
  }

  private pluck(t: number, midi: number, vel: number, decay: number): void {
    const ctx = this.ctx;
    const freq = midiToFreq(midi);
    const d = Math.max(0.08, decay);
    const amp = ctx.createGain();
    const peak = 0.22 * vel;
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.linearRampToValueAtTime(peak, t + 0.004);
    amp.gain.exponentialRampToValueAtTime(0.0008, t + d);
    amp.connect(this.gates.arp);

    const saw = this.reg(ctx.createOscillator(), t + d + 0.04);
    saw.type = 'sawtooth';
    saw.frequency.value = freq;
    saw.detune.value = -5;
    const sg = ctx.createGain();
    sg.gain.value = 0.6;
    const sq = this.reg(ctx.createOscillator(), t + d + 0.04);
    sq.type = 'square';
    sq.frequency.value = freq;
    sq.detune.value = 7;
    const qg = ctx.createGain();
    qg.gain.value = 0.32;
    saw.connect(sg).connect(amp);
    sq.connect(qg).connect(amp);

    const end = t + d + 0.04;
    saw.start(t);
    saw.stop(end);
    sq.start(t);
    sq.stop(end);
  }

  private pad(t: number, barDur: number, notes: number[], mode: MusicMode): void {
    const ctx = this.ctx;
    const slow = mode === 'gameover';
    const attack = slow ? 0.9 : mode === 'menu' ? 0.55 : 0.32;
    const release = slow ? 1.1 : 0.6;
    const peak = slow ? 0.75 : 0.85;
    const holdEnd = t + Math.max(attack + 0.05, barDur - 0.04);
    const end = holdEnd + release + 0.05;

    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.linearRampToValueAtTime(peak, t + attack);
    out.gain.setValueAtTime(peak, holdEnd);
    out.gain.linearRampToValueAtTime(0.0001, holdEnd + release);
    out.connect(this.gates.pad);

    const voices: OscillatorNode[] = [];
    const layers: ReadonlyArray<readonly [OscillatorType, number, number]> = [
      ['sawtooth', -8, -0.6],
      ['sawtooth', 8, 0.6],
      ['triangle', 0, 0],
    ];
    for (const midi of notes) {
      const f = midiToFreq(midi);
      for (const [type, detune, pan] of layers) {
        const osc = this.reg(ctx.createOscillator(), end);
        osc.type = type;
        osc.frequency.value = f;
        osc.detune.value = detune;
        const p = ctx.createStereoPanner();
        p.pan.value = pan;
        const vg = ctx.createGain();
        vg.gain.value = type === 'triangle' ? 0.075 : 0.055;
        osc.connect(vg).connect(p).connect(out);
        osc.start(t);
        osc.stop(end);
        voices.push(osc);
      }
    }
    // Keep track of ringing chords so stop()/setMode() can end them cleanly.
    this.sustained = this.sustained.filter((s) => s.end > t);
    this.sustained.push({
      out,
      end,
      stop: (when: number) => {
        for (const o of voices) {
          try {
            o.stop(when);
          } catch {
            /* already stopped */
          }
        }
      },
    });
  }

  private fadeOutPads(now: number, dur: number): void {
    for (const s of this.sustained) {
      try {
        holdParam(s.out.gain, now);
        const cur = s.out.gain.value;
        s.out.gain.setValueAtTime(cur, now);
        s.out.gain.linearRampToValueAtTime(0.0001, now + dur);
        s.stop(now + dur + 0.03);
      } catch {
        /* ignore */
      }
    }
    this.sustained = [];
  }

  private lead(t: number, midi: number, dur: number, vel: number, legato: boolean): void {
    const ctx = this.ctx;
    const freq = midiToFreq(midi);
    const from = legato && this.lastLeadFreq > 0 ? this.lastLeadFreq : freq;
    const peak = 0.32 * vel;
    const holdEnd = t + Math.max(0.03, dur - 0.02);
    const releaseEnd = holdEnd + 0.1;

    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.linearRampToValueAtTime(peak, t + 0.014);
    const sagEnd = t + Math.min(0.12, Math.max(0.03, dur * 0.6));
    out.gain.linearRampToValueAtTime(peak * 0.78, sagEnd);
    out.gain.setValueAtTime(peak * 0.78, Math.max(sagEnd + 0.005, holdEnd));
    out.gain.linearRampToValueAtTime(0.0001, releaseEnd);
    out.connect(this.gates.lead);

    const layers: ReadonlyArray<readonly [OscillatorType, number, number]> = [
      ['sawtooth', 0.5, -5],
      ['square', 0.3, 6],
      ['triangle', 0.25, 0],
    ];
    const oscs: OscillatorNode[] = [];
    for (const [type, level, detune] of layers) {
      const osc = this.reg(ctx.createOscillator(), releaseEnd + 0.03);
      osc.type = type;
      osc.detune.value = detune;
      osc.frequency.setValueAtTime(from, t);
      if (from !== freq) osc.frequency.exponentialRampToValueAtTime(freq, t + 0.06); // portamento
      const g = ctx.createGain();
      g.gain.value = level;
      osc.connect(g).connect(out);
      osc.start(t);
      osc.stop(releaseEnd + 0.03);
      oscs.push(osc);
    }

    // Delayed vibrato.
    const lfo = this.reg(ctx.createOscillator(), releaseEnd + 0.03);
    lfo.type = 'sine';
    lfo.frequency.value = 5.4;
    const lfoGain = ctx.createGain();
    const depth = freq * 0.0075;
    const vibStart = t + Math.min(0.16, dur * 0.4);
    const vibFull = Math.max(vibStart + 0.02, t + Math.min(0.42, dur));
    lfoGain.gain.setValueAtTime(0, t);
    lfoGain.gain.setValueAtTime(0, vibStart);
    lfoGain.gain.linearRampToValueAtTime(depth, vibFull);
    lfo.connect(lfoGain);
    for (const osc of oscs) lfoGain.connect(osc.frequency);
    lfo.start(t);
    lfo.stop(releaseEnd + 0.03);
  }

  private bell(t: number, midi: number): void {
    const ctx = this.ctx;
    const freq = midiToFreq(midi);
    const out = ctx.createGain();
    out.gain.value = 1;
    out.connect(this.gates.fx);
    const partials: ReadonlyArray<readonly [number, number, number]> = [
      [1, 0.28, 2.8],
      [2.0, 0.11, 1.9],
      [2.76, 0.06, 1.3],
      [5.4, 0.03, 0.65],
    ];
    for (const [ratio, level, decay] of partials) {
      const osc = this.reg(ctx.createOscillator(), t + decay + 0.05);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * ratio * 1.006, t);
      osc.frequency.exponentialRampToValueAtTime(freq * ratio, t + 0.06);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(level, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0006, t + decay);
      osc.connect(g).connect(out);
      osc.start(t);
      osc.stop(t + decay + 0.05);
    }
  }

  private riser(t: number, dur: number, gain: number): void {
    const ctx = this.ctx;
    const src = this.reg(ctx.createBufferSource(), t + dur + 0.1);
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.1;
    bp.frequency.setValueAtTime(350, t);
    bp.frequency.exponentialRampToValueAtTime(5200, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain * 0.35, t + dur * 0.55);
    g.gain.exponentialRampToValueAtTime(gain, t + dur - 0.02);
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.06);
    src.connect(bp).connect(g).connect(this.gates.fx);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.1);

    // Quiet pitched sweep underneath the noise.
    const osc = this.reg(ctx.createOscillator(), t + dur + 0.08);
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(110, t);
    osc.frequency.exponentialRampToValueAtTime(440, t + dur);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(500, t);
    lp.frequency.exponentialRampToValueAtTime(3000, t + dur);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.045, t + dur - 0.02);
    og.gain.linearRampToValueAtTime(0.0001, t + dur + 0.05);
    osc.connect(lp).connect(og).connect(this.gates.fx);
    osc.start(t);
    osc.stop(t + dur + 0.08);
  }

  private swell(t: number, dur: number, gain: number): void {
    const ctx = this.ctx;
    const src = this.reg(ctx.createBufferSource(), t + dur + 0.1);
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(1400, t);
    bp.frequency.exponentialRampToValueAtTime(6500, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + dur - 0.02);
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.06);
    src.connect(bp).connect(g).connect(this.gates.fx);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.1);
  }

  private crash(t: number, gain: number): void {
    const ctx = this.ctx;
    const src = this.reg(ctx.createBufferSource(), t + 0.65);
    src.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 5200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.6);
    src.connect(hp).connect(g).connect(this.gates.fx);
    src.start(t, Math.random() * 1.2);
    src.stop(t + 0.65);
  }
}
