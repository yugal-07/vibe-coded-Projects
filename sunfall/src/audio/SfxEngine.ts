/**
 * NEONFALL — synthesized sound effects.
 *
 * Every effect is generated at runtime from oscillators, filtered noise and a
 * shared light reverb / echo send. No audio files are used.
 *
 * Signal flow:
 *   voices -> sfx out group -> bus (0.45) -> limiter-ish compressor -> destination
 *                         \--> reverb send -> convolver -> wet -> compressor
 *                         \--> delay send  -> delay/lowpass/feedback -> wet -> compressor
 *
 * The compressor sits near 0 dBFS on purpose: Chrome/Firefox add automatic
 * makeup gain, so peak-heavy hits land around ~0.7 while quiet blips stay soft.
 *
 * Every public method is a no-op when the context is not running or after
 * dispose(), and is guarded so audio errors can never break gameplay.
 */

const BUS_GAIN = 0.45;
const MIN_FREQ = 20;
const MAX_FREQ = 16000;

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function clampFreq(f: number): number {
  return Math.max(MIN_FREQ, Math.min(MAX_FREQ, f));
}

function createNoiseBuffer(ctx: BaseAudioContext, seconds = 1.5): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

function createReverbImpulse(ctx: BaseAudioContext, seconds = 1.2, decay = 2.6): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      const x = i / length;
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - x, decay);
    }
  }
  return impulse;
}

function createDistortionCurve(amount = 20): Float32Array<ArrayBuffer> {
  const n = 1024;
  const curve = new Float32Array(n);
  const drive = Math.max(0.1, amount * 0.25);
  const norm = Math.tanh(drive);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = Math.tanh(drive * x) / norm;
  }
  return curve;
}

/** Attack -> optional hold -> exponential release to silence. Never throws on positive peaks. */
function applyEnvelope(
  param: AudioParam,
  start: number,
  duration: number,
  peak: number,
  attack = 0.004,
  release = duration * 0.6,
): void {
  const end = start + duration;
  const a = Math.max(0.001, Math.min(attack, duration * 0.5));
  const r = Math.max(0.004, Math.min(release, duration - a));
  const level = Math.max(0.0005, peak);
  param.setValueAtTime(0, start);
  param.linearRampToValueAtTime(level, start + a);
  const relStart = end - r;
  if (relStart > start + a + 0.0005) param.setValueAtTime(level, relStart);
  param.exponentialRampToValueAtTime(0.0001, end);
}

function cleanupSource(src: AudioScheduledSourceNode, nodes: AudioNode[]): void {
  src.onended = () => {
    try {
      src.disconnect();
      for (const n of nodes) n.disconnect();
    } catch {
      /* already disconnected */
    }
  };
}

interface ToneOpts {
  type?: OscillatorType;
  freq: number;
  endFreq?: number;
  startTime: number;
  duration: number;
  gain?: number;
  attack?: number;
  release?: number;
  detune?: number;
  glide?: number;
}

function playTone(ctx: AudioContext, dest: AudioNode, o: ToneOpts): void {
  const duration = Math.max(0.02, o.duration);
  const end = o.startTime + duration;
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(clampFreq(o.freq), o.startTime);
  if (o.detune) osc.detune.setValueAtTime(o.detune, o.startTime);
  if (o.endFreq !== undefined && o.endFreq !== o.freq) {
    const glideEnd = Math.max(o.startTime + 0.005, o.startTime + (o.glide ?? duration));
    osc.frequency.exponentialRampToValueAtTime(clampFreq(o.endFreq), Math.min(glideEnd, end));
  }
  const g = ctx.createGain();
  applyEnvelope(g.gain, o.startTime, duration, o.gain ?? 0.2, o.attack, o.release);
  osc.connect(g);
  g.connect(dest);
  osc.start(o.startTime);
  osc.stop(end + 0.03);
  cleanupSource(osc, [g]);
}

interface NoiseOpts {
  startTime: number;
  duration: number;
  gain?: number;
  filterType?: BiquadFilterType;
  freq?: number;
  endFreq?: number;
  q?: number;
  attack?: number;
  release?: number;
}

