// Per-frame HUD renderer. Writes DOM only when cached values change.

import { formatDistance, formatMultiplier, formatScore, formatTime } from '../core/format';
import type { ScoreEvent } from '../core/types';
import { PopupLayer } from './Popups';

export interface HudFrame {
  score: number;
  multiplier: number;
  chain: number;
  chainRatio: number; // 0..1 timer remaining
  distance: number; // meters
  sectorIndex: number; // zero-based
  sectorName: string;
  sectorProgress: number; // 0..1
  shards: number;
  time: number; // seconds
  speedKmh: number; // already converted
  boost: number; // 0..100
  boosting: boolean;
  braking: boolean;
  shield: number; // 0..shieldMax
  shieldMax: number;
  hintVisible: boolean;
  reducedMotion?: boolean;
}

const PULSE_MS = 180;
const SPEED_MAX_KMH = 100;
const HINT_DEFAULT = 'SHIFT / W TO SPRINT';

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Percentage width rounded to one decimal, as 0..100. */
function pct(v: number): number {
  return Math.round(clamp01(v) * 1000) / 10;
}

function byId(id: string): HTMLElement | null {
  return document.getElementById(id);
}

export class HudController {
  readonly popups: PopupLayer;

  private readonly hudEl: HTMLElement | null;
  private readonly sectorIndexEl: HTMLElement | null;
  private readonly sectorNameEl: HTMLElement | null;
  private readonly sectorProgressEl: HTMLElement | null;
  private readonly distanceEl: HTMLElement | null;
  private readonly scoreEl: HTMLElement | null;
  private readonly multiplierEl: HTMLElement | null;
  private readonly chainBarEl: HTMLElement | null;
  private readonly chainLabelEl: HTMLElement | null;
  private readonly shardsEl: HTMLElement | null;
  private readonly timeEl: HTMLElement | null;
  private readonly boostLabelEl: HTMLElement | null;
  private readonly boostFillEl: HTMLElement | null;
  private readonly boostStateEl: HTMLElement | null;
  private readonly boostGaugeEl: HTMLElement | null;
  private readonly speedEl: HTMLElement | null;
  private readonly speedFillEl: HTMLElement | null;
  private readonly speedModeEl: HTMLElement | null;
  private readonly speedBlockEl: HTMLElement | null;
  private readonly shieldEl: HTMLElement | null;
  private readonly hintEl: HTMLElement | null;

  private reducedMotion = false;

  // Caches. NaN / null means "never written".
  private lastScoreRounded = NaN;
  private lastMultiplier = NaN;
  private lastChainPct = NaN;
  private lastChainFloor = NaN;
  private lastChainMult = NaN;
  private lastDecaying: boolean | null = null;
  private lastDistance = NaN;
  private lastSectorIndex = NaN;
  private lastSectorNameRaw: string | null = null;
  private lastSectorPct = NaN;
  private lastShards = NaN;
  private lastTimeTenths = NaN;
  private lastBoostRounded = NaN;
  private lastBoostPct = NaN;
  private lastBoostState: string | null = null;
  private lastBoosting: boolean | null = null;
  private lastBraking: boolean | null = null;
  private lastBoostFull: boolean | null = null;
  private lastHot: boolean | null = null;
  private lastBlaze: boolean | null = null;
  private lastSpeedRounded = NaN;
  private lastSpeedPct = NaN;
  private lastSpeedMode: string | null = null;
  private lastSpeedBoosting: boolean | null = null;
  private lastShield = NaN;
  private lastShieldMax = NaN;
  private lastShieldCritical: boolean | null = null;
  private lastHintHidden: boolean | null = null;

  private readonly pulseTimers = new Map<HTMLElement, number>();

