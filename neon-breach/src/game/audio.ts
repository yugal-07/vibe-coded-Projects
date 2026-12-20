import type { WeaponId } from './constants';

/**
 * All sound is synthesized with WebAudio — no audio files to download.
 * Gunfire, impacts and UI ticks are short procedural bursts; the music bed is
 * a slow-motion synth pad, sub pulse and a sparse arpeggio.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private noiseBuffer!: AudioBuffer;
  private delaySend: DelayNode | null = null;
  private musicTimer: number | null = null;
  private nextStepTime = 0;
  private step = 0;
  private musicStarted = false;
  private masterVolume = 0.7;
  private muted = false;

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    try {
      this.ctx = new Ctor();
    } catch {
      this.ctx = null;
      return;
    }
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.masterVolume;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 22;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.18;
    this.master.connect(compressor);
    compressor.connect(ctx.destination);

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 0.9;
    this.sfxBus.connect(this.master);

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.5;
    this.musicBus.connect(this.master);

    // One second of white noise, reused by every noise-based effect.
    const len = Math.floor(ctx.sampleRate * 1.2);
    this.noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  setVolume(volume01: number): void {
    this.masterVolume = Math.max(0, Math.min(1, volume01));
    if (this.ctx && !this.muted) {
      this.master.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.03);
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume, this.ctx.currentTime, 0.03);
    return this.muted;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  // ------------------------------------------------------------------ helpers

  private now(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  private noise(duration: number, gain: number, filterType: BiquadFilterType, freq: number, q: number, when = 0, attack = 0.002): AudioBufferSourceNode | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const t = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.sfxBus);
    src.start(t, Math.random() * 0.5);
    src.stop(t + duration + 0.03);
    return src;
  }

  private tone(
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    duration: number,
    gain: number,
    when = 0,
    attack = 0.003,
    destination?: AudioNode,
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(g);
    g.connect(destination ?? this.sfxBus);
    osc.start(t);
    osc.stop(t + duration + 0.04);
  }

  // ------------------------------------------------------------------ weapons

  shoot(kind: WeaponId = 'pulse'): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;

    if (kind === 'breacher') {
      this.noise(0.22, 0.7, 'lowpass', 900, 0.5);
      this.noise(0.07, 0.5, 'bandpass', 1700, 0.7);
      this.tone('sine', 130, 34, 0.28, 0.75);
      this.tone('sawtooth', 76, 30, 0.16, 0.2);
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 4200;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.3, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
      src.connect(hp);
      hp.connect(g);
      g.connect(this.sfxBus);
      src.start(t, Math.random() * 0.3);
      src.stop(t + 0.05);
      return;
    }

    if (kind === 'rail') {
      this.noise(0.16, 0.32, 'highpass', 3800, 0.6);
      this.noise(0.4, 0.16, 'bandpass', 1400, 1.4, 0.01, 0.01);
      this.tone('sawtooth', 2100, 240, 0.24, 0.2);
      this.tone('sine', 96, 34, 0.3, 0.6);
      this.tone('triangle', 620, 1600, 0.12, 0.1, 0.01);
      return;
    }

    // Body: filtered noise burst
    this.noise(0.11, 0.52, 'bandpass', 1250, 0.7);
    this.noise(0.045, 0.4, 'highpass', 3400, 0.5);
    this.noise(0.32, 0.12, 'lowpass', 380, 0.4, 0.01, 0.005);

    // Thump
    this.tone('sine', 150, 44, 0.15, 0.55);
    this.tone('square', 82, 42, 0.07, 0.12);

    // Sharp mechanical click layered on top
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 5200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.022);
    src.connect(hp);
    hp.connect(g);
    g.connect(this.sfxBus);
    src.start(t, Math.random() * 0.3);
    src.stop(t + 0.04);
  }

  emptyClick(): void {
    this.tone('square', 1400, 800, 0.035, 0.09);
    this.noise(0.025, 0.12, 'highpass', 4000, 0.5);
  }

  reload(part: string): void {
    if (!this.ctx) return;
    if (part === 'eject') {
      this.noise(0.06, 0.24, 'bandpass', 1900, 1.2);
      this.tone('triangle', 420, 260, 0.09, 0.14, 0.02);
    } else if (part === 'insert') {
      this.noise(0.05, 0.3, 'bandpass', 1100, 1.5);
      this.tone('square', 240, 180, 0.07, 0.12, 0.03);
    } else if (part === 'charge') {
      this.noise(0.05, 0.28, 'highpass', 2800, 0.7);
      this.noise(0.07, 0.2, 'bandpass', 1500, 1.2, 0.07);
    } else if (part === 'done') {
      this.tone('sine', 880, 1320, 0.08, 0.1, 0, 0.01);
    }
  }

  // ------------------------------------------------------------------ combat

  hit(crit: boolean): void {
    if (!this.ctx) return;
    if (crit) {
      this.tone('sine', 1750, 2350, 0.07, 0.2);
      this.tone('triangle', 2600, 3000, 0.05, 0.1, 0.025);
      this.noise(0.04, 0.14, 'highpass', 5200, 0.5);
    } else {
      this.noise(0.045, 0.22, 'bandpass', 2600, 2.2);
      this.tone('square', 720, 560, 0.035, 0.06);
    }
  }

  kill(big: boolean): void {
    if (!this.ctx) return;
    if (big) {
      this.noise(1.1, 0.7, 'lowpass', 600, 0.4, 0, 0.005);
      this.noise(0.5, 0.4, 'bandpass', 900, 0.6);
      this.tone('sine', 110, 28, 0.9, 0.8);
      this.tone('sawtooth', 220, 40, 0.5, 0.18);
      this.noise(0.5, 0.3, 'highpass', 3000, 0.5, 0.05);
    } else {
      this.noise(0.36, 0.42, 'lowpass', 1100, 0.6);
      this.noise(0.16, 0.26, 'bandpass', 1900, 0.7, 0.01);
      this.tone('sine', 120, 36, 0.34, 0.5);
      this.tone('sawtooth', 190, 46, 0.24, 0.12, 0.02);
    }
  }

  enemyShoot(): void {
    if (!this.ctx) return;
    this.tone('sawtooth', 620, 150, 0.22, 0.16);
    this.tone('sine', 240, 72, 0.26, 0.2);
    this.noise(0.16, 0.1, 'bandpass', 1200, 1.5);
  }

  zap(): void {
    if (!this.ctx) return;
    this.tone('sawtooth', 1200, 300, 0.12, 0.13);
    this.noise(0.09, 0.18, 'highpass', 2400, 0.8);
  }

  hurt(): void {
    if (!this.ctx) return;
    this.noise(0.22, 0.32, 'lowpass', 520, 0.8);
    this.tone('sine', 130, 58, 0.24, 0.38);
    this.tone('sawtooth', 180, 80, 0.16, 0.12);
  }

  pickup(power = false): void {
    if (!this.ctx) return;
    if (power) {
      this.tone('triangle', 440, 660, 0.1, 0.16);
      this.tone('triangle', 660, 990, 0.1, 0.16, 0.06);
      this.tone('sine', 990, 1480, 0.18, 0.16, 0.12);
      this.noise(0.25, 0.08, 'highpass', 3200, 1.2, 0.02, 0.08);
      return;
    }
    this.tone('sine', 660, 990, 0.09, 0.16);
    this.tone('sine', 990, 1480, 0.12, 0.14, 0.07);
  }

  dash(): void {
    if (!this.ctx) return;
    this.noise(0.2, 0.26, 'bandpass', 1100, 1.1, 0, 0.01);
    this.noise(0.12, 0.14, 'highpass', 2800, 0.8);
    this.tone('sine', 320, 920, 0.16, 0.12);
  }

  jump(): void {
    this.noise(0.12, 0.07, 'bandpass', 600, 0.8);
    this.tone('sine', 180, 260, 0.1, 0.05);
  }

  land(): void {
    this.noise(0.16, 0.2, 'lowpass', 260, 0.7);
    this.tone('sine', 90, 46, 0.16, 0.2);
  }

  footstep(sprint: boolean): void {
    if (!this.ctx) return;
    this.noise(0.055, sprint ? 0.085 : 0.055, 'lowpass', 340 + Math.random() * 100, 0.9);
    this.tone('sine', 74, 48, 0.055, 0.045);
  }

  spawnPortal(): void {
    if (!this.ctx) return;
    this.tone('sawtooth', 70, 180, 0.55, 0.06);
    this.noise(0.5, 0.08, 'bandpass', 800, 2.5, 0, 0.25);
  }

  uiClick(): void {
    this.tone('triangle', 900, 1350, 0.06, 0.08);
  }

  waveStart(): void {
    if (!this.ctx) return;
    // Dark two-note alarm sting
    this.tone('sawtooth', 73.4, 73.4, 0.9, 0.13, 0, 0.08);
    this.tone('sawtooth', 110, 110, 0.9, 0.09, 0.14, 0.08);
    this.tone('sine', 55, 46, 1.1, 0.24, 0, 0.05);
    this.noise(0.7, 0.08, 'bandpass', 2200, 1.2, 0.05, 0.1);
  }

  waveClear(): void {
    if (!this.ctx) return;
    const notes = [293.66, 440, 587.33, 880];
    notes.forEach((f, i) => this.tone('triangle', f, f, 0.34, 0.11, i * 0.085, 0.015));
    this.tone('sine', 146.8, 146.8, 0.8, 0.12, 0, 0.06);
  }

  end(win: boolean): void {
    if (!this.ctx) return;
    if (win) {
      const notes = [220, 329.63, 440, 659.25, 880];
      notes.forEach((f, i) => this.tone('triangle', f, f, 0.9, 0.12, i * 0.13, 0.03));
      this.tone('sine', 110, 110, 1.8, 0.2, 0, 0.1);
    } else {
      this.tone('sawtooth', 220, 55, 1.4, 0.16, 0, 0.03);
      this.tone('sine', 110, 38, 1.6, 0.3, 0, 0.03);
      this.noise(1.0, 0.18, 'lowpass', 500, 0.5, 0.05);
    }
  }

  // ------------------------------------------------------------------ music

  startMusic(): void {
    if (!this.ctx || this.musicStarted) return;
    this.musicStarted = true;
    const ctx = this.ctx;

    // Feedback delay for the arpeggio.
    const delay = ctx.createDelay(1.0);
    delay.delayTime.value = 0.375;
    const fb = ctx.createGain();
    fb.gain.value = 0.36;
    const wet = ctx.createGain();
    wet.gain.value = 0.28;
    delay.connect(fb);
    fb.connect(delay);
    delay.connect(wet);
    wet.connect(this.musicBus);
    this.delaySend = delay;

    // Warm pad chord (D minor 9).
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 460;
    padFilter.Q.value = 0.6;
    const padGain = ctx.createGain();
    padGain.gain.value = 0.0001;
    padGain.gain.linearRampToValueAtTime(0.24, ctx.currentTime + 4.5);
    padFilter.connect(padGain);
    padGain.connect(this.musicBus);

    const padNotes = [73.42, 110.0, 146.83, 174.61, 220.0, 261.63];
    padNotes.forEach((freq, i) => {
      for (const detune of [-7, 7]) {
        const osc = ctx.createOscillator();
        osc.type = i < 2 ? 'sawtooth' : 'triangle';
        osc.frequency.value = freq;
        osc.detune.value = detune;
        const g = ctx.createGain();
        g.gain.value = i < 2 ? 0.22 : 0.12;
        osc.connect(g);
        g.connect(padFilter);
        osc.start();
      }
    });

    // Slow filter sweep for movement.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.055;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 170;
    lfo.connect(lfoGain);
    lfoGain.connect(padFilter.frequency);
    lfo.start();

    // Sub pulse
    const subGain = ctx.createGain();
    subGain.gain.value = 0.0001;
    subGain.gain.linearRampToValueAtTime(0.3, ctx.currentTime + 2.5);
    subGain.connect(this.musicBus);
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = 36.71;
    sub.connect(subGain);
    sub.start();

    this.nextStepTime = ctx.currentTime + 0.15;
    this.musicTimer = window.setInterval(() => this.scheduleMusic(), 70);
  }

  private scheduleMusic(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const stepDur = 0.3; // 100 bpm eighth notes
    const bassPattern = [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 1];
    const arp = [293.66, 349.23, 440.0, 523.25, 440.0, 392.0, 349.23, 293.66, 261.63, 349.23, 440.0, 587.33, 523.25, 440.0, 349.23, 329.63];
    const bassNotes = [36.71, 36.71, 43.65, 32.7];

    // Schedule a little ahead of the audio clock.
    while (this.nextStepTime < ctx.currentTime + 0.22) {
      const t = this.nextStepTime;
      const s = this.step;
      const bar = Math.floor(s / 16) % 4;

      if (bassPattern[s % 16]) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = bassNotes[bar]! * 2;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(240, t);
        filter.frequency.exponentialRampToValueAtTime(90, t + 0.25);
        filter.Q.value = 3;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.14, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
        osc.connect(filter);
        filter.connect(g);
        g.connect(this.musicBus);
        osc.start(t);
        osc.stop(t + 0.3);
      }

      const everyOther = s % 2 === 0;
      if (everyOther) {
        const idx = Math.floor(s / 2) % arp.length;
        const freq = arp[idx]!;
        // Drop the arp an octave in the second half of each 4-bar phrase.
        const octave = bar === 3 ? 0.5 : 1;
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = freq * octave;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.085, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
        osc.connect(g);
        g.connect(this.musicBus);
        if (this.delaySend) g.connect(this.delaySend);
        osc.start(t);
        osc.stop(t + 0.3);
      }

      this.step++;
      this.nextStepTime += stepDur;
    }
  }
}