function playNoise(ctx: AudioContext, dest: AudioNode, buffer: AudioBuffer, o: NoiseOpts): void {
  const duration = Math.max(0.02, o.duration);
  const t0 = o.startTime;
  const end = t0 + duration;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  src.loopStart = 0;
  src.loopEnd = buffer.duration;

  let tail: AudioNode = src;
  let filter: BiquadFilterNode | null = null;
  if (o.filterType) {
    const f = ctx.createBiquadFilter();
    f.type = o.filterType;
    f.Q.setValueAtTime(o.q ?? 0.8, t0);
    f.frequency.setValueAtTime(clampFreq(o.freq ?? 1000), t0);
    if (o.endFreq !== undefined && o.endFreq !== o.freq) {
      f.frequency.exponentialRampToValueAtTime(clampFreq(o.endFreq), end);
    }
    src.connect(f);
    tail = f;
    filter = f;
  }
  const g = ctx.createGain();
  applyEnvelope(g.gain, t0, duration, o.gain ?? 0.25, o.attack, o.release);
  tail.connect(g);
  g.connect(dest);
  src.start(t0, Math.random() * Math.max(0.0001, buffer.duration - 0.0001));
  src.stop(end + 0.03);
  cleanupSource(src, filter ? [filter, g] : [g]);
}

function makeDistortion(ctx: AudioContext, dest: AudioNode, amount = 16, postGain = 0.5): WaveShaperNode {
  const ws = ctx.createWaveShaper();
  ws.curve = createDistortionCurve(amount);
  ws.oversample = '2x';
  const post = ctx.createGain();
  post.gain.value = postGain;
  ws.connect(post);
  post.connect(dest);
  return ws;
}

function makeFilter(
  ctx: AudioContext,
  dest: AudioNode,
  type: BiquadFilterType,
  freq: number,
  q = 0.8,
): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = clampFreq(freq);
  f.Q.value = q;
  f.connect(dest);
  return f;
}

/** Bell-ish chime: fundamental + octave shimmer + inharmonic partial. */
function playBell(
  ctx: AudioContext,
  dest: AudioNode,
  freq: number,
  start: number,
  duration: number,
  gain: number,
): void {
  playTone(ctx, dest, { type: 'sine', freq, startTime: start, duration, gain, attack: 0.002, release: duration * 0.88 });
  playTone(ctx, dest, {
    type: 'triangle',
    freq: freq * 2,
    startTime: start,
    duration: duration * 0.55,
    gain: gain * 0.2,
    attack: 0.002,
    release: duration * 0.5,
  });
  playTone(ctx, dest, {
    type: 'sine',
    freq: freq * 2.76,
    startTime: start,
    duration: duration * 0.4,
    gain: gain * 0.16,
    attack: 0.001,
    release: duration * 0.36,
  });
}

// Crystalline scale (semitone offsets from D5-ish base) for chained pickups: 13 notes
// covering two octaves, with two extra notes available for the answering tone.
const PICKUP_SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28, 31, 33];
const PICKUP_BASE = 74;

export class SfxEngine {
  private readonly ctx: AudioContext;
  private readonly bus: GainNode;
  private readonly comp: DynamicsCompressorNode;
  private readonly revIn: GainNode;
  private readonly delayIn: GainNode;
  private readonly wetNodes: AudioNode[] = [];
  private noise: AudioBuffer | null = null;
  private disposed = false;

