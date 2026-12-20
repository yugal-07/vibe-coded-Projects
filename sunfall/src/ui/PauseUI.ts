import { formatDistance, formatScore } from '../core/format';

export interface PauseStats {
  score: number;
  distance: number;
  sectorName: string;
  shards: number;
}

export interface PauseCallbacks {
  onResume: () => void;
  onRestart: () => void;
  onQuit: () => void;
}

export class PauseController {
  private readonly screen: HTMLElement | null;
  private readonly scoreEl: HTMLElement | null;
  private readonly distanceEl: HTMLElement | null;
  private readonly sectorEl: HTMLElement | null;
  private readonly shardsEl: HTMLElement | null;
  private readonly bestEl: HTMLElement | null;
  private readonly resumeBtn: HTMLElement | null;
  private readonly bindings: Array<{ el: HTMLElement; handler: () => void }> = [];
  private previousFocus: HTMLElement | null = null;
  private focusRaf = 0;

  constructor(callbacks: PauseCallbacks) {
    const byId = (id: string): HTMLElement | null => document.getElementById(id);
    this.screen = byId('screen-pause');
    this.scoreEl = byId('pause-score');
    this.distanceEl = byId('pause-distance');
    this.sectorEl = byId('pause-sector');
    this.shardsEl = byId('pause-shards');
    this.bestEl = byId('pause-best');
    this.resumeBtn = byId('btn-resume');

    this.bind('btn-resume', callbacks.onResume);
    this.bind('btn-restart', callbacks.onRestart);
    this.bind('btn-quit', callbacks.onQuit);
  }

  show(stats: PauseStats, bestScore: number): void {
    if (this.scoreEl) this.scoreEl.textContent = formatScore(stats.score);
    if (this.distanceEl) this.distanceEl.textContent = formatDistance(stats.distance);
    if (this.sectorEl) this.sectorEl.textContent = stats.sectorName.toUpperCase();
    if (this.shardsEl) this.shardsEl.textContent = formatScore(stats.shards);
    if (this.bestEl) this.bestEl.textContent = formatScore(bestScore);
    if (!this.screen) return;

    if (!this.isOpen()) {
      this.previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    this.screen.hidden = false;
    this.screen.classList.add('is-open');

    this.cancelFocusFrame();
    this.focusRaf = requestAnimationFrame(() => {
      this.focusRaf = 0;
      if (this.isOpen()) this.resumeBtn?.focus();
    });
  }

  hide(): void {
    if (!this.screen || this.screen.hidden) return;
    this.cancelFocusFrame();
    this.screen.hidden = true;
    this.screen.classList.remove('is-open');

    const prev = this.previousFocus;
    this.previousFocus = null;
    if (prev && prev.isConnected) prev.focus();
  }

  isOpen(): boolean {
    return this.screen !== null && !this.screen.hidden;
  }

  dispose(): void {
    this.cancelFocusFrame();
    for (const { el, handler } of this.bindings) el.removeEventListener('click', handler);
    this.bindings.length = 0;
    this.previousFocus = null;
  }

  private bind(id: string, handler: () => void): void {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('click', handler);
    this.bindings.push({ el, handler });
  }

  private cancelFocusFrame(): void {
    if (this.focusRaf) {
      cancelAnimationFrame(this.focusRaf);
      this.focusRaf = 0;
    }
  }
}
