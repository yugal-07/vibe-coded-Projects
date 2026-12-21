// Keyboard, mouse and pointer-lock input. Game logic polls state each frame.

const PREVENT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab']);

export class Input {
  private down = new Set<string>();
  private hits = new Set<string>();
  private canvas: HTMLCanvasElement;
  mouseDX = 0;
  mouseDY = 0;
  /** True on the frame of a left click while the pointer is locked. */
  click = false;
  locked = false;
  /** Called when the player clicks the canvas while not locked (to request pointer lock). */
  onLockClick: (() => void) | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab') e.preventDefault();
      if (PREVENT.has(e.code)) e.preventDefault();
      if (!e.repeat) this.hits.add(e.code);
      this.down.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.down.clear();
      this.hits.clear();
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) {
        this.down.clear();
        this.click = false;
      }
    });
    document.addEventListener('mousemove', (e) => {
      if (this.locked) {
        this.mouseDX += e.movementX;
        this.mouseDY += e.movementY;
      }
    });
    canvas.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (this.locked) this.click = true;
      else this.onLockClick?.();
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  isDown(code: string): boolean {
    return this.down.has(code);
  }

  /** True once per key press. */
  hit(code: string): boolean {
    return this.hits.has(code);
  }

  requestLock(): void {
    const el = this.canvas as HTMLCanvasElement & { requestPointerLock?: (opts?: { unadjustedMovement?: boolean }) => Promise<void> | void };
    if (!this.locked && el.requestPointerLock) {
      try {
        const res = el.requestPointerLock();
        if (res && typeof (res as Promise<void>).catch === 'function') (res as Promise<void>).catch(() => undefined);
      } catch {
        /* ignore */
      }
    }
  }

  exitLock(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /** Clear edge-triggered state (after the first sim step of the frame). */
  consumeEdges(): void {
    this.hits.clear();
    this.click = false;
  }

  endFrame(): void {
    this.mouseDX = 0;
    this.mouseDY = 0;
  }
}