  constructor(ctx: AudioContext, destination: AudioNode) {
    this.ctx = ctx;
    this.bus = ctx.createGain();
    this.bus.gain.value = BUS_GAIN;

    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -3;
    this.comp.knee.value = 3;
    this.comp.ratio.value = 12;
    this.comp.attack.value = 0.002;
    this.comp.release.value = 0.15;
    this.bus.connect(this.comp);
    this.comp.connect(destination);

    this.revIn = ctx.createGain();
    this.revIn.gain.value = 1;
    this.delayIn = ctx.createGain();
    this.delayIn.gain.value = 1;

    // Wet paths are optional: if any node is unavailable the dry bus still works.
    try {
      const conv = ctx.createConvolver();
      conv.buffer = createReverbImpulse(ctx, 1.2, 2.6);
      const revWet = ctx.createGain();
      revWet.gain.value = 0.34;
      this.revIn.connect(conv);
      conv.connect(revWet);
      revWet.connect(this.comp);
      this.wetNodes.push(conv, revWet);

      const delay = ctx.createDelay(0.5);
      delay.delayTime.value = 0.16;
      const fb = ctx.createGain();
      fb.gain.value = 0.26;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2600;
      const dWet = ctx.createGain();
      dWet.gain.value = 0.3;
      this.delayIn.connect(delay);
      delay.connect(lp);
      lp.connect(dWet);
      dWet.connect(this.comp);
      lp.connect(fb);
      fb.connect(delay);
      this.wetNodes.push(delay, fb, lp, dWet);
    } catch {
      /* wet path unavailable — dry bus still works */
    }
  }

  // ---------------------------------------------------------------- internals

  private canPlay(): boolean {
    return !this.disposed && this.ctx.state === 'running';
  }

  private guard(fn: () => void): void {
    if (!this.canPlay()) return;
    try {
      fn();
    } catch {
      /* audio must never crash gameplay */
    }
  }

  private now(): number {
    return this.ctx.currentTime + 0.005;
  }

  private noiseBuffer(): AudioBuffer {
    if (!this.noise) this.noise = createNoiseBuffer(this.ctx, 1.5);
    return this.noise;
  }

  /** Per-call output group feeding the dry bus plus optional reverb / delay sends. */
  private out(reverb = 0, delay = 0): GainNode {
    const g = this.ctx.createGain();
    g.connect(this.bus);
    if (reverb > 0) {
      const s = this.ctx.createGain();
      s.gain.value = reverb;
      g.connect(s);
      s.connect(this.revIn);
    }
    if (delay > 0) {
      const s = this.ctx.createGain();
      s.gain.value = delay;
      g.connect(s);
      s.connect(this.delayIn);
    }
    return g;
  }

  // ----------------------------------------------------------------- public API

  /** Crystalline two-tone blip; pitch climbs with chain step 0..12 and folds back gently above. */
  pickup(step = 0): void {
    this.guard(() => {
      const ctx = this.ctx;
      const t = this.now();
      const out = this.out(0.22, 0.16);

      const s = Math.max(0, Math.round(Number.isFinite(step) ? step : 0));
      const k = ((s % 24) + 24) % 24;
      const idx = k <= 12 ? k : 24 - k;
      const f1 = midiToFreq(PICKUP_BASE + PICKUP_SCALE[idx]);
      const f2 = midiToFreq(PICKUP_BASE + PICKUP_SCALE[idx + 2]);
      const taper = 1 - idx * 0.02;

      playTone(ctx, out, { type: 'sine', freq: f1, startTime: t, duration: 0.105, gain: 0.16, attack: 0.004, release: 0.085 });
      playTone(ctx, out, { type: 'triangle', freq: f1 * 2, startTime: t, duration: 0.065, gain: 0.045 * taper, attack: 0.003, release: 0.055 });
      playTone(ctx, out, { type: 'sine', freq: f2, startTime: t + 0.055, duration: 0.125, gain: 0.145 * taper, attack: 0.004, release: 0.1 });
      playTone(ctx, out, { type: 'triangle', freq: f2 * 2, startTime: t + 0.055, duration: 0.075, gain: 0.038 * taper, attack: 0.003, release: 0.065 });
    });
  }

