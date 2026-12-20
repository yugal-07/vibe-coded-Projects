// NEONFALL — continuous hoverbike drivetrain synth (WebAudio, no assets).
//
// Graph (persistent bus):
//   [voice sum] -> waveshaper -> lowpass -> flutterGain -> masterGain -> bus (0.32) -> destination
//
// Voices (recreated per start(), since sources can only be started once):
//   core:   saw A + saw B (detuned) + sine sub  -> gains -> shaper
//   whine:  saw -> narrow bandpass -> gain -> shaper
//   thrust: white noise -> bandpass -> gain -> shaper
//   boost:  white noise -> highpass (~3kHz) -> gain -> shaper
//           sine boost whine -> gain -> shaper
//   flutter: sine LFO -> depth gain -> flutterGain.gain

interface Voices {
  oscA: OscillatorNode;
  oscB: OscillatorNode;
  sub: OscillatorNode;
  turbine: OscillatorNode;
  turbineFilter: BiquadFilterNode;
  turbineGain: GainNode;
  thrusterFilter: BiquadFilterNode;
  thrusterGain: GainNode;
  boostNoiseGain: GainNode;
  boostWhine: OscillatorNode;
  boostWhineGain: GainNode;
  lfo: OscillatorNode;
  lfoDepth: GainNode;
  sources: AudioScheduledSourceNode[];
  nodes: AudioNode[];
}

interface Targets {
  core: number;
  turbine: number;
  turbineGain: number;
  thrusterFreq: number;
  thrusterGain: number;
  boostGain: number;
  boostWhineFreq: number;
  boostWhineGain: number;
  lowpass: number;
  lfoFreq: number;
  flutterDepth: number;
}

const BUS_GAIN = 0.32;
const START_FADE = 0.3;
const STOP_FADE = 0.25;
/** Sources keep running slightly past the stop fade so it finishes cleanly. */
const STOP_DELAY = STOP_FADE + 0.05;
const NOISE_SECONDS = 2;
const BOOST_HP_FREQ = 3000;

function makeSaturatorCurve(): Float32Array<ArrayBuffer> {
  const n = 1025;
  const curve = new Float32Array(n);
  const drive = 1.6;
  const norm = Math.tanh(drive);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(drive * x) / norm;
  }
  return curve;
}

export class EngineSound {
  private readonly ctx: AudioContext;
  private readonly bus: GainNode;
  private readonly masterGain: GainNode;
  private readonly flutterGain: GainNode;
  private readonly lowpass: BiquadFilterNode;
  private readonly shaper: WaveShaperNode;

  private voices: Voices | null = null;
  /** Voices from a previous stop() fading out / awaiting their scheduled end. */
  private readonly retiring = new Set<Voices>();
  private noiseBuffer: AudioBuffer | null = null;
  private running = false;
  private disposed = false;

  private speed = 0;
  private boosting = false;
  private braking = false;

  constructor(ctx: AudioContext, destination: AudioNode) {
    this.ctx = ctx;

    this.bus = ctx.createGain();
    this.bus.gain.value = BUS_GAIN;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0;

    this.flutterGain = ctx.createGain();
    this.flutterGain.gain.value = 1;

    this.lowpass = ctx.createBiquadFilter();
    this.lowpass.type = 'lowpass';
    this.lowpass.frequency.value = 850;
    this.lowpass.Q.value = 0.8;

    this.shaper = ctx.createWaveShaper();
    this.shaper.curve = makeSaturatorCurve();
    this.shaper.oversample = '2x';

    this.shaper.connect(this.lowpass);
    this.lowpass.connect(this.flutterGain);
    this.flutterGain.connect(this.masterGain);
    this.masterGain.connect(this.bus);
    this.bus.connect(destination);
  }

  /** Start/resume engine loops (call after AudioContext is running). Idempotent. */
  start(): void {
    if (this.disposed || this.running) return;
    if (this.ctx.state === 'closed') return;

    const now = this.ctx.currentTime;

    // Any voices still fading from a previous stop() are cut now that we restart.
    for (const old of this.retiring) {
      old.oscA.onended = null;
      this.disposeVoices(old);
    }
    this.retiring.clear();

    this.running = true;
    this.voices = this.createVoices(now);
    this.rampMaster(1, START_FADE, now);
  }

  /** Fade out to silence and stop sources. Idempotent. */
  stop(): void {
    if (this.disposed || !this.running) return;
    this.running = false;

    const v = this.voices;
    this.voices = null;

    if (this.ctx.state === 'closed') {
      if (v) this.disposeVoices(v);
      return;
    }

    const now = this.ctx.currentTime;
    this.rampMaster(0, STOP_FADE, now);
    if (!v) return;

    // Sources stop just after the fade completes; the graph disconnects on ended.
    this.retiring.add(v);
    v.oscA.onended = () => {
      this.retiring.delete(v);
      this.disposeVoices(v);
    };
    for (const src of v.sources) src.stop(now + STOP_DELAY);
  }

