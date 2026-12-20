// Menu screen controller: records, mute toggle, hangar skin picker.
import type { PersistentData } from '../core/types';
import { SKINS, getSkin, isSkinUnlocked } from '../core/skins';
import { formatDistance, formatScore } from '../core/format';
import { showToast } from './toast';
import { countUp } from './AnimatedValue';

export interface MenuCallbacks {
  onStart: () => void;
  onSelectSkin: (skinId: string) => void;
  onMuteToggle: () => void;
  getStore: () => PersistentData;
}

const COUNT_UP_MS = 900;

function byId<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

export class MenuUI {
  private readonly callbacks: MenuCallbacks;
  private readonly abort = new AbortController();
  private readonly menu: HTMLElement | null;
  private readonly recordValues = new Map<string, number>();
  private readonly skinCards = new Map<string, HTMLButtonElement>();
  private skinKey = '';

  constructor(callbacks: MenuCallbacks) {
    this.callbacks = callbacks;
    this.menu = byId('screen-menu');

    const { signal } = this.abort;
    byId<HTMLButtonElement>('btn-start')?.addEventListener(
      'click',
      () => this.callbacks.onStart(),
      { signal },
    );
    byId<HTMLButtonElement>('btn-mute-menu')?.addEventListener(
      'click',
      () => this.callbacks.onMuteToggle(),
      { signal },
    );
  }

  show(store: PersistentData): void {
    if (this.menu) this.menu.hidden = false;
    this.refresh(store);
  }

  hide(): void {
    if (this.menu) this.menu.hidden = true;
  }

  refresh(store: PersistentData, muted = false): void {
    this.updateRecord('menu-best-score', store.bestScore, formatScore);
    this.updateRecord('menu-best-distance', store.bestDistance, formatDistance);
    this.updateRecord('menu-total-shards', store.totalShards, formatScore);
    this.updateRecord('menu-total-runs', store.totalRuns, (n) => String(Math.round(n)));

    this.updateMuteButton(muted);
    this.updateSkins(store);
    this.updateSkinDetail(store);
  }

  dispose(): void {
    this.abort.abort();
    this.recordValues.clear();
    this.skinCards.clear();
  }

  private updateRecord(id: string, value: number, format: (n: number) => string): void {
    if (this.recordValues.get(id) === value) return;
    const el = document.getElementById(id);
    if (!el) return;
    this.recordValues.set(id, value);
    countUp(el, value, { duration: COUNT_UP_MS, format });
  }

  private updateMuteButton(muted: boolean): void {
    const btn = byId<HTMLButtonElement>('btn-mute-menu');
    if (!btn) return;
    btn.classList.toggle('is-muted', muted);
    btn.setAttribute('aria-pressed', String(muted));
    btn.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
  }

  private updateSkins(store: PersistentData): void {
    const list = byId('skin-list');
    if (list) {
      const key = `${store.bestScore}|${store.settings.skinId}`;
      if (key !== this.skinKey || this.skinCards.size === 0) {
        this.skinKey = key;
        this.rebuildSkinList(list, store);
      } else {
        this.applySkinStates(store);
      }
    }

    const progress = byId('hangar-progress');
    if (progress) {
      const unlockedCount = SKINS.filter((s) => isSkinUnlocked(s, store.bestScore)).length;
      progress.textContent = `${unlockedCount} / ${SKINS.length} UNLOCKED`;
    }
  }

  private rebuildSkinList(list: HTMLElement, store: PersistentData): void {
    const active = document.activeElement;
    const focusSkinId =
      active instanceof HTMLElement && list.contains(active) ? active.dataset.skinId ?? null : null;

    list.textContent = '';
    this.skinCards.clear();

    for (const skin of SKINS) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'skin-card';
      card.setAttribute('role', 'option');
      card.dataset.skinId = skin.id;
      card.style.setProperty('--swatch-a', skin.swatch[0]);
      card.style.setProperty('--swatch-b', skin.swatch[1]);

      const swatch = document.createElement('span');
      swatch.className = 'skin-card__swatch';
      swatch.setAttribute('aria-hidden', 'true');

      const name = document.createElement('span');
      name.className = 'skin-card__name';
      name.textContent = skin.name;

      const meta = document.createElement('span');
      meta.className = 'skin-card__meta';

      const lock = document.createElement('span');
      lock.className = 'skin-card__lock';
      lock.setAttribute('aria-hidden', 'true');
      lock.textContent = '◆';

      card.append(swatch, name, meta, lock);
      card.addEventListener('click', () => this.handleSkinClick(skin.id));

      this.skinCards.set(skin.id, card);
      list.appendChild(card);
    }

    this.applySkinStates(store);

    if (focusSkinId) this.skinCards.get(focusSkinId)?.focus();
  }

  private applySkinStates(store: PersistentData): void {
    const selectedId = store.settings.skinId;

    for (const skin of SKINS) {
      const card = this.skinCards.get(skin.id);
      if (!card) continue;

      const selected = skin.id === selectedId;
      const unlocked = isSkinUnlocked(skin, store.bestScore);

      card.classList.toggle('is-selected', selected);
      card.classList.toggle('is-locked', !unlocked);
      card.setAttribute('aria-selected', String(selected));
      card.setAttribute('aria-disabled', String(!unlocked));
      card.setAttribute(
        'aria-label',
        unlocked
          ? `${skin.name}${selected ? ', equipped' : ''}`
          : `${skin.name}, locked until ${formatScore(skin.unlockScore)} points`,
      );

      const meta = card.querySelector<HTMLElement>('.skin-card__meta');
      if (meta) {
        meta.textContent = unlocked
          ? selected
            ? 'EQUIPPED'
            : 'READY'
          : `LOCKED // ${formatScore(skin.unlockScore)} PTS`;
      }

      const lock = card.querySelector<HTMLElement>('.skin-card__lock');
      if (lock) lock.hidden = unlocked;
    }
  }

  private handleSkinClick(skinId: string): void {
    const skin = getSkin(skinId);
    const store = this.callbacks.getStore();

    if (isSkinUnlocked(skin, store.bestScore)) {
      this.callbacks.onSelectSkin(skin.id);
    } else {
      showToast(`${skin.name} unlocks at ${formatScore(skin.unlockScore)} points`, 'warn');
    }
  }

  private updateSkinDetail(store: PersistentData): void {
    const skin = getSkin(store.settings.skinId);
    const unlocked = isSkinUnlocked(skin, store.bestScore);

    const name = byId('skin-detail-name');
    if (name) name.textContent = skin.name;

    const tagline = byId('skin-detail-tagline');
    if (tagline) tagline.textContent = skin.tagline;

    const swatch = byId('skin-detail-swatch');
    if (swatch) {
      swatch.style.background = skin.swatch[0];
      swatch.style.borderColor = skin.swatch[1];
    }

    const unlock = byId('skin-detail-unlock');
    if (unlock) {
      unlock.textContent = unlocked
        ? 'EQUIPPED // READY'
        : `LOCKED — REACH ${formatScore(skin.unlockScore)}`;
      unlock.classList.toggle('is-locked', !unlocked);
    }
  }
}
