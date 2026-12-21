// NEERUKONDA NIGHTS bootstrap: fonts, styles, then the game.

import '@fontsource/pacifico/400.css';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-condensed/800.css';
import './styles.css';
import { Game } from './game/game';

function fatal(message: string): void {
  const box = document.getElementById('fatal');
  if (box) {
    box.hidden = false;
    box.textContent = message;
  }
}

function boot(): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  if (!canvas) {
    fatal('Game canvas not found.');
    return;
  }
  try {
    const game = new Game(canvas);
    (window as unknown as { __neer?: Game }).__neer = game;
    game.start();
  } catch (err) {
    console.error('[NEERUKONDA NIGHTS] boot failure', err);
    fatal('NEERUKONDA NIGHTS needs WebGL. Enable hardware acceleration or try another browser.');
  }
}

boot();
