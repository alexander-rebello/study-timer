/**
 * The single status line above the tab bar. It replaces toasts and banners: errors win over
 * short-lived confirmations, which win over standing hints.
 */
export class Notice {
  readonly #node: HTMLElement;
  #error = '';
  #info = '';
  #hint = '';
  #timer: number | null = null;

  constructor(node: HTMLElement) {
    this.#node = node;
  }

  error(message: string | null): void {
    this.#error = message ?? '';
    this.#render();
  }

  hint(message: string | null): void {
    this.#hint = message ?? '';
    this.#render();
  }

  info(message: string, ms = 2500): void {
    this.#info = message;
    if (this.#timer !== null) window.clearTimeout(this.#timer);
    this.#timer = window.setTimeout(() => {
      this.#info = '';
      this.#render();
    }, ms);
    this.#render();
  }

  #render(): void {
    this.#node.textContent = this.#error || this.#info || this.#hint;
    this.#node.classList.toggle('error', this.#error !== '');
  }
}
