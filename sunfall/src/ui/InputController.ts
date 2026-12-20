// NEONFALL — unified keyboard / gamepad / touch input sampling.

import type { InputState } from '../core/types';

type GameAction = 'left' | 'right' | 'boost' | 'brake' | 'jump' | 'pause';
type TouchAction = 'left' | 'right' | 'boost' | 'brake' | 'jump';

// Primary mapping uses KeyboardEvent.code; KEY_ACTIONS is the layout-safe fallback.
const CODE_ACTIONS: Readonly<Record<string, GameAction>> = {
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  KeyW: 'boost',
  ArrowUp: 'boost',
  ShiftLeft: 'boost',
  ShiftRight: 'boost',
  KeyS: 'brake',
  ArrowDown: 'brake',
  Space: 'jump',
  Escape: 'pause',
  KeyP: 'pause',
};

const KEY_ACTIONS: Readonly<Record<string, GameAction>> = {
  a: 'left',
  arrowleft: 'left',
  d: 'right',
  arrowright: 'right',
  w: 'boost',
  arrowup: 'boost',
  shift: 'boost',
  s: 'brake',
  arrowdown: 'brake',
  ' ': 'jump',
  spacebar: 'jump',
  escape: 'pause',
  esc: 'pause',
  p: 'pause',
};

const TOUCH_ACTIONS: Readonly<Record<string, TouchAction>> = {
  left: 'left',
  right: 'right',
  boost: 'boost',
  brake: 'brake',
  jump: 'jump',
};

const STICK_DEADZONE = 0.16;
const TRIGGER_THRESHOLD = 0.35;
const MAX_QUEUED_JUMPS = 2;

function actionForEvent(e: KeyboardEvent): GameAction | null {
  if (e.code && CODE_ACTIONS[e.code]) return CODE_ACTIONS[e.code];
  const key = typeof e.key === 'string' ? e.key.toLowerCase() : '';
  return KEY_ACTIONS[key] ?? null;
}

