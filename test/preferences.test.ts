import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Preferences, SETTINGS_KEY, readLocal } from '../src/client/preferences.ts';
import { isNotifyEnabled, setNotifyEnabled } from '../src/client/settings.ts';
import type { KeyValueStore } from '../src/client/storage.ts';
import {
  CLOCK_STYLES,
  DEFAULT_SETTINGS,
  TIMER_PRESET_LIMIT,
  parseSettings,
  withPomodoroPreset,
  withTimerPreset,
  type UserSettings,
} from '../src/shared/settings.ts';

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string): string | null => data.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      data.set(key, value);
    },
  };
}

const brokenStore: KeyValueStore = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
};

describe('parseSettings', () => {
  it('returns the defaults for missing or malformed input', () => {
    assert.deepEqual(parseSettings(null), DEFAULT_SETTINGS);
    assert.deepEqual(parseSettings('nope'), DEFAULT_SETTINGS);
    assert.deepEqual(parseSettings({ theme: 'neon', clock: 3, palette: [] }), DEFAULT_SETTINGS);
  });

  it('starts with 30, 45 and 60 minutes and no 90', () => {
    assert.deepEqual(DEFAULT_SETTINGS.timerPresets, [30, 45, 60]);
  });

  it('hides timer settings by default and reads an explicit choice', () => {
    assert.equal(DEFAULT_SETTINGS.hideTimerSettings, true);
    assert.equal(parseSettings({ hideTimerSettings: false }).hideTimerSettings, false);
    assert.equal(parseSettings({ hideTimerSettings: 'no' }).hideTimerSettings, true);
  });

  it('accepts every watch type', () => {
    for (const clock of CLOCK_STYLES) assert.equal(parseSettings({ clock }).clock, clock);
  });

  it('leaves the fill effect off by default and reads an explicit choice', () => {
    assert.equal(DEFAULT_SETTINGS.fillEffect, false);
    assert.equal(parseSettings({ fillEffect: true }).fillEffect, true);
    assert.equal(parseSettings({ fillEffect: 'yes' }).fillEffect, false);
  });

  it('turns the removed fill watch into the digital watch with the fill effect', () => {
    const parsed = parseSettings({ clock: 'fill' });
    assert.equal(parsed.clock, 'led');
    assert.equal(parsed.fillEffect, true);
    assert.equal(parseSettings({ clock: 'fill', fillEffect: false }).fillEffect, true);
  });

  it('keeps valid fields when others are broken', () => {
    const parsed = parseSettings({ palette: 'rose', clock: 'analog', sound: 'yes' });
    assert.equal(parsed.palette, 'rose');
    assert.equal(parsed.clock, 'analog');
    assert.equal(parsed.sound, true);
  });

  it('keeps an empty suggestion list instead of restoring the defaults', () => {
    assert.deepEqual(parseSettings({ timerPresets: [], pomodoroPresets: [] }).timerPresets, []);
    assert.deepEqual(parseSettings({ pomodoroPresets: [] }).pomodoroPresets, []);
  });

  it('drops invalid, duplicate and surplus suggestions', () => {
    const many = Array.from({ length: 20 }, (_, i) => i + 1);
    assert.equal(parseSettings({ timerPresets: many }).timerPresets.length, TIMER_PRESET_LIMIT);
    assert.deepEqual(
      parseSettings({ timerPresets: [5, 5, 0, -1, 2.5, 'x', 99999, 10] }).timerPresets,
      [5, 10],
    );
    assert.deepEqual(
      parseSettings({
        pomodoroPresets: [
          { focusMin: 25, breakMin: 5 },
          { focusMin: 25, breakMin: 5 },
          { focusMin: 500, breakMin: 5 },
          { focusMin: 30 },
        ],
      }).pomodoroPresets,
      [{ focusMin: 25, breakMin: 5 }],
    );
  });
});

