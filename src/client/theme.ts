import type { UserSettings } from '../shared/settings.ts';

/** Applies theme, palette and clock style to the page. "system" follows the OS theme. */
export function applyAppearance(
  settings: Pick<UserSettings, 'theme' | 'palette' | 'fillEffect'>,
): void {
  const root = document.documentElement;
  if (settings.theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = settings.theme;
  root.dataset.palette = settings.palette;
  if (settings.fillEffect) root.dataset.fill = 'on';
  else delete root.dataset.fill;
  // The browser chrome follows the page background, which depends on theme and palette.
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
  if (bg !== '') document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg);
}
