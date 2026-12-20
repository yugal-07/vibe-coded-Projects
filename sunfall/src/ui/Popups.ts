// Transient HUD feedback: score popups, sector banners, countdown and damage flash.
import type { ScoreEvent } from '../core/types';

export type PopupKind = 'shard' | 'nearMiss' | 'cleanHop' | 'gate' | 'cell' | 'shield' | 'hit' | 'info';

const MAX_POPUPS = 5;
const POPUP_LIFETIME_MS = 1100;
const SECTOR_BANNER_MS = 3200;
const DEFAULT_BANNER_MS = 2200;
const DAMAGE_FLASH_MS = 420;

export class PopupLayer {
  private readonly layer: HTMLElement;
  private readonly doc: Document | null;
  private readonly win: Window | null;
  private readonly banner: HTMLElement | null;
  private readonly bannerKicker: HTMLElement | null;
  private readonly bannerName: HTMLElement | null;
  private readonly bannerTagline: HTMLElement | null;
  private readonly countdown: HTMLElement | null;
  private readonly countdownNumber: HTMLElement | null;
  private readonly countdownKicker: HTMLElement | null;
  private readonly countdownSub: HTMLElement | null;
  private readonly damageFlash: HTMLElement | null;

  /** Live popups in insertion order, mapped to their removal timer. */
  private readonly popups = new Map<HTMLElement, number>();
  private readonly timers = new Set<number>();
  private readonly frameIds = new Set<number>();
  private lane = 0;
  private lastCoinPopup = -Infinity;
  private bannerTimer: number | null = null;
  private damageTimer: number | null = null;
  private disposed = false;

  /** layer = #popup-layer; banner = #sector-banner. Constructor also looks up countdown/damage elements by id/document. */
  constructor(layer: HTMLElement, banner?: HTMLElement | null) {
    this.layer = layer;
    const doc: Document | null = layer.ownerDocument ?? (typeof document !== 'undefined' ? document : null);
    this.doc = doc;
    this.win = doc?.defaultView ?? (typeof window !== 'undefined' ? window : null);

    const bannerEl = banner ?? doc?.getElementById('sector-banner') ?? null;
    this.banner = bannerEl;
    const byId = (id: string): HTMLElement | null =>
      doc?.getElementById(id) ?? bannerEl?.querySelector<HTMLElement>(`#${id}`) ?? null;

    this.bannerKicker = byId('sector-banner-kicker');
    this.bannerName = byId('sector-banner-name');
    this.bannerTagline = byId('sector-banner-tagline');
    this.countdown = doc?.getElementById('countdown') ?? null;
    this.countdownNumber = doc?.getElementById('countdown-number') ?? null;
    this.countdownKicker = doc?.getElementById('countdown-kicker') ?? null;
    this.countdownSub = doc?.getElementById('countdown-sub') ?? null;
    this.damageFlash = doc?.getElementById('damage-flash') ?? null;
  }

  /** Remove all popups + hide banner/countdown/damage classes, clear timers. */
  clear(): void {
    for (const el of [...this.popups.keys()]) this.removePopup(el);
    this.popups.clear();

    this.clearBannerTimer();
    this.banner?.classList.remove('is-visible');

    this.countdown?.classList.remove('is-active');
    if (this.countdownNumber) {
      this.countdownNumber.classList.remove('is-pop');
      this.countdownNumber.style.animation = '';
    }

    this.damageTimer = null;
    this.damageFlash?.classList.remove('is-active');

    for (const id of [...this.timers]) this.clearTimer(id);
    for (const id of [...this.frameIds]) {
      this.frameIds.delete(id);
      this.win?.cancelAnimationFrame(id);
    }
    this.lane = 0;
    this.lastCoinPopup = -Infinity;
  }

  popup(text: string, kind: PopupKind = 'info', sub?: string): void {
    if (this.disposed || !this.doc) return;
    while (this.popups.size >= MAX_POPUPS) {
      const oldest = this.popups.keys().next().value;
      if (oldest === undefined) break;
      this.removePopup(oldest);
    }

    const el = this.doc.createElement('div');
    el.className = `popup popup--${kind}`;
    el.dataset.lane = String(this.lane);
    this.lane = this.lane === 0 ? 1 : 0;
    el.style.setProperty('--popup-index', String(this.popups.size));

    const textEl = this.doc.createElement('strong');
    textEl.className = 'popup__text';
    textEl.textContent = text;
    el.appendChild(textEl);

    if (sub) {
      const subEl = this.doc.createElement('span');
      subEl.className = 'popup__sub';
      subEl.textContent = sub;
      el.appendChild(subEl);
    }

    this.layer.appendChild(el);
    void el.offsetWidth; // flush the initial style so .is-in transitions in

    const timer = this.setTimer(() => {
      this.popups.delete(el);
      el.remove();
    }, POPUP_LIFETIME_MS);
    this.popups.set(el, timer);

    this.nextFrame(() => {
      if (this.popups.has(el)) el.classList.add('is-in');
    });
  }

