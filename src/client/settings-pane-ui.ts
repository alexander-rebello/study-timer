import { nextPaneState, type PaneEvent, type PaneState } from './settings-pane.ts';

/** Binds the state machine to the pane's elements. */
export class SettingsPane {
  readonly #pane: HTMLElement;
  readonly #content: HTMLElement;
  #state: PaneState = 'open';
  #enabled = true;

  constructor(
    pane: HTMLElement,
    content: HTMLElement,
    reveal: HTMLButtonElement,
    hide: HTMLButtonElement,
  ) {
    this.#pane = pane;
    this.#content = content;
    reveal.addEventListener('pointerenter', () => {
      this.dispatch({ type: 'hover' });
    });
    reveal.addEventListener('focus', () => {
      this.dispatch({ type: 'hover' });
    });
    reveal.addEventListener('pointerleave', () => {
      this.dispatch({ type: 'leave' });
    });
    reveal.addEventListener('blur', () => {
      this.dispatch({ type: 'leave' });
    });
    reveal.addEventListener('click', () => {
      this.dispatch({ type: 'open' });
    });
    hide.addEventListener('click', () => {
      this.dispatch({ type: 'close' });
    });
    this.#render();
  }

  /** With hiding switched off in the profile, the settings stay open whatever the timer does. */
  set enabled(value: boolean) {
    this.#enabled = value;
    this.#render();
  }

  dispatch(event: PaneEvent): void {
    this.#state = nextPaneState(this.#state, event);
    this.#render();
  }

  #render(): void {
    const view: PaneState = this.#enabled ? this.#state : 'open';
    for (const name of ['open', 'peek', 'closed'] as const) {
      this.#pane.classList.toggle(name, view === name);
    }
    this.#pane.classList.toggle('pinned', !this.#enabled);
    this.#content.inert = view !== 'open';
  }
}