  /** Fast doppler pass-by whoosh (panned bandpass noise sweep) + bright ping. */
  nearMiss(): void {
    this.guard(() => {
      const ctx = this.ctx;
      const t = this.now();
      const noise = this.noiseBuffer();
      const out = this.out(0.24, 0);

      const pan = ctx.createStereoPanner();
      pan.pan.setValueAtTime(-0.6, t);
      pan.pan.linearRampToValueAtTime(0.6, t + 0.27);
      pan.connect(out);

      playNoise(ctx, pan, noise, { startTime: t, duration: 0.12, gain: 0.2, filterType: 'bandpass', freq: 320, endFreq: 2700, q: 1.5, attack: 0.03, release: 0.08 });
      playNoise(ctx, pan, noise, { startTime: t + 0.1, duration: 0.18, gain: 0.34, filterType: 'bandpass', freq: 2800, endFreq: 420, q: 1.25, attack: 0.018, release: 0.14 });
      playNoise(ctx, out, noise, { startTime: t + 0.04, duration: 0.16, gain: 0.08, filterType: 'highpass', freq: 2400, q: 0.7, attack: 0.03, release: 0.1 });

      // Bright ping timed with the pass-by
      playTone(ctx, out, { type: 'sine', freq: 2093, startTime: t + 0.075, duration: 0.16, gain: 0.12, attack: 0.002, release: 0.14 });
      playTone(ctx, out, { type: 'triangle', freq: 3136, startTime: t + 0.075, duration: 0.11, gain: 0.045, attack: 0.002, release: 0.1 });
    });
  }

  /** Airy swish + two-note rising ping. */
  cleanHop(): void {
    this.guard(() => {
      const ctx = this.ctx;
      const t = this.now();
      const noise = this.noiseBuffer();
      const out = this.out(0.22, 0.12);

      playNoise(ctx, out, noise, { startTime: t, duration: 0.17, gain: 0.24, filterType: 'bandpass', freq: 1100, endFreq: 4600, q: 0.9, attack: 0.035, release: 0.11 });
      playNoise(ctx, out, noise, { startTime: t, duration: 0.12, gain: 0.08, filterType: 'highpass', freq: 4000, q: 0.7, attack: 0.02, release: 0.08 });

      playTone(ctx, out, { type: 'triangle', freq: midiToFreq(88), startTime: t + 0.02, duration: 0.09, gain: 0.13, attack: 0.003, release: 0.075 });
      playTone(ctx, out, { type: 'sine', freq: midiToFreq(88), startTime: t + 0.02, duration: 0.09, gain: 0.1, attack: 0.003, release: 0.075 });
      playTone(ctx, out, { type: 'triangle', freq: midiToFreq(93), startTime: t + 0.085, duration: 0.13, gain: 0.14, attack: 0.003, release: 0.11 });
      playTone(ctx, out, { type: 'sine', freq: midiToFreq(105), startTime: t + 0.085, duration: 0.1, gain: 0.05, attack: 0.002, release: 0.09 });
    });
  }

  /** Heavy body impact: 120->38 Hz sub drop, saturated noise burst, metallic crunch. Must feel costly. */
  hit(): void {
    this.guard(() => {
      const ctx = this.ctx;
      const t = this.now();
      const noise = this.noiseBuffer();
      const out = this.out(0.26, 0);

      // Sub weight
      playTone(ctx, out, { type: 'sine', freq: 120, endFreq: 38, startTime: t, duration: 0.55, gain: 0.72, attack: 0.003, release: 0.49 });

      // Saturated body + noise burst
      const dist = makeDistortion(ctx, out, 24, 0.42);
      const bodyLp = makeFilter(ctx, dist, 'lowpass', 1500, 0.9);
      bodyLp.frequency.setValueAtTime(1500, t);
      bodyLp.frequency.exponentialRampToValueAtTime(170, t + 0.32);
      playTone(ctx, bodyLp, { type: 'sawtooth', freq: 95, endFreq: 34, startTime: t, duration: 0.4, gain: 0.24, attack: 0.002, release: 0.34 });
      playTone(ctx, bodyLp, { type: 'square', freq: 62, endFreq: 30, startTime: t, duration: 0.28, gain: 0.14, attack: 0.002, release: 0.24, detune: -14 });
      const noiseLp = makeFilter(ctx, dist, 'lowpass', 2600, 1.1);
      noiseLp.frequency.setValueAtTime(2600, t);
      noiseLp.frequency.exponentialRampToValueAtTime(240, t + 0.3);
      playNoise(ctx, noiseLp, noise, { startTime: t, duration: 0.36, gain: 0.4, attack: 0.002, release: 0.3 });

      // Metallic crunch: inharmonic partials + resonant crack
      const metal = [347, 521, 811, 1213, 1699];
      metal.forEach((f, i) => {
        playTone(ctx, out, {
          type: i % 2 === 0 ? 'square' : 'triangle',
          freq: f,
          startTime: t + 0.004,
          duration: 0.1 + i * 0.025,
          gain: 0.065 - i * 0.008,
          attack: 0.001,
          release: 0.085 + i * 0.02,
        });
      });
      playNoise(ctx, out, noise, { startTime: t, duration: 0.17, gain: 0.17, filterType: 'bandpass', freq: 3600, endFreq: 1100, q: 5, attack: 0.001, release: 0.145 });
    });
  }

