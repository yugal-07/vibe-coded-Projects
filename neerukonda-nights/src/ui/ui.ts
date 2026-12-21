// DOM user interface: HUD updates, toasts, subtitles, banners and screens.

import { STATIONS } from '../audio/audio';
import { formatClock, formatMoney } from '../core/math';
import { ITEMS } from '../core/config';
import type { Simulation } from '../core/simulation';

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`Missing #${id}`);
  return e as T;
}

export interface ModalAction {
  label: string;
  kind?: 'primary' | 'ghost';
  onClick: () => void;
}

interface DialogItem {
  speaker: string;
  text: string;
  t: number;
}

export class Ui {
  private hud = el('hud');
  private title = el('title-screen');
  private pause = el('pause-screen');
  private mapScreen = el('map-screen');
  private modal = el('modal');
  private overlayEl = el('overlay');
  private subtitle = el('subtitle');
  private bannerEl = el('banner');
  private radioEl = el('radio-popup');
  private toasts = el('toasts');
  private promptEl = el('prompt');
  private hurt = el('hurt-flash');
  private btnContinue = el<HTMLButtonElement>('btn-continue');
  private btnNew = el<HTMLButtonElement>('btn-new');
  private pauseStats = el('pause-stats');

  private dialogQueue: DialogItem[] = [];
  private bannerTimer = 0;
  private radioTimer = 0;
  private overlayTimer = 0;
  private lastHud = new Map<string, string>();

  onNewGame: () => void = () => {};
  onContinue: () => void = () => {};
  onResume: () => void = () => {};
  onQuit: () => void = () => {};

  constructor() {
    this.btnNew.addEventListener('click', () => this.onNewGame());
    this.btnContinue.addEventListener('click', () => this.onContinue());
    el('btn-resume').addEventListener('click', () => this.onResume());
    el('btn-quit').addEventListener('click', () => this.onQuit());
  }

  // ── Screens ─────────────────────────────────────────────────────────────

  showTitle(hasSave: boolean): void {
    this.title.hidden = false;
    this.hud.hidden = true;
    this.pause.hidden = true;
    this.mapScreen.hidden = true;
    this.btnContinue.hidden = !hasSave;
    this.btnNew.textContent = hasSave ? 'NEW GAME' : 'NEW GAME';
  }

  hideTitle(): void {
    this.title.hidden = true;
    this.hud.hidden = false;
  }

  showPause(show: boolean, stats?: { zone: string; money: number; clock: number; done: number; total: number; detentions: number; collectibles: number }): void {
    this.pause.hidden = !show;
    if (show && stats) {
      this.pauseStats.innerHTML = '';
      const rows: [string, string][] = [
        ['Zone', stats.zone],
        ['Pocket money', formatMoney(stats.money)],
        ['Time', formatClock(stats.clock)],
        ['Missions', `${stats.done} / ${stats.total}`],
        ['Collectibles', String(stats.collectibles)],
        ['Detentions', String(stats.detentions)],
      ];
      void this.pauseStats;
      for (const [k, v] of rows) {
        const d = document.createElement('div');
        d.innerHTML = `<span>${k.toUpperCase()}</span><b>${v}</b>`;
        this.pauseStats.appendChild(d);
      }
    }
  }

  showMap(show: boolean): void {
    this.mapScreen.hidden = !show;
  }

