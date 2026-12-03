import type { UserSettings } from '../shared/settings.ts';

const BAR_COLORS = { dark: '#0a0908', light: '#f3eee4' };

/** Applies theme, palette and clock style to the page. "system" follows the OS theme. */
export function applyAppearance(settings: Pick<UserSettings, 'theme' | 'palette' | 'clock'>): void {
  const root = document.documentElement;
  if (settings.theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = settings.theme;
  root.dataset.palette = settings.palette;
  root.dataset.clock = settings.clock;
  const dark =
    settings.theme === 'dark' ||
    (settings.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', dark ? BAR_COLORS.dark : BAR_COLORS.light);
}
