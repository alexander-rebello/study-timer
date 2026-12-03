export const VIEW_NAMES = ['timer', 'set', 'stats', 'board', 'me'] as const;
export type ViewName = (typeof VIEW_NAMES)[number];

export function asViewName(value: string | undefined): ViewName | undefined {
  return VIEW_NAMES.find((name) => name === value);
}

/**
 * The page is one fixed screen. Sections replace each other in place instead of opening
 * dialogs or scrolling, so every screen has to fit the viewport by itself.
 */
export class Views {
  #current: ViewName = 'timer';
  readonly #root: ParentNode;
  readonly #enter = new Map<ViewName, (() => void)[]>();
  readonly #leave = new Map<ViewName, (() => void)[]>();

  constructor(root: ParentNode) {
    this.#root = root;
    root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((button) => {
      button.addEventListener('click', () => {
        const name = asViewName(button.dataset.tab);
        if (name) this.go(name);
      });
    });
    this.#apply();
  }

  get current(): ViewName {
    return this.#current;
  }

  onEnter(name: ViewName, listener: () => void): void {
    this.#enter.set(name, [...(this.#enter.get(name) ?? []), listener]);
  }

  onLeave(name: ViewName, listener: () => void): void {
    this.#leave.set(name, [...(this.#leave.get(name) ?? []), listener]);
  }

  go(name: ViewName): void {
    if (name === this.#current) return;
    const previous = this.#current;
    this.#current = name;
    this.#apply();
    this.#leave.get(previous)?.forEach((listener) => {
      listener();
    });
    this.#enter.get(name)?.forEach((listener) => {
      listener();
    });
  }

  /** Hides a tab that has nothing to offer right now; leaves its view if it is open. */
  setAvailable(name: ViewName, available: boolean): void {
    this.#root.querySelectorAll<HTMLElement>(`[data-tab="${name}"]`).forEach((tab) => {
      tab.classList.toggle('hidden', !available);
    });
    if (!available && this.#current === name) this.go('timer');
  }

  #apply(): void {
    this.#root.querySelectorAll<HTMLElement>('[data-view]').forEach((view) => {
      view.classList.toggle('hidden', view.dataset.view !== this.#current);
    });
    this.#root.querySelectorAll<HTMLElement>('[data-tab]').forEach((tab) => {
      if (tab.dataset.tab === this.#current) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });
  }
}