  /** Update target state 0..1 speedNorm, boosting, braking. Safe before start(). */
  setSpeed(speedNorm: number, boosting: boolean, braking = false): void {
    if (this.disposed) return;
    const s = Number.isFinite(speedNorm) ? Math.min(1, Math.max(0, speedNorm)) : 0;
    const changed = s !== this.speed || boosting !== this.boosting || braking !== this.braking;
    this.speed = s;
    this.boosting = boosting;
    this.braking = braking;
    if (changed && this.running) this.applyTargets(this.ctx.currentTime);
  }

  /** All motion is AudioParam automation; no per-frame JS work needed. */
  update(_dt: number): void {}

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.running = false;

    const now = this.ctx.currentTime;
    const v = this.voices;
    this.voices = null;
    if (v) {
      if (this.ctx.state !== 'closed') {
        for (const src of v.sources) src.stop(now);
      }
      this.disposeVoices(v);
    }
    for (const old of this.retiring) {
      old.oscA.onended = null;
      this.disposeVoices(old);
    }
    this.retiring.clear();

    this.masterGain.disconnect();
    this.flutterGain.disconnect();
    this.lowpass.disconnect();
    this.shaper.disconnect();
    this.bus.disconnect();
    this.noiseBuffer = null;
  }

  private ensureNoiseBuffer(): AudioBuffer {
    if (this.noiseBuffer) return this.noiseBuffer;
    const sr = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(1, Math.floor(sr * NOISE_SECONDS), sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buf;
    return buf;
  }

  private computeTargets(): Targets {
    const s = this.speed;
    const boost = this.boosting;
    const brake = this.braking;
    const maxFreq = this.ctx.sampleRate * 0.45;
    return {
      core: (46 + 82 * s) * (boost ? 1.28 : 1) * (brake ? 0.88 : 1),
      turbine: (160 + 360 * s) * (boost ? 1.18 : 1) * (brake ? 0.92 : 1),
      turbineGain: 0.018 + 0.05 * s + (boost ? 0.02 : 0),
      thrusterFreq: (600 + 1600 * s) * (boost ? 1.18 : 1) * (brake ? 0.82 : 1),
      thrusterGain: 0.07 + 0.15 * s + (boost ? 0.07 : 0),
      boostGain: boost ? 0.1 + 0.04 * s : 0,
      boostWhineFreq: (620 + 520 * s) * (boost ? 1.25 : 1),
      boostWhineGain: boost ? 0.028 + 0.012 * s : 0,
      lowpass: Math.min((850 + 2600 * s) * (boost ? 1.2 : 1) * (brake ? 0.78 : 1), maxFreq),
      lfoFreq: (6 + 7 * s) * (boost ? 1.15 : 1),
      flutterDepth: 0.045 + 0.025 * s,
    };
  }

  private createVoices(now: number): Voices {
    const ctx = this.ctx;
    const t = this.computeTargets();
    const nodes: AudioNode[] = [];

    const track = <T extends AudioNode>(node: T): T => {
      nodes.push(node);
      return node;
    };
    const gain = (level: number): GainNode => {
      const g = track(ctx.createGain());
      g.gain.value = level;
      return g;
    };

    // Low engine core: two detuned saws + sine sub.
    const oscA = track(ctx.createOscillator());
    oscA.type = 'sawtooth';
    oscA.frequency.value = t.core;
    oscA.detune.value = -9;
    const oscB = track(ctx.createOscillator());
    oscB.type = 'sawtooth';
    oscB.frequency.value = t.core;
    oscB.detune.value = 11;
    const sub = track(ctx.createOscillator());
    sub.type = 'sine';
    sub.frequency.value = t.core * 0.5;
    const subGain = gain(0.2);

    oscA.connect(gain(0.16)).connect(this.shaper);
    oscB.connect(gain(0.14)).connect(this.shaper);
    sub.connect(subGain).connect(this.shaper);

    // Mid turbine whine: saw through a narrow bandpass that tracks the pitch.
    const turbine = track(ctx.createOscillator());
    turbine.type = 'sawtooth';
    turbine.frequency.value = t.turbine;
    const turbineFilter = track(ctx.createBiquadFilter());
    turbineFilter.type = 'bandpass';
    turbineFilter.frequency.value = t.turbine;
    turbineFilter.Q.value = 6;
    const turbineGain = gain(t.turbineGain);

    turbine.connect(turbineFilter).connect(turbineGain).connect(this.shaper);

    // Thruster noise: shared looping white noise buffer through a bandpass.
    const noise = this.ensureNoiseBuffer();
    const thruster = track(ctx.createBufferSource());
    thruster.buffer = noise;
    thruster.loop = true;
    const thrusterFilter = track(ctx.createBiquadFilter());
    thrusterFilter.type = 'bandpass';
    thrusterFilter.frequency.value = t.thrusterFreq;
    thrusterFilter.Q.value = 0.9;
    const thrusterGain = gain(t.thrusterGain);

    thruster.connect(thrusterFilter).connect(thrusterGain).connect(this.shaper);

    // Boost whoosh: decorrelated noise layer above ~3kHz.
    const boostNoise = track(ctx.createBufferSource());
    boostNoise.buffer = noise;
    boostNoise.loop = true;
    const boostFilter = track(ctx.createBiquadFilter());
    boostFilter.type = 'highpass';
    boostFilter.frequency.value = BOOST_HP_FREQ;
    boostFilter.Q.value = 0.7;
    const boostNoiseGain = gain(t.boostGain);

    boostNoise.connect(boostFilter).connect(boostNoiseGain).connect(this.shaper);

    // Subtle boost whine that rises with speed.
    const boostWhine = track(ctx.createOscillator());
    boostWhine.type = 'sine';
    boostWhine.frequency.value = t.boostWhineFreq;
    const boostWhineGain = gain(t.boostWhineGain);

    boostWhine.connect(boostWhineGain).connect(this.shaper);

    // Amplitude flutter LFO, routed to flutterGain.gain (not the fading master gain).
    const lfo = track(ctx.createOscillator());
    lfo.type = 'sine';
    lfo.frequency.value = t.lfoFreq;
    const lfoDepth = gain(t.flutterDepth);
    lfo.connect(lfoDepth);
    lfoDepth.connect(this.flutterGain.gain);

    oscA.start(now);
    oscB.start(now);
    sub.start(now);
    turbine.start(now);
    thruster.start(now);
    // Start the boost noise a quarter-buffer in so the two noise layers don't correlate.
    boostNoise.start(now, NOISE_SECONDS * 0.25);
    boostWhine.start(now);
    lfo.start(now);

    // The lowpass is on the persistent bus and keeps its old automation timeline,
    // so snap it to the current target instead of gliding in from the last run.
    this.lowpass.frequency.cancelScheduledValues(now);
    this.lowpass.frequency.setValueAtTime(t.lowpass, now);

    const sources: AudioScheduledSourceNode[] = [
      oscA,
      oscB,
      sub,
      turbine,
      thruster,
      boostNoise,
      boostWhine,
      lfo,
    ];
    return {
      oscA,
      oscB,
      sub,
      turbine,
      turbineFilter,
      turbineGain,
      thrusterFilter,
      thrusterGain,
      boostNoiseGain,
      boostWhine,
      boostWhineGain,
      lfo,
      lfoDepth,
      sources,
      nodes,
    };
  }

  private applyTargets(now: number): void {
    const v = this.voices;
    if (!v) return;
    const t = this.computeTargets();
    const pitchTau = 0.1;

    v.oscA.frequency.setTargetAtTime(t.core, now, pitchTau);
    v.oscB.frequency.setTargetAtTime(t.core, now, pitchTau);
    v.sub.frequency.setTargetAtTime(t.core * 0.5, now, pitchTau);
    v.turbine.frequency.setTargetAtTime(t.turbine, now, pitchTau);
    v.turbineFilter.frequency.setTargetAtTime(t.turbine, now, pitchTau);
    v.turbineGain.gain.setTargetAtTime(t.turbineGain, now, 0.12);
    v.thrusterFilter.frequency.setTargetAtTime(t.thrusterFreq, now, 0.12);
    v.thrusterGain.gain.setTargetAtTime(t.thrusterGain, now, 0.12);
    v.boostNoiseGain.gain.setTargetAtTime(t.boostGain, now, 0.08);
    v.boostWhine.frequency.setTargetAtTime(t.boostWhineFreq, now, 0.12);
    v.boostWhineGain.gain.setTargetAtTime(t.boostWhineGain, now, 0.08);
    this.lowpass.frequency.setTargetAtTime(t.lowpass, now, 0.12);
    v.lfo.frequency.setTargetAtTime(t.lfoFreq, now, 0.15);
    v.lfoDepth.gain.setTargetAtTime(t.flutterDepth, now, 0.15);
  }

  private rampMaster(target: number, duration: number, now: number): void {
    const g = this.masterGain.gain;
    // Sample the live value before cancelling so an in-flight ramp doesn't snap.
    const current = g.value;
    g.cancelScheduledValues(now);
    g.setValueAtTime(current, now);
    g.linearRampToValueAtTime(target, now + duration);
  }

  private disposeVoices(v: Voices): void {
    v.oscA.onended = null;
    for (const node of v.nodes) node.disconnect();
  }
}
