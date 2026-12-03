import { safeGet, safeSet, type KeyValueStore } from './storage.ts';

const SOUND_KEY = 'study_timer_sound';

export function isSoundEnabled(store: KeyValueStore): boolean {
  return safeGet(store, SOUND_KEY) !== 'off';
}

export function setSoundEnabled(store: KeyValueStore, enabled: boolean): void {
  safeSet(store, SOUND_KEY, enabled ? 'on' : 'off');
}
