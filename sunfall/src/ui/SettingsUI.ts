import type { QualityTier, Settings } from '../core/types';
import { showToast } from './toast';

export interface SettingsCallbacks {
  getSettings: () => Settings;
  onChange: (settings: Settings) => void;
  onResetRecords: () => void;
}

type VolumeKey = 'masterVolume' | 'musicVolume' | 'sfxVolume';

interface SliderBinding {
  key: VolumeKey;
  input: HTMLInputElement | null;
  output: HTMLElement | null;
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const PULSE_CLASS = 'is-pulsing';
const PULSE_MS = 320;
const RESET_CONFIRM = 'Erase all local SUNFALL records, coins and unlocked outfits? This cannot be undone.';

export class SettingsController {
  private readonly callbacks: SettingsCallbacks;
  private readonly modal: HTMLElement | null;
  private readonly sliders: SliderBinding[];
  private readonly qualityButtons: HTMLButtonElement[];
  private readonly reduced: HTMLInputElement | null;
  private readonly abort = new AbortController();
  private readonly pulseTimers = new Map<HTMLButtonElement, number>();
  private previousFocus: HTMLElement | null = null;
  private focusRaf = 0;

  constructor(callbacks: SettingsCallbacks) {
    this.callbacks = callbacks;
    const byId = <T extends HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;

    this.modal = byId('modal-settings');
    this.sliders = [
      { key: 'masterVolume', input: byId<HTMLInputElement>('setting-master'), output: byId('setting-master-out') },
      { key: 'musicVolume', input: byId<HTMLInputElement>('setting-music'), output: byId('setting-music-out') },
      { key: 'sfxVolume', input: byId<HTMLInputElement>('setting-sfx'), output: byId('setting-sfx-out') },
    ];
    this.qualityButtons = this.modal
      ? Array.from(this.modal.querySelectorAll<HTMLButtonElement>('[data-quality]'))
      : [];
    this.reduced = byId<HTMLInputElement>('setting-reduced');

    const { signal } = this.abort;
    for (const el of document.querySelectorAll<HTMLElement>('[data-open="settings"]')) {
      el.addEventListener('click', () => this.open(), { signal });
    }
    for (const el of this.modal?.querySelectorAll<HTMLElement>('[data-close="settings"]') ?? []) {
      el.addEventListener('click', () => this.close(), { signal });
    }
    document.addEventListener('keydown', (e) => this.onKeydown(e), { signal });

    for (const { key, input, output } of this.sliders) {
      input?.addEventListener('input', () => this.onSliderInput(key, input, output), { signal });
    }
    for (const btn of this.qualityButtons) {
      btn.addEventListener('click', () => this.onQualityClick(btn), { signal });
    }
    this.reduced?.addEventListener('change', () => this.onReducedChange(), { signal });
    byId('btn-reset-save')?.addEventListener('click', () => this.onResetClick(), { signal });
  }

  open(): void {
    const modal = this.modal;
    if (!modal || this.isOpen()) return;
    const active = document.activeElement;
    this.previousFocus = active instanceof HTMLElement ? active : null;
    this.sync(this.callbacks.getSettings());
    modal.hidden = false;
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');

    this.cancelFocusFrame();
    const focusTarget = (): HTMLElement | null =>
      this.sliders.find((s) => s.input)?.input ?? modal.querySelector<HTMLElement>(FOCUSABLE) ?? modal;
    if (typeof requestAnimationFrame === 'function') {
      this.focusRaf = requestAnimationFrame(() => {
        this.focusRaf = 0;
        if (this.isOpen()) focusTarget()?.focus();
      });
    } else {
      focusTarget()?.focus();
    }
  }

  close(): void {
    const modal = this.modal;
    if (!modal) return;
    const wasOpen = this.isOpen();
    this.cancelFocusFrame();
    modal.classList.remove('is-open');
    modal.hidden = true;
    modal.setAttribute('aria-hidden', 'true');

    const previous = this.previousFocus;
    this.previousFocus = null;
    if (wasOpen && previous?.isConnected) previous.focus();
  }

  isOpen(): boolean {
    const modal = this.modal;
    return !!modal && !modal.hidden && modal.classList.contains('is-open');
  }

  /** Update controls from latest settings (e.g. after reset). */
  sync(settings: Settings = this.callbacks.getSettings()): void {
    for (const { key, input, output } of this.sliders) {
      const pct = Math.round(settings[key] * 100);
      if (input) input.value = String(pct);
      if (output) output.textContent = `${pct}%`;
    }
    for (const btn of this.qualityButtons) {
      const active = btn.dataset.quality === settings.quality;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    if (this.reduced) this.reduced.checked = settings.reducedMotion;
  }

  dispose(): void {
    this.abort.abort();
    if (this.isOpen()) this.close();
    this.cancelFocusFrame();
    for (const [btn, timer] of this.pulseTimers) {
      window.clearTimeout(timer);
      btn.classList.remove(PULSE_CLASS);
    }
    this.pulseTimers.clear();
    this.previousFocus = null;
  }

  private onKeydown(e: KeyboardEvent): void {
    if (e.key !== 'Escape' || !this.isOpen()) return;
    this.close();
  }

  private onSliderInput(key: VolumeKey, input: HTMLInputElement, output: HTMLElement | null): void {
    const raw = Number(input.value);
    if (!Number.isFinite(raw)) return;
    const ratio = Math.min(1, Math.max(0, raw / 100));
    if (output) output.textContent = `${Math.round(ratio * 100)}%`;
    const current = this.callbacks.getSettings();
    const next: Settings =
      key === 'masterVolume'
        ? { ...current, masterVolume: ratio }
        : key === 'musicVolume'
          ? { ...current, musicVolume: ratio }
          : { ...current, sfxVolume: ratio };
    this.callbacks.onChange(next);
  }

  private onQualityClick(btn: HTMLButtonElement): void {
    const quality = btn.dataset.quality;
    if (quality !== 'low' && quality !== 'medium' && quality !== 'high') return;
    this.callbacks.onChange({ ...this.callbacks.getSettings(), quality: quality as QualityTier });
    this.sync();
    this.pulseButton(btn);
  }

  private onReducedChange(): void {
    if (!this.reduced) return;
    this.callbacks.onChange({ ...this.callbacks.getSettings(), reducedMotion: this.reduced.checked });
  }

  private onResetClick(): void {
    const hasConfirm = typeof window !== 'undefined' && typeof window.confirm === 'function';
    if (hasConfirm && !window.confirm(RESET_CONFIRM)) return;
    this.callbacks.onResetRecords();
    this.sync(this.callbacks.getSettings());
    showToast('Explorer record erased', 'info');
  }

  private pulseButton(btn: HTMLButtonElement): void {
    const existing = this.pulseTimers.get(btn);
    if (existing !== undefined) window.clearTimeout(existing);
    btn.classList.remove(PULSE_CLASS);
    void btn.offsetWidth;
    btn.classList.add(PULSE_CLASS);
    const timer = window.setTimeout(() => {
      btn.classList.remove(PULSE_CLASS);
      this.pulseTimers.delete(btn);
    }, PULSE_MS);
    this.pulseTimers.set(btn, timer);
  }

  private cancelFocusFrame(): void {
    if (this.focusRaf) {
      cancelAnimationFrame(this.focusRaf);
      this.focusRaf = 0;
    }
  }
}
