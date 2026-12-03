import type { ThemeChoice } from './settings.ts';

const BAR_COLORS = { dark: '#0a0908', light: '#f3eee4' };

/** Forces a theme, or follows the system when the choice is "system". */
export function applyTheme(choice: ThemeChoice): void {
  const root = document.documentElement;
  if (choice === 'system') delete root.dataset.theme;
  else root.dataset.theme = choice;
  const dark =
    choice === 'dark' ||
    (choice === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', dark ? BAR_COLORS.dark : BAR_COLORS.light);
}
