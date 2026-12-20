// SUNFALL bootstrap: fonts, base styles, loading sequence, then hands control to Game.
import '@fontsource/cinzel/700.css';
import '@fontsource/cinzel/900.css';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-condensed/800.css';
import '@fontsource/spectral/500.css';
import '@fontsource/spectral/500-italic.css';
import '@fontsource/spectral/600.css';
import './style.css';
import { Game } from './game/Game';

async function boot(): Promise<void> {
  const loading = document.getElementById('screen-loading');
  const bar = document.getElementById('loading-bar');
  const fill = document.getElementById('loading-bar-fill');
  const percent = document.getElementById('loading-percent');
  const status = document.getElementById('loading-status');
  const startedAt = performance.now();
  let shown = 0;

  const setProgress = (value: number, label?: string): void => {
    const v = Math.max(0, Math.min(100, Math.round(value)));
    shown = Math.max(shown, v);
    if (fill) fill.style.width = `${shown}%`;
    if (percent) percent.textContent = `${shown}%`;
    if (bar) bar.setAttribute('aria-valuenow', String(shown));
    if (status && label) status.textContent = label;
  };

  try {
    setProgress(4, 'LIGHTING THE TORCHES');
    const game = new Game();
    // Debug / smoke-test handle. Harmless in production; used by automated verification.
    (window as unknown as { __neonfall?: Game }).__neonfall = game;

    const fontReady = document.fonts ? document.fonts.ready.catch(() => undefined) : Promise.resolve();
    await Promise.all([
      fontReady,
      game.init((p, label) => setProgress(p, label)),
    ]);

    setProgress(100, 'THE TEMPLE AWAITS');
    const minSplash = 850;
    const remaining = minSplash - (performance.now() - startedAt);
    if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));

    if (loading) {
      loading.classList.add('is-leaving');
      window.setTimeout(() => {
        loading.hidden = true;
        loading.classList.remove('is-leaving');
      }, 260);
    }
  } catch (err) {
    console.error('[SUNFALL] boot failure', err);
    if (status) {
      status.textContent = 'THE TEMPLE GATES REQUIRE WEBGL 2';
      status.style.color = '#ff8593';
    }
    if (percent) percent.textContent = 'ERR';
    if (fill) fill.style.width = '100%';
    if (fill) fill.style.background = 'linear-gradient(90deg, #ff3347, #ff2d8a)';
  }
}

void boot();
