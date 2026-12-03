import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CustomHistory } from '../src/client/history.ts';
import { isSoundEnabled, setSoundEnabled } from '../src/client/settings.ts';
import type { KeyValueStore } from '../src/client/storage.ts';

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

describe('CustomHistory', () => {
  it('keeps the five most recent distinct durations, newest first', () => {
    const history = new CustomHistory(memoryStore());
    [10, 20, 30, 40, 50, 60, 20].forEach((m) => {
      history.add(m);
    });
    assert.deepEqual(history.list(), [20, 60, 50, 40, 30]);
  });

  it('removes a remembered duration from storage', () => {
    const store = memoryStore();
    const history = new CustomHistory(store);
    history.add(25);
    history.add(35);
    history.remove(25);
    assert.deepEqual(history.list(), [35]);
    assert.deepEqual(JSON.parse(store.data.get('study_timer_custom_history') ?? 'null'), [35]);
  });

  it('removing an unknown duration is harmless', () => {
    const history = new CustomHistory(memoryStore());
    history.add(25);
    history.remove(99);
    assert.deepEqual(history.list(), [25]);
  });

  it('ignores corrupt stored data', () => {
    for (const raw of ['not json', '{"a":1}', '[1,"x",-3,2.5,7]']) {
      const store = memoryStore();
      store.data.set('study_timer_custom_history', raw);
      const list = new CustomHistory(store).list();
      assert.ok(
        list.every((m) => Number.isInteger(m) && m > 0),
        raw,
      );
    }
  });

  it('works without storage access', () => {
    const history = new CustomHistory(brokenStore);
    history.add(25);
    history.remove(25);
    assert.deepEqual(history.list(), []);
  });
});

describe('sound setting', () => {
  it('defaults to on and remembers the choice', () => {
    const store = memoryStore();
    assert.equal(isSoundEnabled(store), true);
    setSoundEnabled(store, false);
    assert.equal(isSoundEnabled(store), false);
    setSoundEnabled(store, true);
    assert.equal(isSoundEnabled(store), true);
  });

  it('defaults to on when storage is unavailable', () => {
    assert.equal(isSoundEnabled(brokenStore), true);
    setSoundEnabled(brokenStore, false);
  });
});
