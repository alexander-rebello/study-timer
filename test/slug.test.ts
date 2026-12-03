import { it } from 'node:test';
import assert from 'node:assert/strict';
import { isValidSlug, randomSlug } from '../src/server/slug.ts';

it('generates valid slugs from the unambiguous alphabet', () => {
  for (let i = 0; i < 200; i++) {
    const slug = randomSlug();
    assert.equal(slug.length, 5);
    assert.match(slug, /^[2-9a-hjkmnp-z]+$/);
    assert.ok(isValidSlug(slug));
  }
});

it('rejects reserved words in any casing', () => {
  for (const name of ['profile', 'Settings', 'API', 'admin']) {
    assert.equal(isValidSlug(name), false, name);
  }
  assert.ok(isValidSlug('profile-room'));
});

it('validates slugs', () => {
  assert.ok(isValidSlug('my-room_1'));
  for (const bad of ['', 'a'.repeat(33), 'a/b', 'a.b', '..', 'room?x']) {
    assert.equal(isValidSlug(bad), false, bad);
  }
});
