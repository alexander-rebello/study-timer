export function byId<T extends HTMLElement>(id: string, type: new () => T): T {
  const el = document.getElementById(id);
  if (!(el instanceof type)) throw new Error(`#${id} is missing or not a ${type.name}`);
  return el;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function show(node: HTMLElement, visible: boolean): void {
  node.classList.toggle('hidden', !visible);
}

/** Segmented control: marks the pressed button and reports which value was chosen. */
export function initSegmented<T extends string>(
  group: HTMLElement,
  attribute: string,
  values: readonly T[],
  onChange: (value: T) => void,
): void {
  group.addEventListener('click', (e) => {
    const button =
      e.target instanceof Element
        ? e.target.closest<HTMLButtonElement>(`[data-${attribute}]`)
        : null;
    const value = values.find((v) => v === button?.dataset[toCamel(attribute)]);
    if (value === undefined) return;
    group.querySelectorAll<HTMLButtonElement>(`[data-${attribute}]`).forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset[toCamel(attribute)] === value));
    });
    onChange(value);
  });
}

function toCamel(attribute: string): string {
  return attribute.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}
