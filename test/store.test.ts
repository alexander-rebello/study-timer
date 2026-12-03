import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/server/db.ts';
import { RoomStore } from '../src/server/store.ts';

describe('RoomStore', () => {
  it('prunes rooms not updated within the TTL', () => {
    const s = new RoomStore(openDatabase(':memory:'));
    s.save({
      slug: 'old',
      status: 'idle',
      durationMs: 1,
      endTimestamp: null,
      remainingMs: 1,
      updatedAt: 100,
    });
    s.save({
      slug: 'new',
      status: 'idle',
      durationMs: 1,
      endTimestamp: null,
      remainingMs: 1,
      updatedAt: 200,
    });
    s.pruneOlderThan(150);
    assert.equal(s.load('old'), undefined);
    assert.equal(s.load('new')?.slug, 'new');
  });
});

describe('openDatabase', () => {
  it('adopts a pre-migration database without losing rooms', () => {
    const file = `${process.env.TMPDIR ?? '/tmp'}/legacy-${String(Date.now())}.db`;
    const legacy = openDatabase(file);
    legacy.exec('PRAGMA user_version = 0; DROP TABLE study_segments; DROP TABLE sessions;');
    legacy.exec('DROP TABLE login_requests; DROP TABLE login_codes; DROP TABLE users;');
    legacy
      .prepare('INSERT INTO rooms VALUES (?, ?, ?, ?, ?, ?)')
      .run('keep', 'idle', 1, null, 1, 5);
    legacy.close();

    const upgraded = openDatabase(file);
    assert.equal(new RoomStore(upgraded).load('keep')?.slug, 'keep');
    assert.ok(upgraded.prepare('SELECT COUNT(*) AS n FROM users').get());
    upgraded.close();
  });
});