  showScoreEvent(ev: ScoreEvent): void {
    if (this.disposed) return;
    const points = `+${ev.points}`;
    switch (ev.kind) {
      case 'shard': {
        // Coins often arrive in rapid lines; throttle popups so they never clutter the runner.
        const now = this.win?.performance?.now?.() ?? Date.now();
        if (now - this.lastCoinPopup < 220) break;
        this.lastCoinPopup = now;
        this.popup(points, 'shard', `COIN ×${ev.multiplier}`);
        break;
      }
      case 'nearMiss':
        this.popup('NEAR MISS', 'nearMiss', `${points} // CHAIN ${Math.floor(ev.chain)}`);
        break;
      case 'cleanHop':
        this.popup('CLEAN LEAP', 'cleanHop', points);
        break;
      case 'gate':
        this.popup('TEMPLE GATE', 'gate', points);
        break;
      case 'cell':
        this.popup('SUNFRUIT', 'cell', `${points} SPRINT`);
        break;
      case 'shield':
        this.popup('JADE CHARM', 'shield', points);
        break;
      case 'hit':
        this.popup('CHARM BROKEN', 'hit');
        break;
    }
  }

  showSectorBanner(name: string, tagline: string, kicker = 'ENTERING'): void {
    this.showBannerText(kicker, name, tagline, SECTOR_BANNER_MS);
  }

  hideSectorBanner(): void {
    this.clearBannerTimer();
    this.banner?.classList.remove('is-visible');
  }

  showBannerText(kicker: string, title: string, tagline?: string, durationMs = DEFAULT_BANNER_MS): void {
    if (this.disposed) return;
    if (this.bannerKicker) this.bannerKicker.textContent = kicker;
    if (this.bannerName) this.bannerName.textContent = title;
    if (this.bannerTagline) this.bannerTagline.textContent = tagline ?? '';
    if (this.banner) {
      this.banner.classList.remove('is-visible');
      void this.banner.offsetWidth;
      this.banner.classList.add('is-visible');
    }
    this.clearBannerTimer();
    this.bannerTimer = this.setTimer(() => {
      this.bannerTimer = null;
      this.banner?.classList.remove('is-visible');
    }, Math.max(0, durationMs));
  }

  showCountdownValue(text: string | null, kicker?: string, sub?: string): void {
    if (this.disposed) return;
    if (text === null) {
      this.countdown?.classList.remove('is-active');
      if (this.countdownNumber) {
        this.countdownNumber.classList.remove('is-pop');
        this.countdownNumber.style.animation = '';
      }
      return;
    }

    if (this.countdownNumber) this.countdownNumber.textContent = text;
    if (kicker !== undefined && this.countdownKicker) this.countdownKicker.textContent = kicker;
    if (sub !== undefined && this.countdownSub) this.countdownSub.textContent = sub;
    this.countdown?.classList.add('is-active');

    const num = this.countdownNumber;
    if (num) {
      num.classList.remove('is-pop');
      num.style.animation = 'none';
      void num.offsetWidth;
      num.style.animation = '';
      num.classList.add('is-pop');
    }
  }

  flashDamage(): void {
    if (this.disposed) return;
    const el = this.damageFlash;
    if (!el) return;
    if (this.damageTimer !== null) {
      this.clearTimer(this.damageTimer);
      this.damageTimer = null;
    }
    el.classList.remove('is-active');
    void el.offsetWidth;
    el.classList.add('is-active');
    this.damageTimer = this.setTimer(() => {
      this.damageTimer = null;
      el.classList.remove('is-active');
    }, DAMAGE_FLASH_MS);
  }

  dispose(): void {
    if (this.disposed) return;
    this.clear();
    this.disposed = true;
  }

  private removePopup(el: HTMLElement): void {
    const timer = this.popups.get(el);
    if (timer !== undefined) {
      this.clearTimer(timer);
      this.popups.delete(el);
    }
    el.remove();
  }

  private clearBannerTimer(): void {
    if (this.bannerTimer === null) return;
    this.clearTimer(this.bannerTimer);
    this.bannerTimer = null;
  }

  private nextFrame(fn: () => void): void {
    if (this.win && typeof this.win.requestAnimationFrame === 'function') {
      const id = this.win.requestAnimationFrame(() => {
        this.frameIds.delete(id);
        fn();
      });
      this.frameIds.add(id);
      return;
    }
    this.setTimer(fn, 16);
  }

  private setTimer(fn: () => void, ms: number): number {
    let id = 0;
    const wrapped = (): void => {
      this.timers.delete(id);
      fn();
    };
    if (this.win) {
      id = this.win.setTimeout(wrapped, ms);
    } else {
      const set = globalThis.setTimeout as unknown as (handler: () => void, timeout: number) => number;
      id = set(wrapped, ms);
    }
    this.timers.add(id);
    return id;
  }

  private clearTimer(id: number): void {
    if (!this.timers.delete(id)) return;
    if (this.win) {
      this.win.clearTimeout(id);
    } else {
      const clear = globalThis.clearTimeout as unknown as (timeoutId: number) => void;
      clear(id);
    }
  }
}
