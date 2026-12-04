import type { ClockStyle, PaletteId } from '../shared/settings.ts';
import { safeGet, safeSet, type KeyValueStore } from './storage.ts';

const NOTIFY_KEY = 'study_timer_notify';

/**
 * Notifications are on unless switched off. They stay per device, because the browser's
 * permission is per device: syncing the switch would claim a permission other devices lack.
 */
export function isNotifyEnabled(store: KeyValueStore): boolean {
  return safeGet(store, NOTIFY_KEY) !== 'off';
}

export function setNotifyEnabled(store: KeyValueStore, enabled: boolean): void {
  safeSet(store, NOTIFY_KEY, enabled ? 'on' : 'off');
}

export const CLOCK_LABELS: Readonly<Record<ClockStyle, string>> = {
  led: 'Digital',
  analog: 'Analog',
  ring: 'Ring',
  flip: 'Flip',
  minimal: 'Minimal',
  fill: 'Fill',
  dots: 'Dots',
};

export const PALETTE_LABELS: Readonly<Record<PaletteId, string>> = {
  amber: 'Amber',
  gold: 'Gold',
  coral: 'Coral',
  rose: 'Rose',
  violet: 'Violet',
  ice: 'Ice',
  teal: 'Teal',
  mint: 'Mint',
  lime: 'Lime',
  mono: 'Mono',
};
