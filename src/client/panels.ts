import { safeGet, safeSet, type KeyValueStore } from './storage.ts';

export type Side = 'left' | 'right';

interface SideElements {
  panel: HTMLElement;
  toggle: HTMLButtonElement;
}

const KEYS: Record<Side, string> = {
  left: 'study_timer_panel_left',
  right: 'study_timer_panel_right',
};

/**
 * The two side panels. On a wide screen they sit beside the timer and remember whether they
 * were hidden; on a narrow one they cover the page, and only one can be open at a time.
 */
export class Panels {
  readonly #sides: Record<Side, SideElements>;
  readonly #store: KeyValueStore;
  readonly #narrow: MediaQueryList;
  readonly #open: Record<Side, boolean> = { left: false, right: false };
  readonly #available: Record<Side, boolean> = { left: true, right: true };
  readonly #opened: Record<Side, (() => void)[]> = { left: [], right: [] };
  readonly #closed: Record<Side, (() => void)[]> = { left: [], right: [] };

  constructor(sides: Record<Side, SideElements>, store: KeyValueStore, narrow: MediaQueryList) {
    this.#sides = sides;
    this.#store = store;
    this.#narrow = narrow;
    for (const side of ['left', 'right'] as const) {
      sides[side].toggle.addEventListener('click', () => {
        this.set(side, !this.#open[side], true);
      });
    }
    narrow.addEventListener('change', () => {
      this.#applyDefaults();
    });
  }

  /** Call once listeners are attached so panels that start open load their data. */
  start(): void {
    this.#applyDefaults();
  }

  isOpen(side: Side): boolean {
    return this.#open[side] && this.#available[side];
  }

  onOpen(side: Side, listener: () => void): void {
    this.#opened[side].push(listener);
  }

  onClose(side: Side, listener: () => void): void {
    this.#closed[side].push(listener);
  }

  setAvailable(side: Side, available: boolean): void {
    this.#available[side] = available;
    this.#sides[side].toggle.classList.toggle('hidden', !available);
    this.#render(side);
  }

  set(side: Side, open: boolean, byUser = false): void {
    if (open && this.#narrow.matches) {
      const other = side === 'left' ? 'right' : 'left';
      this.set(other, false);
    }
    if (byUser && !this.#narrow.matches) safeSet(this.#store, KEYS[side], open ? 'open' : 'closed');
    this.#open[side] = open;
    this.#render(side);
  }

  #applyDefaults(): void {
    for (const side of ['left', 'right'] as const) {
      const wide = !this.#narrow.matches;
      this.#open[side] = wide && safeGet(this.#store, KEYS[side]) !== 'closed';
      this.#render(side);
    }
  }

  #render(side: Side): void {
    const { panel, toggle } = this.#sides[side];
    const open = this.isOpen(side);
    const was = !panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !open);
    toggle.setAttribute('aria-pressed', String(open));
    if (open && !was)
      this.#opened[side].forEach((fn) => {
        fn();
      });
    if (!open && was)
      this.#closed[side].forEach((fn) => {
        fn();
      });
  }
}