function isEscapeEvent(e: KeyboardEvent): boolean {
  return e.code === 'Escape' || e.key === 'Escape' || e.key === 'Esc';
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function isPadButtonDown(button: GamepadButton | null | undefined): boolean {
  if (!button) return false;
  return button.pressed || (typeof button.value === 'number' && button.value > TRIGGER_THRESHOLD);
}

export class InputController {
  /** Reused output object; callers must not keep the reference. */
  private readonly state: InputState = {
    steer: 0,
    boost: false,
    brake: false,
    jump: false,
    jumpPressed: false,
    pausePressed: false,
  };

  private enabled = true;
  private pauseHandler: (() => void) | null = null;

  // Keyboard: key id -> action so two keys mapped to one action don't cancel each other on release.
  private readonly heldKeys = new Map<string, GameAction>();
  private keyLeft = false;
  private keyRight = false;
  private keyBoost = false;
  private keyBrake = false;
  private keyJump = false;

  // One-shot edges consumed by sample().
  private jumpQueued = 0;
  private pauseQueued = false;

  // Touch: active pointerId -> action.
  private readonly touchPointers = new Map<number, TouchAction>();
  private touchLeft = false;
  private touchRight = false;
  private touchBoost = false;
  private touchBrake = false;
  private touchJump = false;
  private touchButtons: HTMLElement[] = [];
  private touchContainer: HTMLElement | null = null;
  private touchBound = false;

  // Gamepad (polled in sample()).
  private padSteer = 0;
  private padBoost = false;
  private padBrake = false;
  private padJump = false;
  private prevPadJump = false;
  private prevPadPause = false;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.onKeyDown);
      window.addEventListener('keyup', this.onKeyUp);
      window.addEventListener('blur', this.onBlur);
      window.addEventListener('pointerup', this.onTouchUp);
      window.addEventListener('pointercancel', this.onTouchUp);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
    this.bindTouch();
  }

  /** Poll once per frame. Returns a reused mutable InputState object (do not store reference). */
  sample(dt: number): InputState {
    const out = this.state;
    if (!this.enabled) {
      // Keep tracking gamepad holds silently so re-enabling while a button is held doesn't fire an edge.
      this.pollGamepad(false);
      out.steer = 0;
      out.boost = false;
      out.brake = false;
      out.jump = false;
      out.jumpPressed = false;
      out.pausePressed = false;
      return out;
    }

    this.pollGamepad(true);

    let steer =
      (this.keyRight ? 1 : 0) -
      (this.keyLeft ? 1 : 0) +
      (this.touchRight ? 1 : 0) -
      (this.touchLeft ? 1 : 0) +
      this.padSteer;
    if (steer > 1) steer = 1;
    else if (steer < -1) steer = -1;

    out.steer = steer;
    out.boost = this.keyBoost || this.touchBoost || this.padBoost;
    out.brake = this.keyBrake || this.touchBrake || this.padBrake;
    out.jump = this.keyJump || this.touchJump || this.padJump;

    out.jumpPressed = false;
    if (this.jumpQueued > 0) {
      this.jumpQueued--;
      out.jumpPressed = true;
    }

    out.pausePressed = this.pauseQueued;
    this.pauseQueued = false;
    return out;
  }

  /** When disabled, sample() returns fully neutral state (no steer/boost/brake/jump/pause) and held touch/keyboard state is reset. */
  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (!enabled) {
      this.reset();
    } else if (!this.touchBound) {
      this.bindTouch();
    }
  }

  /** Optional immediate callback fired on Escape/P keydown (keydown event). pausePressed in sample() also reflects queued pause presses. */
  setPauseHandler(handler: (() => void) | null): void {
    this.pauseHandler = handler;
  }

  /** Clear all held state/queues. */
  reset(): void {
    this.heldKeys.clear();
    this.keyLeft = false;
    this.keyRight = false;
    this.keyBoost = false;
    this.keyBrake = false;
    this.keyJump = false;

    this.touchPointers.clear();
    this.touchLeft = false;
    this.touchRight = false;
    this.touchBoost = false;
    this.touchBrake = false;
    this.touchJump = false;

    this.jumpQueued = 0;
    this.pauseQueued = false;

    this.padSteer = 0;
    this.padBoost = false;
    this.padBrake = false;
    this.padJump = false;
    this.prevPadJump = false;
    this.prevPadPause = false;

    this.state.steer = 0;
    this.state.boost = false;
    this.state.brake = false;
    this.state.jump = false;
    this.state.jumpPressed = false;
    this.state.pausePressed = false;
  }

  /** Removes all listeners and clears state. */
  dispose(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.onKeyDown);
      window.removeEventListener('keyup', this.onKeyUp);
      window.removeEventListener('blur', this.onBlur);
      window.removeEventListener('pointerup', this.onTouchUp);
      window.removeEventListener('pointercancel', this.onTouchUp);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
    this.unbindTouch();
    this.pauseHandler = null;
    this.reset();
  }

  // ── Keyboard ────────────────────────────────────────────────────────────

  private keyId(e: KeyboardEvent): string {
    return e.code ? e.code : `key:${typeof e.key === 'string' ? e.key.toLowerCase() : ''}`;
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const editable = isEditableTarget(e.target);
    const escape = isEscapeEvent(e);
    if (editable && !escape) return;
    const action = escape ? 'pause' : actionForEvent(e);
    if (!action) return;
    if (!this.enabled) return;
    // Escape is left to the browser (exits fullscreen); every other game key suppresses scroll/typeahead.
    if (!escape) e.preventDefault();
    if (e.repeat) return;

    const id = this.keyId(e);
    if (this.heldKeys.has(id)) return;
    this.heldKeys.set(id, action);
    this.recomputeKeyFlags();

    if (action === 'jump') {
      this.queueJump();
    } else if (action === 'pause') {
      this.pauseQueued = true;
      const handler = this.pauseHandler;
      if (handler) handler();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    // Remove both possible ids so a code-less keydown can never leave a stuck key.
    let changed = false;
    if (e.code && this.heldKeys.delete(e.code)) changed = true;
    const key = typeof e.key === 'string' ? e.key.toLowerCase() : '';
    if (key && this.heldKeys.delete(`key:${key}`)) changed = true;
    if (changed) this.recomputeKeyFlags();
  };

  private recomputeKeyFlags(): void {
    let left = false;
    let right = false;
    let boost = false;
    let brake = false;
    let jump = false;
    for (const action of this.heldKeys.values()) {
      if (action === 'left') left = true;
      else if (action === 'right') right = true;
      else if (action === 'boost') boost = true;
      else if (action === 'brake') brake = true;
      else if (action === 'jump') jump = true;
    }
    this.keyLeft = left;
    this.keyRight = right;
    this.keyBoost = boost;
    this.keyBrake = brake;
    this.keyJump = jump;
  }

  // ── Touch ───────────────────────────────────────────────────────────────

  private bindTouch(): void {
    if (this.touchBound || typeof document === 'undefined') return;
    const buttons = Array.from(document.querySelectorAll<HTMLElement>('.touch-btn[data-touch]'));
    if (buttons.length === 0) return;
    for (const btn of buttons) {
      btn.addEventListener('pointerdown', this.onTouchDown);
      btn.addEventListener('pointerup', this.onTouchUp);
      btn.addEventListener('pointercancel', this.onTouchUp);
      btn.addEventListener('pointerleave', this.onTouchUp);
    }
    this.touchButtons = buttons;
    const container = buttons[0].closest<HTMLElement>('#touch-controls');
    if (container) {
      container.addEventListener('contextmenu', this.onTouchContextMenu);
      this.touchContainer = container;
    }
    this.touchBound = true;
  }

  private unbindTouch(): void {
    for (const btn of this.touchButtons) {
      btn.removeEventListener('pointerdown', this.onTouchDown);
      btn.removeEventListener('pointerup', this.onTouchUp);
      btn.removeEventListener('pointercancel', this.onTouchUp);
      btn.removeEventListener('pointerleave', this.onTouchUp);
    }
    this.touchButtons = [];
    if (this.touchContainer) {
      this.touchContainer.removeEventListener('contextmenu', this.onTouchContextMenu);
      this.touchContainer = null;
    }
    this.touchBound = false;
  }

  private onTouchDown = (e: PointerEvent): void => {
    if (!this.enabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const el = e.currentTarget as HTMLElement | null;
    const action: TouchAction | undefined = el ? TOUCH_ACTIONS[el.dataset.touch ?? ''] : undefined;
    if (!action) return;
    e.preventDefault();
    if (this.touchPointers.has(e.pointerId)) return;
    this.touchPointers.set(e.pointerId, action);
    this.recomputeTouchFlags();
    if (action === 'jump') this.queueJump();
  };

  private onTouchUp = (e: PointerEvent): void => {
    if (this.touchPointers.delete(e.pointerId)) this.recomputeTouchFlags();
  };

  private onTouchContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  private recomputeTouchFlags(): void {
    let left = false;
    let right = false;
    let boost = false;
    let brake = false;
    let jump = false;
    for (const action of this.touchPointers.values()) {
      if (action === 'left') left = true;
      else if (action === 'right') right = true;
      else if (action === 'boost') boost = true;
      else if (action === 'brake') brake = true;
      else if (action === 'jump') jump = true;
    }
    this.touchLeft = left;
    this.touchRight = right;
    this.touchBoost = boost;
    this.touchBrake = brake;
    this.touchJump = jump;
  }

  // ── Gamepad ─────────────────────────────────────────────────────────────

  private pollGamepad(allowEdges: boolean): void {
    let pad: Gamepad | null = null;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
        const pads = navigator.getGamepads();
        if (pads) {
          for (let i = 0; i < pads.length; i++) {
            const p = pads[i];
            if (p && p.connected !== false) {
              pad = p;
              break;
            }
          }
        }
      }
    } catch {
      pad = null;
    }

    if (!pad) {
      this.padSteer = 0;
      this.padBoost = false;
      this.padBrake = false;
      this.padJump = false;
      this.prevPadJump = false;
      this.prevPadPause = false;
      return;
    }

    const axes: ArrayLike<number> | undefined = pad.axes;
    const buttons: ArrayLike<GamepadButton> | undefined = pad.buttons;

    let steer = 0;
    const raw = axes && axes.length > 0 ? axes[0] : 0;
    if (typeof raw === 'number' && Number.isFinite(raw) && Math.abs(raw) > STICK_DEADZONE) {
      const mag = Math.min(1, (Math.abs(raw) - STICK_DEADZONE) / (1 - STICK_DEADZONE));
      steer = raw < 0 ? -mag : mag;
    } else {
      // Fall back to d-pad left/right when the stick is centered.
      const dl = isPadButtonDown(buttons?.[14]);
      const dr = isPadButtonDown(buttons?.[15]);
      steer = (dr ? 1 : 0) - (dl ? 1 : 0);
    }

    const jump = isPadButtonDown(buttons?.[0]);
    const boost = isPadButtonDown(buttons?.[7]) || isPadButtonDown(buttons?.[5]);
    const brake = isPadButtonDown(buttons?.[6]) || isPadButtonDown(buttons?.[4]);
    const pause = isPadButtonDown(buttons?.[9]);

    if (allowEdges) {
      if (jump && !this.prevPadJump) this.queueJump();
      if (pause && !this.prevPadPause) this.pauseQueued = true;
    }
    this.prevPadJump = jump;
    this.prevPadPause = pause;

    this.padSteer = steer;
    this.padBoost = boost;
    this.padBrake = brake;
    this.padJump = jump;
  }

  // ── Shared ──────────────────────────────────────────────────────────────

  private queueJump(): void {
    if (this.jumpQueued < MAX_QUEUED_JUMPS) this.jumpQueued++;
  }

  private onBlur = (): void => {
    this.reset();
  };

  private onVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.hidden) this.reset();
  };
}