  constructor() {
    this.hudEl = byId('hud');
    this.sectorIndexEl = byId('hud-sector-index');
    this.sectorNameEl = byId('hud-sector-name');
    this.sectorProgressEl = byId('hud-sector-progress');
    this.distanceEl = byId('hud-distance');
    this.scoreEl = byId('hud-score');
    this.multiplierEl = byId('hud-multiplier');
    this.chainBarEl = byId('hud-chain-bar');
    this.chainLabelEl = byId('hud-chain-label');
    this.shardsEl = byId('hud-shards');
    this.timeEl = byId('hud-time');
    this.boostLabelEl = byId('hud-boost-label');
    this.boostFillEl = byId('hud-boost-fill');
    this.boostStateEl = byId('hud-boost-state');
    this.boostGaugeEl = this.boostFillEl?.closest('.hud-gauge--boost') ?? this.boostFillEl?.parentElement?.parentElement ?? null;
    this.speedEl = byId('hud-speed');
    this.speedFillEl = byId('hud-speed-fill');
    this.speedModeEl = byId('hud-speed-mode');
    this.speedBlockEl = this.speedEl?.closest('.hud-speed') ?? this.speedEl?.parentElement?.parentElement ?? null;
    this.shieldEl = byId('hud-shield');
    this.hintEl = byId('hud-hint');

    const popupLayer = byId('popup-layer');
    const banner = byId('sector-banner');
    this.popups = new PopupLayer(popupLayer ?? document.createElement('div'), banner);
  }

  show(): void {
    this.hudEl?.classList.add('is-active');
    this.hudEl?.setAttribute('aria-hidden', 'false');
  }

  hide(): void {
    this.hudEl?.classList.remove('is-active');
    this.hudEl?.setAttribute('aria-hidden', 'true');
    this.popups.clear();
  }

  reset(): void {
    this.popups.clear();

    for (const [el, id] of this.pulseTimers) {
      window.clearTimeout(id);
      el.classList.remove('is-bumped');
    }
    this.pulseTimers.clear();

    if (this.scoreEl) {
      this.scoreEl.textContent = '0';
      this.scoreEl.classList.remove('is-bumped');
    }
    if (this.multiplierEl) {
      this.multiplierEl.textContent = '×1';
      this.multiplierEl.classList.remove('is-hot', 'is-blaze');
    }
    if (this.chainBarEl) {
      this.chainBarEl.style.width = '0%';
      this.chainBarEl.classList.remove('is-decaying');
    }
    if (this.chainLabelEl) this.chainLabelEl.textContent = 'CHAIN 0';
    if (this.distanceEl) this.distanceEl.textContent = '0 m';
    if (this.sectorIndexEl) this.sectorIndexEl.textContent = '01';
    if (this.sectorNameEl) this.sectorNameEl.textContent = 'SUN GATE';
    if (this.sectorProgressEl) this.sectorProgressEl.style.width = '0%';
    if (this.shardsEl) this.shardsEl.textContent = '0';
    if (this.timeEl) this.timeEl.textContent = '0:00.0';

    if (this.boostLabelEl) this.boostLabelEl.textContent = '100';
    if (this.boostFillEl) this.boostFillEl.style.width = '100%';
    if (this.boostStateEl) this.boostStateEl.textContent = HINT_DEFAULT;
    this.boostGaugeEl?.classList.remove('is-boosting', 'is-braking', 'is-full');

    if (this.speedEl) this.speedEl.textContent = '000';
    if (this.speedFillEl) this.speedFillEl.style.width = '0%';
    if (this.speedModeEl) this.speedModeEl.textContent = 'STEADY';
    this.speedBlockEl?.classList.remove('is-boosting');

    if (this.shieldEl) {
      this.shieldEl.classList.remove('is-critical');
      this.renderShieldPips(3, 3);
    }
    this.hintEl?.classList.remove('is-hidden');

    this.invalidateCache();
  }