  showModal(kicker: string, title: string, body: string, actions: ModalAction[]): void {
    el('modal-kicker').textContent = kicker;
    el('modal-title').textContent = title;
    el('modal-body').textContent = body;
    const wrap = el('modal-actions');
    wrap.innerHTML = '';
    for (const a of actions) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `btn ${a.kind === 'ghost' ? 'ghost' : 'primary'}`;
      b.textContent = a.label;
      b.addEventListener('click', () => a.onClick());
      wrap.appendChild(b);
    }
    this.modal.hidden = false;
  }

  hideModal(): void {
    this.modal.hidden = true;
  }

  get modalOpen(): boolean {
    return !this.modal.hidden;
  }

  // ── HUD helpers ─────────────────────────────────────────────────────────

  private setText(id: string, text: string): void {
    if (this.lastHud.get(id) === text) return;
    this.lastHud.set(id, text);
    el(id).textContent = text;
  }

  setPrompt(text: string): void {
    if (!text) {
      this.promptEl.hidden = true;
      return;
    }
    this.promptEl.hidden = false;
    if (this.promptEl.textContent !== text) this.promptEl.textContent = text;
  }

  updateHud(sim: Simulation, zoneName: string): void {
    this.setText('zone-name', zoneName.toUpperCase());
    this.setText('clock', formatClock(sim.clock));
    this.setText('money', formatMoney(sim.money));
    this.setText('attendance-num', `${Math.max(0, Math.round(sim.attendance))}%`);
    const fill = el('attendance-fill');
    fill.style.width = `${Math.max(0, Math.min(100, sim.attendance))}%`;
    this.setText('armor-num', String(Math.round(sim.armor)));
    const item = sim.currentItem();
    this.setText('item-name', item.name.toUpperCase());
    const count = sim.inventory[item.id];
    this.setText('item-count', !Number.isFinite(count) || count > 900 ? '∞' : `×${Math.floor(count)}`);

    const stars = el('stars').children;
    for (let i = 0; i < stars.length; i++) {
      stars[i].classList.toggle('on', i < sim.wanted.stars);
    }

    const driving = sim.currentVehicle;
    const vh = el('vehicle-hud');
    vh.hidden = !driving;
    if (driving) {
      this.setText('vehicle-name', driving.spec.name.toUpperCase() + (driving.wrecked ? ' · WRECKED' : ''));
      this.setText('speed-num', String(Math.round(Math.abs(driving.speed) * 3.6)));
      el('vehicle-health-fill').style.width = `${Math.max(0, Math.min(100, (driving.health / driving.spec.health) * 100))}%`;
    }

    const info = sim.missionInfo;
    const mh = el('mission-hud');
    mh.hidden = !info;
    if (info) {
      this.setText('mission-title', info.title.toUpperCase());
      this.setText('mission-label', info.label);
      this.setText('mission-step', `STEP ${info.stepIndex + 1}/${info.stepCount}`);
      const t = el('mission-time');
      if (info.timeLeft != null) {
        const s = Math.ceil(info.timeLeft);
        this.setText('mission-time', `⏱ ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
        t.style.color = s <= 10 ? '#ff6b6b' : '';
      } else this.setText('mission-time', '');
    }

    this.hurt.classList.toggle('on', sim.player.hurtFlash > 0.05);
  }

  // ── Messages ────────────────────────────────────────────────────────────

  toast(text: string, tone: 'info' | 'good' | 'bad' = 'info'): void {
    const d = document.createElement('div');
    d.className = `toast ${tone}`;
    d.textContent = text;
    this.toasts.appendChild(d);
    while (this.toasts.children.length > 4) this.toasts.firstElementChild?.remove();
    window.setTimeout(() => d.remove(), 3600);
  }

  banner(title: string, sub: string, seconds = 2.4): void {
    el('banner-title').textContent = title;
    el('banner-sub').textContent = sub;
    this.bannerEl.classList.add('show');
    this.bannerTimer = seconds;
  }

  radio(station: number): void {
    const st = STATIONS[station % STATIONS.length];
    this.radioEl.innerHTML = `<span>NOW PLAYING</span>${st.name} <small style="opacity:.75">· ${st.tag}</small>`;
    this.radioEl.classList.add('show');
    this.radioTimer = 2.8;
  }

  showOverlay(title: string, sub: string, seconds = 2.2): void {
    el('overlay-title').textContent = title;
    el('overlay-sub').textContent = sub;
    this.overlayEl.classList.add('show');
    this.overlayTimer = seconds;
  }

  queueDialog(speaker: string, text: string): void {
    this.dialogQueue.push({ speaker, text, t: Math.max(2.4, 1.9 + text.length * 0.055) });
  }

  clearDialogs(): void {
    this.dialogQueue = [];
    this.subtitle.classList.remove('show');
  }

  update(dt: number): void {
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.bannerEl.classList.remove('show');
    }
    if (this.radioTimer > 0) {
      this.radioTimer -= dt;
      if (this.radioTimer <= 0) this.radioEl.classList.remove('show');
    }
    if (this.overlayTimer > 0) {
      this.overlayTimer -= dt;
      if (this.overlayTimer <= 0) this.overlayEl.classList.remove('show');
    }
    const cur = this.dialogQueue[0];
    if (!cur) {
      this.subtitle.classList.remove('show');
      return;
    }
    if (this.subtitle.dataset.on !== '1' || this.subtitle.dataset.text !== cur.text) {
      this.subtitle.dataset.on = '1';
      this.subtitle.dataset.text = cur.text;
      el('subtitle-speaker').textContent = cur.speaker.toUpperCase();
      el('subtitle-text').textContent = cur.text;
      this.subtitle.classList.add('show');
    }
    cur.t -= dt;
    if (cur.t <= 0) {
      this.dialogQueue.shift();
      this.subtitle.dataset.on = '0';
      if (this.dialogQueue.length === 0) this.subtitle.classList.remove('show');
    }
  }
}

export function itemBlurb(id: keyof typeof ITEMS): string {
  return ITEMS[id].blurb;
}