  /** Glitchy downward zap + stepped square + alternating alarm chirp. */
  shieldBreak(): void {
    this.guard(() => {
      const ctx = this.ctx;
      const t = this.now();
      const noise = this.noiseBuffer();
      const out = this.out(0.3, 0.08);

      // Descending zap
      const dist = makeDistortion(ctx, out, 14, 0.34);
      const hp = makeFilter(ctx, dist, 'highpass', 140, 0.7);
      playTone(ctx, hp, { type: 'sawtooth', freq: 1500, endFreq: 82, startTime: t, duration: 0.3, gain: 0.22, attack: 0.002, release: 0.25 });
      playTone(ctx, hp, { type: 'square', freq: 1120, endFreq: 64, startTime: t, duration: 0.3, gain: 0.12, attack: 0.002, release: 0.25, detune: 11 });

      // Stepped square glitch + tiny noise ticks (bit-crush feel)
      const steps = [990, 740, 520, 380, 240, 150];
      const zt = t + 0.03;
      const glitch = ctx.createOscillator();
      glitch.type = 'square';
      steps.forEach((f, i) => glitch.frequency.setValueAtTime(f, zt + i * 0.035));
      const gg = ctx.createGain();
      applyEnvelope(gg.gain, zt, 0.2, 0.06, 0.002, 0.05);
      glitch.connect(gg);
      gg.connect(out);
      glitch.start(zt);
      glitch.stop(zt + 0.25);
      cleanupSource(glitch, [gg]);
      for (let i = 0; i < 4; i++) {
        playNoise(ctx, out, noise, { startTime: zt + i * 0.035, duration: 0.032, gain: 0.11, filterType: 'bandpass', freq: 2600 - i * 380, q: 3, attack: 0.001, release: 0.026 });
      }

      // Alarm chirp: alternating two-tone
      const ct = t + 0.27;
      for (let i = 0; i < 3; i++) {
        const f = i % 2 === 0 ? 1318.5 : 987.8;
        playTone(ctx, out, { type: 'square', freq: f, startTime: ct + i * 0.088, duration: 0.075, gain: 0.095, attack: 0.003, release: 0.03 });
        playTone(ctx, out, { type: 'triangle', freq: f, startTime: ct + i * 0.088, duration: 0.08, gain: 0.09, attack: 0.003, release: 0.035 });
      }
    });
  }

  /** Servo chirp + light upward whoosh. */
  jump(): void {
    this.guard(() => {
      const ctx = this.ctx;
      const t = this.now();
      const noise = this.noiseBuffer();
      const out = this.out(0.16, 0);

      // Servo chirp
      const bp = makeFilter(ctx, out, 'bandpass', 1300, 1.6);
      playTone(ctx, bp, { type: 'sawtooth', freq: 300, endFreq: 920, startTime: t, duration: 0.11, gain: 0.13, attack: 0.004, release: 0.07 });
      playTone(ctx, out, { type: 'triangle', freq: 600, endFreq: 1840, startTime: t, duration: 0.1, gain: 0.1, attack: 0.004, release: 0.07 });

      // Light upward whoosh
      playNoise(ctx, out, noise, { startTime: t, duration: 0.17, gain: 0.2, filterType: 'bandpass', freq: 650, endFreq: 3400, q: 1.1, attack: 0.035, release: 0.1 });
    });
  }