  update(frame: HudFrame): void {
    this.reducedMotion = frame.reducedMotion === true;

    // Score + multiplier.
    const multRounded = Math.max(1, Math.round(frame.multiplier));
    const prevMult = this.lastMultiplier;
    const multChanged = multRounded !== prevMult;
    if (multChanged) {
      this.lastMultiplier = multRounded;
      if (this.multiplierEl) this.multiplierEl.textContent = formatMultiplier(multRounded);
      if (!Number.isNaN(prevMult) && multRounded > prevMult) this.pulse(this.scoreEl);
    }
    const hot = multRounded >= 5;
    if (hot !== this.lastHot) {
      this.lastHot = hot;
      this.multiplierEl?.classList.toggle('is-hot', hot);
    }
    const blaze = multRounded >= 8;
    if (blaze !== this.lastBlaze) {
      this.lastBlaze = blaze;
      this.multiplierEl?.classList.toggle('is-blaze', blaze);
    }

    const scoreRounded = Math.round(frame.score);
    if (scoreRounded !== this.lastScoreRounded) {
      this.lastScoreRounded = scoreRounded;
      if (this.scoreEl) this.scoreEl.textContent = formatScore(scoreRounded);
    }

    // Chain.
    const chainPct = pct(frame.chainRatio);
    if (chainPct !== this.lastChainPct) {
      this.lastChainPct = chainPct;
      if (this.chainBarEl) this.chainBarEl.style.width = `${chainPct}%`;
    }
    const chainFloor = Math.max(0, Math.floor(frame.chain));
    if (chainFloor !== this.lastChainFloor || multRounded !== this.lastChainMult) {
      this.lastChainFloor = chainFloor;
      this.lastChainMult = multRounded;
      if (this.chainLabelEl) this.chainLabelEl.textContent = `CHAIN ${chainFloor} // ×${multRounded}`;
    }
    const decaying = frame.chainRatio <= 0 && frame.chain > 0;
    if (decaying !== this.lastDecaying) {
      this.lastDecaying = decaying;
      this.chainBarEl?.classList.toggle('is-decaying', decaying);
    }

    // Sector + distance.
    const sectorIdx = Math.max(0, Math.floor(frame.sectorIndex));
    if (sectorIdx !== this.lastSectorIndex) {
      this.lastSectorIndex = sectorIdx;
      if (this.sectorIndexEl) this.sectorIndexEl.textContent = String(sectorIdx + 1).padStart(2, '0');
    }
    if (frame.sectorName !== this.lastSectorNameRaw) {
      this.lastSectorNameRaw = frame.sectorName;
      if (this.sectorNameEl) this.sectorNameEl.textContent = frame.sectorName.toUpperCase();
    }
    const sectorPct = pct(frame.sectorProgress);
    if (sectorPct !== this.lastSectorPct) {
      this.lastSectorPct = sectorPct;
      if (this.sectorProgressEl) this.sectorProgressEl.style.width = `${sectorPct}%`;
    }
    const distFloored = Math.max(0, Math.floor(frame.distance));
    if (distFloored !== this.lastDistance) {
      this.lastDistance = distFloored;
      if (this.distanceEl) this.distanceEl.textContent = formatDistance(distFloored);
    }

    // Shards + time.
    const shards = Math.max(0, Math.round(frame.shards));
    if (shards !== this.lastShards) {
      this.lastShards = shards;
      if (this.shardsEl) this.shardsEl.textContent = shards.toLocaleString('en-US');
    }
    const timeTenths = Math.floor(Math.max(0, frame.time) * 10);
    if (timeTenths !== this.lastTimeTenths) {
      this.lastTimeTenths = timeTenths;
      if (this.timeEl) this.timeEl.textContent = formatTime(frame.time);
    }

    // Boost gauge.
    const boost = frame.boost < 0 ? 0 : frame.boost > 100 ? 100 : frame.boost;
    const boostRounded = Math.round(boost);
    if (boostRounded !== this.lastBoostRounded) {
      this.lastBoostRounded = boostRounded;
      if (this.boostLabelEl) this.boostLabelEl.textContent = String(boostRounded);
    }
    const boostPct = pct(boost / 100);
    if (boostPct !== this.lastBoostPct) {
      this.lastBoostPct = boostPct;
      if (this.boostFillEl) this.boostFillEl.style.width = `${boostPct}%`;
    }
    const boostFull = boost >= 99.5;
    if (
      frame.boosting !== this.lastBoosting ||
      frame.braking !== this.lastBraking ||
      boostFull !== this.lastBoostFull
    ) {
      this.lastBoosting = frame.boosting;
      this.lastBraking = frame.braking;
      this.lastBoostFull = boostFull;
      this.boostGaugeEl?.classList.toggle('is-boosting', frame.boosting);
      this.boostGaugeEl?.classList.toggle('is-braking', frame.braking);
      this.boostGaugeEl?.classList.toggle('is-full', boostFull);
    }
    const boostState = frame.boosting
      ? 'SPRINTING'
      : boost < 12
        ? 'STAMINA LOW'
        : frame.braking
          ? 'BRAKING'
          : HINT_DEFAULT;
    if (boostState !== this.lastBoostState) {
      this.lastBoostState = boostState;
      if (this.boostStateEl) this.boostStateEl.textContent = boostState;
    }

    // Speed.
    const speedClamped = Math.max(0, frame.speedKmh);
    const speedRounded = Math.round(speedClamped);
    if (speedRounded !== this.lastSpeedRounded) {
      this.lastSpeedRounded = speedRounded;
      if (this.speedEl) this.speedEl.textContent = String(speedRounded).padStart(3, '0');
    }
    const speedPct = pct(speedClamped / SPEED_MAX_KMH);
    if (speedPct !== this.lastSpeedPct) {
      this.lastSpeedPct = speedPct;
      if (this.speedFillEl) this.speedFillEl.style.width = `${speedPct}%`;
    }
    const speedMode = frame.boosting
      ? 'SPRINTING'
      : frame.braking
        ? 'SLOWING'
        : speedClamped > 72
          ? 'RUSHING'
          : 'STEADY';
    if (speedMode !== this.lastSpeedMode) {
      this.lastSpeedMode = speedMode;
      if (this.speedModeEl) this.speedModeEl.textContent = speedMode;
    }
    if (frame.boosting !== this.lastSpeedBoosting) {
      this.lastSpeedBoosting = frame.boosting;
      this.speedBlockEl?.classList.toggle('is-boosting', frame.boosting);
    }

    // Shield pips.
    const shieldMax = Math.max(0, Math.round(frame.shieldMax));
    const shield = Math.max(0, Math.min(shieldMax, Math.round(frame.shield)));
    if (shield !== this.lastShield || shieldMax !== this.lastShieldMax) {
      this.lastShield = shield;
      this.lastShieldMax = shieldMax;
      this.renderShieldPips(shield, shieldMax);
    }
    const shieldCritical = shield <= 1;
    if (shieldCritical !== this.lastShieldCritical) {
      this.lastShieldCritical = shieldCritical;
      this.shieldEl?.classList.toggle('is-critical', shieldCritical);
    }

    // Hint.
    const hintHidden = !frame.hintVisible;
    if (hintHidden !== this.lastHintHidden) {
      this.lastHintHidden = hintHidden;
      this.hintEl?.classList.toggle('is-hidden', hintHidden);
    }
  }

