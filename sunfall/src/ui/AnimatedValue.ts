// Tiny reusable number/text animation helpers for HUD and GameOverUI.

export interface CountUpOptions {
  from?: number;
  /** ms, default 700 */
  duration?: number;
  format?: (value: number) => string;
}

interface ActiveCount {
  raf: number;
}

const activeCounts = new WeakMap<HTMLElement, ActiveCount>();
const pulseTimers = new WeakMap<HTMLElement, Map<string, ReturnType<typeof setTimeout>>>();

function defaultFormat(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches === true;
}

/** Ease-out cubic. Clamped to [0, 1]. */
export function easeOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - x, 3);
}

/** Ease-out expo. Clamped to [0, 1]; exactly 1 at t = 1. */
export function easeOutExpo(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

/** Cancel a running countUp on el if any. */
export function cancelCountUp(el: HTMLElement): void {
  const state = activeCounts.get(el);
  if (!state) return;
  if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(state.raf);
  activeCounts.delete(el);
}

/** Animate textContent of el from `from` to `to` with ease-out, cancelling any prior animation on the same element. */
export function countUp(el: HTMLElement, to: number, opts?: CountUpOptions): void {
  cancelCountUp(el);

  const target = Number.isNaN(to) ? 0 : to;
  const rawFrom = opts?.from ?? 0;
  const from = Number.isNaN(rawFrom) ? 0 : rawFrom;
  const duration = opts?.duration ?? 700;
  const format = opts?.format ?? defaultFormat;

  if (
    !(duration > 0) ||
    typeof window === 'undefined' ||
    typeof requestAnimationFrame !== 'function' ||
    prefersReducedMotion()
  ) {
    el.textContent = format(target);
    return;
  }

  const state: ActiveCount = { raf: 0 };
  activeCounts.set(el, state);
  el.textContent = format(from);

  const startTime = performance.now();
  const tick = () => {
    if (activeCounts.get(el) !== state) return;
    const t = Math.min(1, Math.max(0, (performance.now() - startTime) / duration));
    if (t >= 1) {
      el.textContent = format(target);
      activeCounts.delete(el);
      return;
    }
    el.textContent = format(from + (target - from) * easeOutCubic(t));
    state.raf = requestAnimationFrame(tick);
  };
  state.raf = requestAnimationFrame(tick);
}

/** Restart a CSS animation class on an element (remove, force reflow, add); auto-removes after durationMs (default 600). */
export function pulseClass(el: HTMLElement, className: string, durationMs = 600): void {
  let timers = pulseTimers.get(el);
  if (!timers) {
    timers = new Map();
    pulseTimers.set(el, timers);
  }
  const prev = timers.get(className);
  if (prev !== undefined) clearTimeout(prev);

  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);

  const timer = setTimeout(() => {
    el.classList.remove(className);
    timers?.delete(className);
  }, durationMs);
  timers.set(className, timer);
}
