// Display formatting helpers shared by HUD, menus and results.

export function formatScore(n: number): string {
  return Math.max(0, Math.round(n)).toLocaleString('en-US');
}

export function formatDistance(meters: number): string {
  const m = Math.max(0, Math.floor(meters));
  return `${m.toLocaleString('en-US')} m`;
}

export function formatSpeedKmh(speedMs: number): string {
  return String(Math.round(Math.max(0, speedMs * 3.6)));
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, seconds);
  const mins = Math.floor(s / 60);
  const secs = Math.floor(s % 60);
  const tenths = Math.floor((s * 10) % 10);
  return `${mins}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function formatMultiplier(mult: number): string {
  return `×${Math.max(1, Math.round(mult))}`;
}

export function formatPercent(value: number): string {
  return `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`;
}
