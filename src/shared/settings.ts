export const THEMES = ['system', 'light', 'dark'] as const;
export type ThemeChoice = (typeof THEMES)[number];

/** How the countdown is drawn: a segmented digital display, or an analog watch face. */
export const CLOCK_STYLES = ['led', 'analog', 'ring', 'flip', 'minimal', 'dots'] as const;
export type ClockStyle = (typeof CLOCK_STYLES)[number];

/** Each palette defines an accent for both the dark and the light theme. */
export const PALETTES = [
  'amber',
  'gold',
  'coral',
  'rose',
  'violet',
  'ice',
  'teal',
  'mint',
  'lime',
  'mono',
] as const;
export type PaletteId = (typeof PALETTES)[number];

export interface PomodoroPreset {
  focusMin: number;
  breakMin: number;
}

export interface UserSettings {
  sound: boolean;
  /** Tucks the timer settings away while a timer runs. */
  hideTimerSettings: boolean;
  theme: ThemeChoice;
  clock: ClockStyle;
  /** Drains the page background as the phase runs out, behind any watch. */
  fillEffect: boolean;
  palette: PaletteId;
  /** Countdown suggestions in minutes. Removable; the defaults are only the starting list. */
  timerPresets: number[];
  pomodoroPresets: PomodoroPreset[];
}

export const TIMER_PRESET_LIMIT = 8;
export const POMODORO_PRESET_LIMIT = 6;
export const MAX_TIMER_PRESET_MIN = 24 * 60;
export const MAX_FOCUS_MIN = 180;
export const MAX_BREAK_MIN = 60;

export const DEFAULT_SETTINGS: Readonly<UserSettings> = {
  sound: true,
  hideTimerSettings: true,
  theme: 'system',
  clock: 'led',
  fillEffect: false,
  palette: 'amber',
  timerPresets: [30, 45, 60],
  pomodoroPresets: [
    { focusMin: 25, breakMin: 5 },
    { focusMin: 50, breakMin: 10 },
  ],
};

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.find((candidate) => candidate === value) ?? fallback;
}

function isMinutes(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max;
}

function timerPresets(value: unknown): number[] {
  if (!Array.isArray(value)) return [...DEFAULT_SETTINGS.timerPresets];
  const seen = new Set<number>();
  for (const item of value as unknown[]) {
    if (isMinutes(item, MAX_TIMER_PRESET_MIN)) seen.add(item);
  }
  return [...seen].slice(0, TIMER_PRESET_LIMIT);
}

function pomodoroPresets(value: unknown): PomodoroPreset[] {
  if (!Array.isArray(value)) return DEFAULT_SETTINGS.pomodoroPresets.map((p) => ({ ...p }));
  const result: PomodoroPreset[] = [];
  for (const item of value as unknown[]) {
    if (typeof item !== 'object' || item === null) continue;
    const { focusMin, breakMin } = item as Record<string, unknown>;
    if (!isMinutes(focusMin, MAX_FOCUS_MIN) || !isMinutes(breakMin, MAX_BREAK_MIN)) continue;
    if (result.some((p) => p.focusMin === focusMin && p.breakMin === breakMin)) continue;
    result.push({ focusMin, breakMin });
  }
  return result.slice(0, POMODORO_PRESET_LIMIT);
}

/**
 * Turns untrusted input into valid settings. Every field falls back to its default on its own,
 * so a stale or partial blob never discards the rest. An explicitly empty preset list is kept:
 * removing every suggestion is a valid choice.
 */
export function parseSettings(raw: unknown): UserSettings {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  // 'fill' used to be a watch type; saved copies keep its look as a watch plus the effect.
  const legacyFill = o.clock === 'fill';
  return {
    sound: typeof o.sound === 'boolean' ? o.sound : DEFAULT_SETTINGS.sound,
    hideTimerSettings:
      typeof o.hideTimerSettings === 'boolean'
        ? o.hideTimerSettings
        : DEFAULT_SETTINGS.hideTimerSettings,
    theme: oneOf(o.theme, THEMES, DEFAULT_SETTINGS.theme),
    clock: oneOf(o.clock, CLOCK_STYLES, DEFAULT_SETTINGS.clock),
    fillEffect: legacyFill || (typeof o.fillEffect === 'boolean' ? o.fillEffect : false),
    palette: oneOf(o.palette, PALETTES, DEFAULT_SETTINGS.palette),
    timerPresets: timerPresets(o.timerPresets),
    pomodoroPresets: pomodoroPresets(o.pomodoroPresets),
  };
}

/** Adds a suggestion at the end, dropping the oldest when full. Existing values are kept as is. */
export function withTimerPreset(presets: readonly number[], minutes: number): number[] {
  if (presets.includes(minutes)) return [...presets];
  return [...presets, minutes].slice(-TIMER_PRESET_LIMIT);
}

export function withPomodoroPreset(
  presets: readonly PomodoroPreset[],
  preset: PomodoroPreset,
): PomodoroPreset[] {
  if (presets.some((p) => p.focusMin === preset.focusMin && p.breakMin === preset.breakMin)) {
    return [...presets];
  }
  return [...presets, preset].slice(-POMODORO_PRESET_LIMIT);
}