  /** Soft thud + short noise puff. */
  land(): void {
    this.guard(() => {
      const ctx = this.ctx;
      const t = this.now();
      const noise = this.noiseBuffer();
      const out = this.out(0.1, 0);

      playTone(ctx, out, { type: 'sine', freq: 115, endFreq: 52, startTime: t, duration: 0.16, gain: 0.5, attack: 0.003, release: 0.14 });
      playTone(ctx, out, { type: 'triangle', freq: 190, endFreq: 70, startTime: t, duration: 0.12, gain: 0.16, attack: 0.003, release: 0.105 });
      playNoise(ctx, out, noise, { startTime: t, duration: 0.13, gain: 0.24, filterType: 'lowpass', freq: 1100, endFreq: 280, q: 0.9, attack: 0.004, release: 0.105 });
    });
  }

  /** Ignition: upward noise sweep, sub drop, bright detuned saw riser. */
  boostStart(): void {
    this.guard(() => {
      const ctx = this.ctx;
      const t = this.now();
      const noise = this.noiseBuffer();
      const out = this.out(0.24, 0.06);

      // Sub drop
      playTone(ctx, out, { type: 'sine', freq: 105, endFreq: 34, startTime: t, duration: 0.65, gain: 0.6, attack: 0.006, release: 0.52 });

      // Noise ignition sweeps upward
      playNoise(ctx, out, noise, { startTime: t, duration: 0.58, gain: 0.3, filterType: 'bandpass', freq: 150, endFreq: 4000, q: 1.0, attack: 0.1, release: 0.26 });
      playNoise(ctx, out, noise, { startTime: t + 0.05, duration: 0.45, gain: 0.11, filterType: 'highpass', freq: 1200, endFreq: 6500, q: 0.7, attack: 0.14, release: 0.2 });

      // Bright detuned saw riser through opening lowpass + light drive
      const dist = makeDistortion(ctx, out, 8, 0.6);
      const lp = makeFilter(ctx, dist, 'lowpass', 650, 1.8);
      lp.frequency.setValueAtTime(650, t);
      lp.frequency.exponentialRampToValueAtTime(6500, t + 0.55);
      for (const det of [-9, 0, 9]) {
        playTone(ctx, lp, { type: 'sawtooth', freq: 220, endFreq: 1046.5, startTime: t + 0.02, duration: 0.63, gain: 0.07, attack: 0.09, release: 0.24, detune: det });
      }
      playTone(ctx, out, { type: 'triangle', freq: 880, endFreq: 2637, startTime: t + 0.08, duration: 0.54, gain: 0.06, attack: 0.12, release: 0.22 });
    });
  }

  /** Sector transition reward: add9 chord swell + bell arpeggio + riser. */
  gate(): void {
    this.guard(() => {
      const ctx = this.ctx;
      const t = this.now();
      const noise = this.noiseBuffer();
      const out = this.out(0.42, 0.26);

      // A major add9 swell: A3 E4 A4 B4 C#5 E5
      const filter = makeFilter(ctx, out, 'lowpass', 900, 0.8);
      filter.frequency.setValueAtTime(900, t);
      filter.frequency.exponentialRampToValueAtTime(5200, t + 0.34);
      filter.frequency.exponentialRampToValueAtTime(2200, t + 1.14);
      const chord = [57, 64, 69, 71, 73, 76];
      chord.forEach((m, i) => {
        const f = midiToFreq(m);
        playTone(ctx, filter, { type: 'sawtooth', freq: f, startTime: t, duration: 1.2, gain: 0.05, attack: 0.14, release: 0.76, detune: -7 - i });
        playTone(ctx, filter, { type: 'triangle', freq: f, startTime: t + i * 0.008, duration: 1.16, gain: 0.052, attack: 0.1, release: 0.74, detune: 7 });
      });
      playTone(ctx, out, { type: 'sine', freq: midiToFreq(45), startTime: t, duration: 1.08, gain: 0.2, attack: 0.08, release: 0.5 });

      // Riser
      playNoise(ctx, out, noise, { startTime: t, duration: 0.86, gain: 0.17, filterType: 'bandpass', freq: 280, endFreq: 6800, q: 1.1, attack: 0.4, release: 0.3 });

      // Bell arpeggio + top shimmer
      const arp = [81, 85, 88, 93, 95, 100];
      arp.forEach((m, i) => {
        playBell(ctx, out, midiToFreq(m), t + 0.12 + i * 0.1, 0.5 - i * 0.015, 0.115);
      });
      playBell(ctx, out, midiToFreq(105), t + 0.62, 0.48, 0.07);
    });
  }

