import { flushStyles } from './dom.ts';
import { safeGet, safeSet, type KeyValueStore } from './storage.ts';

export type Side = 'left' | 'right';

/** Matches the slide transition on .panel in styles.css. */
const SLIDE_MS = 260;

interface SideElements {
  panel: HTMLElement;
  toggle: HTMLButtonElement;
}

/** Which page the panels are on, and which of them start open there until the user chooses. */
export interface PanelContext {
  name: string;
  defaultOpen: Record<Side, boolean>;
}

/**
 * The two side panels. On a wide screen they sit beside the timer and remember whether they
 * were hidden; on a narrow one they cover the page, and only one can be open at a time.
 */
export class Panels {
  readonly #sides: Record<Side, SideElements>;
  readonly #store: KeyValueStore;
  readonly #narrow: MediaQueryList;
  readonly #context: PanelContext;
  readonly #open: Record<Side, boolean> = { left: false, right: false };
  readonly #available: Record<Side, boolean> = { left: true, right: true };
  /** What each panel currently shows, so a slide in progress still counts as its target state. */
  readonly #shown: Record<Side, boolean> = { left: false, right: false };
  readonly #slides: Record<Side, number | null> = { left: null, right: null };
  readonly #opened: Record<Side, (() => void)[]> = { left: [], right: [] };
  readonly #closed: Record<Side, (() => void)[]> = { left: [], right: [] };

  constructor(
    sides: Record<Side, SideElements>,
    store: KeyValueStore,
    narrow: MediaQueryList,
    context: PanelContext,
  ) {
    this.#context = context;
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
    if (byUser && !this.#narrow.matches)
      safeSet(this.#store, this.#key(side), open ? 'open' : 'closed');
    this.#open[side] = open;
    this.#render(side);
  }

  #applyDefaults(): void {
    for (const side of ['left', 'right'] as const) {
      const saved = safeGet(this.#store, this.#key(side));
      const preferred = saved === null ? this.#context.defaultOpen[side] : saved === 'open';
      this.#open[side] = !this.#narrow.matches && preferred;
      this.#render(side);
    }
  }

  /** Personal and shared pages remember their choices separately, since they have different defaults. */
  #key(side: Side): string {
    return `study_timer_panel_${this.#context.name}_${side}`;
  }

  #render(side: Side): void {
    const { panel, toggle } = this.#sides[side];
    const open = this.isOpen(side);
    toggle.setAttribute('aria-pressed', String(open));
    if (open === this.#shown[side]) return;
    this.#shown[side] = open;
    this.#slide(panel, side, open);
    const listeners = open ? this.#opened[side] : this.#closed[side];
    listeners.forEach((fn) => {
      fn();
    });
  }

  /** Slides the panel to its own edge instead of snapping it; `hidden` only lands once it is out of sight. */
  #slide(panel: HTMLElement, side: Side, open: boolean): void {
    const pending = this.#slides[side];
    if (pending !== null) window.clearTimeout(pending);
    this.#slides[side] = null;
    if (open) {
      if (panel.classList.contains('hidden')) {
        panel.classList.remove('hidden');
        panel.classList.add('collapsed');
        // Force a style flush so the opacity change below runs as a transition.
        flushStyles(panel);
      }
      panel.classList.remove('collapsed');
      return;
    }
    panel.classList.add('collapsed');
    this.#slides[side] = window.setTimeout(() => {
      panel.classList.add('hidden');
      panel.classList.remove('collapsed');
      this.#slides[side] = null;
    }, SLIDE_MS);
  }
}
