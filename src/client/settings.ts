import { safeGet, safeSet, type KeyValueStore } from './storage.ts';

const SOUND_KEY = 'study_timer_sound';
const NOTIFY_KEY = 'study_timer_notify';

export function isSoundEnabled(store: KeyValueStore): boolean {
  return safeGet(store, SOUND_KEY) !== 'off';
}

export function setSoundEnabled(store: KeyValueStore, enabled: boolean): void {
  safeSet(store, SOUND_KEY, enabled ? 'on' : 'off');
}

export function isNotifyEnabled(store: KeyValueStore): boolean {
  return safeGet(store, NOTIFY_KEY) === 'on';
}

export function setNotifyEnabled(store: KeyValueStore, enabled: boolean): void {
  safeSet(store, NOTIFY_KEY, enabled ? 'on' : 'off');
}

const THEME_KEY = 'study_timer_theme';
export const THEME_CHOICES = ['system', 'light', 'dark'] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];

export function getTheme(store: KeyValueStore): ThemeChoice {
  const value = safeGet(store, THEME_KEY);
  return THEME_CHOICES.find((c) => c === value) ?? 'system';
}

export function setTheme(store: KeyValueStore, choice: ThemeChoice): void {
  safeSet(store, THEME_KEY, choice);
}