  /** Energy refill: fast ascending 4-note arpeggio + sparkle + zip. */
  cell(): void {
    this.guard(() => {
      const ctx = this.ctx;
      const t = this.now();
      const noise = this.noiseBuffer();
      const out = this.out(0.22, 0.18);

      // E5 G5 B5 E6
      [76, 79, 83, 88].forEach((m, i) => {
        playBell(ctx, out, midiToFreq(m), t + i * 0.052, 0.14, 0.12);
      });
      [96, 100, 103, 108].forEach((m, i) => {
        playBell(ctx, out, midiToFreq(m), t + 0.1 + i * 0.03, 0.11, 0.04);
      });
      playNoise(ctx, out, noise, { startTime: t, duration: 0.15, gain: 0.06, filterType: 'highpass', freq: 2800, endFreq: 6500, q: 0.8, attack: 0.03, release: 0.09 });
    });
  }

  /** Warm chord up-swell with sparkle. */
  shield(): void {
    this.guard(() => {
      const ctx = this.ctx;
      const t = this.now();
      const out = this.out(0.38, 0.06);

      // Warm A major swell: A3 E4 A4 C#5
      const filter = makeFilter(ctx, out, 'lowpass', 600, 0.7);
      filter.frequency.setValueAtTime(600, t);
      filter.frequency.exponentialRampToValueAtTime(2800, t + 0.18);
      filter.frequency.exponentialRampToValueAtTime(1500, t + 0.42);
      [57, 64, 69, 73].forEach((m, i) => {
        const f = midiToFreq(m);
        const st = t + i * 0.014;
        playTone(ctx, filter, { type: 'triangle', freq: f, startTime: st, duration: 0.42, gain: 0.095, attack: 0.09, release: 0.26 });
        playTone(ctx, filter, { type: 'sine', freq: f * 2, startTime: st, duration: 0.36, gain: 0.04, attack: 0.08, release: 0.22, detune: 5 });
      });
      playTone(ctx, out, { type: 'sine', freq: midiToFreq(45), startTime: t, duration: 0.4, gain: 0.16, attack: 0.06, release: 0.24 });

      [93, 97, 100, 105].forEach((m, i) => {
        playBell(ctx, out, midiToFreq(m), t + 0.1 + i * 0.045, 0.15, 0.05);
      });
    });
  }

