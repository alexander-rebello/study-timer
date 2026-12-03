import { el } from './dom.ts';

/**
 * One suggestion pill: a button for the value plus a small remove button in its top-right corner
 * (shown on hover or focus by CSS). Callers tag the returned element with their own data attributes;
 * clicks on the remove button carry `data-forget`.
 */
export function suggestionChip(
  label: string,
  active: boolean,
  texts: { title?: string; forgetLabel: string },
): HTMLElement {
  const chip = el('span', active ? 'chip active' : 'chip');
  const choose = el('button', 'chip-main', label);
  choose.type = 'button';
  if (texts.title !== undefined) choose.title = texts.title;
  const forget = el('button', 'chip-x', '×');
  forget.type = 'button';
  forget.dataset.forget = '';
  forget.setAttribute('aria-label', texts.forgetLabel);
  forget.title = texts.forgetLabel;
  chip.append(choose, forget);
  return chip;
}
