import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { shouldReload, RELOAD_COOLDOWN_MS } from '../src/client/build.ts';

describe('shouldReload', () => {
  it('reloads when the server runs a different build', () => {
    assert.equal(shouldReload('old', 'new', null, 1_000), true);
  });

  it('does nothing when the builds match', () => {
    assert.equal(shouldReload('same', 'same', null, 1_000), false);
  });

  it('never reloads an unstamped page, such as raw source files in development', () => {
    assert.equal(shouldReload('', 'new', null, 1_000), false);
    assert.equal(shouldReload('__BUILD_VERSION__', 'new', null, 1_000), false);
  });

  it('ignores an empty served version, which means the lookup failed', () => {
    assert.equal(shouldReload('old', '', null, 1_000), false);
  });

  it('does not reload in a loop when the mismatch survives a reload', () => {
    assert.equal(shouldReload('old', 'new', 1_000, 1_000 + RELOAD_COOLDOWN_MS - 1), false);
    assert.equal(shouldReload('old', 'new', 1_000, 1_000 + RELOAD_COOLDOWN_MS), true);
  });
});
