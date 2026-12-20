// Results screen controller: fills the game-over screen, unlock chips and local leaderboard.
import type { BikeSkin, PersistentData, RankInfo, RunRecord, RunStats } from '../core/types';
import {
  formatDistance,
  formatMultiplier,
  formatScore,
  formatSpeedKmh,
  formatTime,
} from '../core/format';
import { PHYSICS } from '../core/config';
import { countUp, pulseClass } from './AnimatedValue';
import { showToast } from './toast';

export interface GameOverData {
  stats: RunStats;
  rank: RankInfo;
  isBest: boolean;
  previousBest: number;
  unlockedSkins: BikeSkin[];
  /** Store AFTER addRun (contains the new record + leaderboard). */
  store: PersistentData;
  /** Optional identifier of the newly inserted record. */
  record?: { score: number; date: string };
}

const SCORE_COUNT_MS = 1200;
const TILE_COUNT_MS = 900;
const MAX_BOARD_ROWS = 8;
const NEW_BEST_TEXT = '★ NEW PERSONAL BEST ★';

function byId<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function formatDateShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export class GameOverController {
  private readonly screen: HTMLElement | null;
  private readonly gradeEl: HTMLElement | null;
  private readonly titleEl: HTMLElement | null;
  private readonly scoreEl: HTMLElement | null;
  private readonly newBestEl: HTMLElement | null;
  private readonly distanceEl: HTMLElement | null;
  private readonly sectorEl: HTMLElement | null;
  private readonly shardsEl: HTMLElement | null;
  private readonly nearMissesEl: HTMLElement | null;
  private readonly maxMultEl: HTMLElement | null;
  private readonly topSpeedEl: HTMLElement | null;
  private readonly hopsEl: HTMLElement | null;
  private readonly timeEl: HTMLElement | null;
  private readonly unlocksEl: HTMLElement | null;
  private readonly leaderboardEl: HTMLElement | null;
  private readonly totalShardsEl: HTMLElement | null;
  private readonly retryBtn: HTMLElement | null;
  private readonly bindings: Array<{ el: HTMLElement; handler: () => void }> = [];
  private data: GameOverData | null = null;
  private focusRaf = 0;

  constructor(callbacks: { onRetry: () => void; onMenu: () => void }) {
    this.screen = byId('screen-gameover');
    this.gradeEl = byId('result-grade');
    this.titleEl = byId('result-title');
    this.scoreEl = byId('result-score');
    this.newBestEl = byId('result-newbest');
    this.distanceEl = byId('result-distance');
    this.sectorEl = byId('result-sector');
    this.shardsEl = byId('result-shards');
    this.nearMissesEl = byId('result-nearmisses');
    this.maxMultEl = byId('result-maxmult');
    this.topSpeedEl = byId('result-topspeed');
    this.hopsEl = byId('result-hops');
    this.timeEl = byId('result-time');
    this.unlocksEl = byId('result-unlocks');
    this.leaderboardEl = byId('result-leaderboard');
    this.totalShardsEl = byId('result-total-shards');
    this.retryBtn = byId<HTMLButtonElement>('btn-retry');

    this.bind('btn-retry', () => callbacks.onRetry());
    this.bind('btn-menu', () => callbacks.onMenu());
  }

  show(data: GameOverData): void {
    this.data = data;

    if (this.screen) {
      this.screen.hidden = false;
      this.screen.classList.add('is-open');
    }

    this.render(data);

    this.cancelFocusFrame();
    const focusRetry = () => {
      this.focusRaf = 0;
      if (this.isOpen()) this.retryBtn?.focus({ preventScroll: true });
    };
    if (typeof requestAnimationFrame === 'function') {
      this.focusRaf = requestAnimationFrame(focusRetry);
    } else {
      focusRetry();
    }
  }

  hide(): void {
    this.cancelFocusFrame();
    this.data = null;
    if (!this.screen) return;
    this.screen.hidden = true;
    this.screen.classList.remove('is-open');
  }

  isOpen(): boolean {
    return this.screen !== null && !this.screen.hidden;
  }

  dispose(): void {
    this.cancelFocusFrame();
    for (const { el, handler } of this.bindings) el.removeEventListener('click', handler);
    this.bindings.length = 0;
    this.data = null;
  }

  private bind(id: string, handler: () => void): void {
    const el = byId<HTMLButtonElement>(id);
    if (!el) return;
    el.addEventListener('click', handler);
    this.bindings.push({ el, handler });
  }

  private cancelFocusFrame(): void {
    if (!this.focusRaf) return;
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.focusRaf);
    this.focusRaf = 0;
  }

  private render(data: GameOverData): void {
    const { stats, rank } = data;

    if (this.gradeEl) {
      this.gradeEl.textContent = rank.grade;
      this.gradeEl.style.color = rank.color || '';
      this.gradeEl.dataset.grade = rank.grade;
      pulseClass(this.gradeEl, 'is-revealed');
    }

    if (this.titleEl) this.titleEl.textContent = rank.title;

    if (this.scoreEl) {
      countUp(this.scoreEl, stats.score, { duration: SCORE_COUNT_MS, format: formatScore });
    }

    if (this.newBestEl) {
      this.newBestEl.hidden = !data.isBest;
      if (data.isBest) {
        this.newBestEl.textContent = NEW_BEST_TEXT;
        this.newBestEl.title = `Previous best ${formatScore(data.previousBest)}`;
      } else {
        this.newBestEl.removeAttribute('title');
      }
    }

    if (this.distanceEl) {
      countUp(this.distanceEl, stats.distance, { duration: TILE_COUNT_MS, format: formatDistance });
    }
    if (this.sectorEl) this.sectorEl.textContent = String(Math.max(0, stats.sector) + 1);
    if (this.shardsEl) {
      countUp(this.shardsEl, stats.shards, { duration: TILE_COUNT_MS, format: formatScore });
    }
    if (this.nearMissesEl) {
      countUp(this.nearMissesEl, stats.nearMisses, { duration: TILE_COUNT_MS, format: formatScore });
    }
    if (this.maxMultEl) {
      countUp(this.maxMultEl, stats.maxMultiplier, { duration: TILE_COUNT_MS, format: formatMultiplier });
    }
    if (this.topSpeedEl) {
      countUp(this.topSpeedEl, stats.topSpeed, {
        duration: TILE_COUNT_MS,
        format: (v) => `${Math.round((v / PHYSICS.maxSpeed) * 100)}%`,
      });
    }
    if (this.hopsEl) {
      countUp(this.hopsEl, stats.cleanHops, { duration: TILE_COUNT_MS, format: formatScore });
    }
    if (this.timeEl) {
      countUp(this.timeEl, stats.duration, { duration: TILE_COUNT_MS, format: formatTime });
    }

    this.renderUnlocks(data);
    this.renderLeaderboard(data);

    if (this.totalShardsEl) {
      this.totalShardsEl.textContent = formatScore(data.store.totalShards);
      if (stats.shards > 0) {
        this.totalShardsEl.title = `+${formatScore(stats.shards)} this run`;
      } else {
        this.totalShardsEl.removeAttribute('title');
      }
    }
  }

  private renderUnlocks(data: GameOverData): void {
    const unlocksEl = this.unlocksEl;
    if (!unlocksEl) return;

    const skins = Array.isArray(data.unlockedSkins) ? data.unlockedSkins : [];
    unlocksEl.replaceChildren();

    if (skins.length === 0) {
      unlocksEl.hidden = true;
      return;
    }

    const heading = document.createElement('span');
    heading.className = 'eyebrow unlock-heading';
    heading.textContent = 'NEW OUTFIT UNLOCKED';
    unlocksEl.append(heading);

    for (const skin of skins) {
      unlocksEl.append(this.createUnlockChip(skin));
    }
    unlocksEl.hidden = false;

    showToast(`NEW OUTFIT UNLOCKED — ${skins.map((s) => s.name).join(', ')}`, 'success');
  }

  private createUnlockChip(skin: BikeSkin): HTMLElement {
    const chip = document.createElement('div');
    chip.className = 'unlock-chip';
    chip.dataset.skinId = skin.id;
    if (skin.tagline) chip.title = skin.tagline;

    const swatch = document.createElement('span');
    swatch.className = 'unlock-chip__swatch';
    swatch.setAttribute('aria-hidden', 'true');
    const a = skin.swatch?.[0] ?? '#ffffff';
    const b = skin.swatch?.[1] ?? a;
    swatch.style.background = a;

    const name = document.createElement('span');
    name.className = 'unlock-chip__name';
    name.textContent = skin.name;

    chip.append(swatch, name);
    return chip;
  }

  private renderLeaderboard(data: GameOverData): void {
    const list = this.leaderboardEl;
    if (!list) return;
    list.replaceChildren();

    const all = Array.isArray(data.store?.scores) ? data.store.scores : [];
    const records = all.slice(0, MAX_BOARD_ROWS);
    const currentIdx = this.findCurrentIndex(data, records);

    records.forEach((rec, i) => {
      const row = document.createElement('li');
      row.className = 'board-row';
      if (i === currentIdx) {
        row.classList.add('is-current');
        row.setAttribute('aria-current', 'true');
      }

      const rank = document.createElement('span');
      rank.className = 'board-row__rank';
      rank.textContent = String(i + 1).padStart(2, '0');

      const grade = document.createElement('span');
      grade.className = 'board-row__grade';
      const gradeText = (rec.rank || 'D').toUpperCase();
      grade.textContent = gradeText;
      grade.dataset.grade = gradeText;

      const main = document.createElement('span');
      main.className = 'board-row__main';

      const score = document.createElement('span');
      score.className = 'board-row__score';
      score.textContent = formatScore(rec.score);

      const meta = document.createElement('span');
      meta.className = 'board-row__meta';
      meta.textContent = [
        formatDistance(rec.distance),
        `SECTOR ${Math.max(0, rec.sector) + 1}`,
        formatDateShort(rec.date),
      ]
        .filter(Boolean)
        .join(' // ');

      main.append(score, meta);
      row.append(rank, grade, main);
      list.append(row);
    });
  }

  private findCurrentIndex(data: GameOverData, records: RunRecord[]): number {
    const target = data.record;
    if (target) {
      const idx = records.findIndex((r) => r.score === target.score && r.date === target.date);
      if (idx >= 0) return idx;
    }
    if (!data.isBest) return -1;
    const score = Math.round(data.stats.score);
    const distance = Math.floor(data.stats.distance);
    const exact = records.findIndex((r) => r.score === score && r.distance === distance);
    if (exact >= 0) return exact;
    return records.findIndex((r) => r.score === score);
  }
}
