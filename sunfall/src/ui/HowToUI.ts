const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export class HowToController {
  private readonly modal: HTMLElement | null;
  private readonly abort = new AbortController();
  private previousFocus: HTMLElement | null = null;

  constructor() {
    this.modal = document.getElementById('modal-howto');
    const { signal } = this.abort;

    for (const el of document.querySelectorAll<HTMLElement>('[data-open="howto"]')) {
      el.addEventListener('click', () => this.open(), { signal });
    }
    for (const el of this.modal?.querySelectorAll<HTMLElement>('[data-close="howto"]') ?? []) {
      el.addEventListener('click', () => this.close(), { signal });
    }
    // Capture phase so the modal wins over Game/menu keydown handlers.
    document.addEventListener('keydown', (e) => this.onKeydown(e), { capture: true, signal });
  }

  open(): void {
    const modal = this.modal;
    if (!modal || this.isOpen()) return;
    const active = document.activeElement;
    this.previousFocus = active instanceof HTMLElement ? active : null;
    modal.hidden = false;
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    (modal.querySelector<HTMLElement>(FOCUSABLE) ?? modal).focus();
  }

  close(): void {
    const modal = this.modal;
    if (!modal || !this.isOpen()) return;
    modal.classList.remove('is-open');
    modal.hidden = true;
    modal.setAttribute('aria-hidden', 'true');
    const previous = this.previousFocus;
    this.previousFocus = null;
    if (previous?.isConnected) previous.focus();
  }

  isOpen(): boolean {
    return !!this.modal && !this.modal.hidden && this.modal.classList.contains('is-open');
  }

  dispose(): void {
    this.abort.abort();
    this.close();
  }

  private onKeydown(e: KeyboardEvent): void {
    if (!this.isOpen()) return;
    if (e.key !== 'Escape' && e.key !== 'Enter') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.close();
  }
}