  showScoreEvent(ev: ScoreEvent): void {
    this.popups.showScoreEvent(ev);
    if (ev.kind !== 'hit') this.pulse(this.scoreEl);
  }

  showSectorBanner(name: string, tagline: string, kicker?: string): void {
    this.popups.showSectorBanner(name, tagline, kicker);
  }

  showBanner(kicker: string, title: string, tagline?: string, durationMs?: number): void {
    this.popups.showBannerText(kicker, title, tagline, durationMs);
  }

  setCountdown(text: string | null, kicker?: string, sub?: string): void {
    this.popups.showCountdownValue(text, kicker, sub);
  }

  flashDamage(): void {
    this.popups.flashDamage();
  }

  private pulse(el: HTMLElement | null): void {
    if (!el || this.reducedMotion) return;
    const prev = this.pulseTimers.get(el);
    if (prev !== undefined) window.clearTimeout(prev);
    el.classList.remove('is-bumped');
    // Restart the CSS animation even if the class was still present.
    void el.offsetWidth;
    el.classList.add('is-bumped');
    const id = window.setTimeout(() => {
      el.classList.remove('is-bumped');
      this.pulseTimers.delete(el);
    }, PULSE_MS);
    this.pulseTimers.set(el, id);
  }

  private renderShieldPips(shield: number, max: number): void {
    const el = this.shieldEl;
    if (!el) return;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < max; i++) {
      const pip = document.createElement('span');
      pip.className = i < shield ? 'shield-pip is-full' : 'shield-pip is-empty';
      frag.appendChild(pip);
    }
    el.replaceChildren(frag);
  }

  private invalidateCache(): void {
    this.lastScoreRounded = NaN;
    this.lastMultiplier = NaN;
    this.lastChainPct = NaN;
    this.lastChainFloor = NaN;
    this.lastChainMult = NaN;
    this.lastDecaying = null;
    this.lastDistance = NaN;
    this.lastSectorIndex = NaN;
    this.lastSectorNameRaw = null;
    this.lastSectorPct = NaN;
    this.lastShards = NaN;
    this.lastTimeTenths = NaN;
    this.lastBoostRounded = NaN;
    this.lastBoostPct = NaN;
    this.lastBoostState = null;
    this.lastBoosting = null;
    this.lastBraking = null;
    this.lastBoostFull = null;
    this.lastHot = null;
    this.lastBlaze = null;
    this.lastSpeedRounded = NaN;
    this.lastSpeedPct = NaN;
    this.lastSpeedMode = null;
    this.lastSpeedBoosting = null;
    this.lastShield = NaN;
    this.lastShieldMax = NaN;
    this.lastShieldCritical = null;
    this.lastHintHidden = null;
  }
}
