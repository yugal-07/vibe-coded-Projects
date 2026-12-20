export type ToastKind = 'info' | 'success' | 'warn' | 'error';

const DEFAULT_DURATION_MS = 2600;
const MIN_DURATION_MS = 600;

let hideTimer: number | null = null;

function clearTimer(): void {
  if (hideTimer !== null) {
    if (typeof window !== 'undefined') window.clearTimeout(hideTimer);
    hideTimer = null;
  }
}

/** Show a transient message in #toast. Replaces current message/timer. Safe if #toast missing. */
export function showToast(
  message: string,
  kind: ToastKind = 'info',
  durationMs: number = DEFAULT_DURATION_MS,
): void {
  clearTimer();
  if (typeof document === 'undefined') return;
  const el = document.querySelector<HTMLElement>('#toast');
  if (!el) return;

  el.textContent = message;
  el.dataset.kind = kind ?? 'info';

  // Restart the CSS entry animation when a toast is already visible.
  el.classList.remove('is-visible');
  void el.offsetWidth;
  el.classList.add('is-visible');

  const ms = Number.isFinite(durationMs) ? Math.max(MIN_DURATION_MS, durationMs) : DEFAULT_DURATION_MS;
  if (typeof window !== 'undefined') {
    hideTimer = window.setTimeout(() => {
      hideTimer = null;
      el.classList.remove('is-visible');
    }, ms);
  }
}

export function hideToast(): void {
  clearTimer();
  if (typeof document === 'undefined') return;
  document.querySelector<HTMLElement>('#toast')?.classList.remove('is-visible');
}