  /** Power-down: descending distorted saw 220->30 Hz + sub impact + noise wash. */
  gameOver(): void {
    this.guard(() => {
      const ctx = this.ctx;
      const t = this.now();
      const noise = this.noiseBuffer();
      const out = this.out(0.32, 0.08);

      // Big sub impact
      playTone(ctx, out, { type: 'sine', freq: 95, endFreq: 28, startTime: t, duration: 0.85, gain: 0.72, attack: 0.004, release: 0.72 });

      // Descending distorted saw power-down
      const dist = makeDistortion(ctx, out, 20, 0.4);
      const lp = makeFilter(ctx, dist, 'lowpass', 2400, 1.5);
      lp.frequency.setValueAtTime(2400, t);
      lp.frequency.exponentialRampToValueAtTime(260, t + 1.2);
      playTone(ctx, lp, { type: 'sawtooth', freq: 220, endFreq: 30, startTime: t, duration: 1.22, gain: 0.26, attack: 0.004, release: 0.36 });
      playTone(ctx, lp, { type: 'sawtooth', freq: 220, endFreq: 30, startTime: t, duration: 1.22, gain: 0.2, attack: 0.004, release: 0.36, detune: 15 });
      playTone(ctx, lp, { type: 'square', freq: 110, endFreq: 20, startTime: t, duration: 1.12, gain: 0.1, attack: 0.004, release: 0.34, detune: -9 });

      // Noise wash
      playNoise(ctx, out, noise, { startTime: t, duration: 1.5, gain: 0.28, filterType: 'lowpass', freq: 2600, endFreq: 160, q: 0.9, attack: 0.01, release: 0.98 });
      playNoise(ctx, out, noise, { startTime: t, duration: 0.18, gain: 0.18, filterType: 'highpass', freq: 1800, q: 0.7, attack: 0.002, release: 0.15 });

      // Final low drone
      playTone(ctx, out, { type: 'sine', freq: 55, endFreq: 24, startTime: t + 0.5, duration: 1.0, gain: 0.3, attack: 0.15, release: 0.5 });
    });
  }

  /** step 3,2,1 = crisp beep; step 0 = higher, longer GO tone. */
  countdown(step: number): void {
    this.guard(() => {
      const ctx = this.ctx;
      const t = this.now();
      const out = this.out(0.18, 0);
      if (step > 0) {
        // Crisp A5 beep
        playTone(ctx, out, { type: 'square', freq: 880, startTime: t, duration: 0.14, gain: 0.12, attack: 0.002, release: 0.05 });
        playTone(ctx, out, { type: 'sine', freq: 880, startTime: t, duration: 0.15, gain: 0.19, attack: 0.002, release: 0.055 });
        playTone(ctx, out, { type: 'sine', freq: 1760, startTime: t, duration: 0.12, gain: 0.055, attack: 0.002, release: 0.05 });
      } else {
        // GO — higher, longer: D6 + A6 with a small lift
        const f = 1174.66;
        playTone(ctx, out, { type: 'sine', freq: f, startTime: t, duration: 0.5, gain: 0.19, attack: 0.003, release: 0.2 });
        playTone(ctx, out, { type: 'square', freq: f, startTime: t, duration: 0.46, gain: 0.1, attack: 0.003, release: 0.16 });
        playTone(ctx, out, { type: 'sawtooth', freq: f, startTime: t, duration: 0.46, gain: 0.06, attack: 0.003, release: 0.16, detune: 8 });
        playTone(ctx, out, { type: 'sine', freq: 1760, startTime: t, duration: 0.46, gain: 0.095, attack: 0.003, release: 0.18 });
        playTone(ctx, out, { type: 'triangle', freq: 2349.3, startTime: t + 0.02, duration: 0.36, gain: 0.045, attack: 0.004, release: 0.16 });
        playNoise(ctx, out, this.noiseBuffer(), { startTime: t, duration: 0.24, gain: 0.055, filterType: 'highpass', freq: 2500, q: 0.7, attack: 0.01, release: 0.18 });
      }
    });
  }

  /** Subtle crisp UI blip. */
  uiClick(): void {
    this.guard(() => {
      const ctx = this.ctx;
      const t = this.now();
      const out = this.out(0.06, 0);
      playTone(ctx, out, { type: 'triangle', freq: 1250, endFreq: 900, startTime: t, duration: 0.045, gain: 0.13, attack: 0.001, release: 0.036 });
      playTone(ctx, out, { type: 'sine', freq: 2500, startTime: t, duration: 0.024, gain: 0.05, attack: 0.001, release: 0.02 });
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const nodes: AudioNode[] = [this.bus, this.comp, this.revIn, this.delayIn, ...this.wetNodes];
    for (const n of nodes) {
      try {
        n.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    this.wetNodes.length = 0;
    this.noise = null;
  }
}