describe('suggestion helpers', () => {
  it('adds new values at the end, ignores known ones and evicts the oldest when full', () => {
    assert.deepEqual(withTimerPreset([30, 45], 20), [30, 45, 20]);
    assert.deepEqual(withTimerPreset([30, 45], 30), [30, 45]);
    const full = Array.from({ length: TIMER_PRESET_LIMIT }, (_, i) => i + 1);
    const next = withTimerPreset(full, 99);
    assert.equal(next.length, TIMER_PRESET_LIMIT);
    assert.equal(next[0], 2);
    assert.equal(next.at(-1), 99);
  });

  it('treats a focus and break pair as one suggestion', () => {
    const base = [{ focusMin: 25, breakMin: 5 }];
    assert.deepEqual(withPomodoroPreset(base, { focusMin: 25, breakMin: 5 }), base);
    assert.equal(withPomodoroPreset(base, { focusMin: 25, breakMin: 10 }).length, 2);
  });
});

describe('Preferences', () => {
  const noSave = (): Promise<void> => Promise.resolve();

  it('stores changes locally and notifies listeners', () => {
    const store = memoryStore();
    const prefs = new Preferences(store, noSave, () => undefined);
    const seen: string[] = [];
    prefs.onChange((s) => seen.push(s.palette));
    prefs.update((s) => ({ ...s, palette: 'ice' }));
    assert.deepEqual(seen, ['ice']);
    assert.equal(readLocal(store).palette, 'ice');
    assert.equal(new Preferences(store, noSave, () => undefined).value.palette, 'ice');
  });

  it('does not save to the server while signed out', () => {
    const saved: UserSettings[] = [];
    const prefs = new Preferences(
      memoryStore(),
      (s) => {
        saved.push(s);
        return Promise.resolve();
      },
      () => undefined,
    );
    prefs.update((s) => ({ ...s, clock: 'analog' }));
    assert.deepEqual(saved, []);
  });

  it('adopts the account settings on sign-in and saves later changes to it', () => {
    const saved: UserSettings[] = [];
    const prefs = new Preferences(
      memoryStore(),
      (s) => {
        saved.push(s);
        return Promise.resolve();
      },
      () => undefined,
    );
    prefs.adopt(true, parseSettings({ palette: 'violet', timerPresets: [15] }));
    assert.equal(prefs.value.palette, 'violet');
    assert.deepEqual(prefs.value.timerPresets, [15]);
    prefs.update((s) => ({ ...s, timerPresets: [] }));
    assert.deepEqual(saved.at(-1)?.timerPresets, []);
  });

  it("uploads this device's settings when the account has none yet", () => {
    const saved: UserSettings[] = [];
    const prefs = new Preferences(
      memoryStore(),
      (s) => {
        saved.push(s);
        return Promise.resolve();
      },
      () => undefined,
    );
    prefs.update((s) => ({ ...s, palette: 'mint' }));
    prefs.adopt(true, null);
    assert.equal(saved.length, 1);
    assert.equal(saved[0]?.palette, 'mint');
  });

  it('reports a failed save without losing the change', async () => {
    const errors: string[] = [];
    const prefs = new Preferences(
      memoryStore(),
      () => Promise.reject(new Error('offline')),
      (m) => errors.push(m),
    );
    prefs.adopt(true, parseSettings(null));
    prefs.update((s) => ({ ...s, palette: 'rose' }));
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(errors, ['offline']);
    assert.equal(prefs.value.palette, 'rose');
  });

  it('survives unavailable storage', () => {
    const prefs = new Preferences(brokenStore, noSave, () => undefined);
    assert.deepEqual(prefs.value, DEFAULT_SETTINGS);
    prefs.update((s) => ({ ...s, palette: 'ice' }));
    assert.equal(prefs.value.palette, 'ice');
  });

  it('ignores a corrupt local copy', () => {
    const store = memoryStore();
    store.setItem(SETTINGS_KEY, '{broken');
    assert.deepEqual(readLocal(store), DEFAULT_SETTINGS);
  });
});

describe('notification setting', () => {
  it('is on from the start and remembers being switched off', () => {
    const store = memoryStore();
    assert.equal(isNotifyEnabled(store), true);
    setNotifyEnabled(store, false);
    assert.equal(isNotifyEnabled(store), false);
  });

  it('defaults to on when storage is unavailable', () => {
    assert.equal(isNotifyEnabled(brokenStore), true);
    setNotifyEnabled(brokenStore, false);
  });
});
