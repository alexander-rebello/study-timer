import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../src/server/db.ts';
import { createRoom } from '../src/server/room.ts';
import { RoomStore } from '../src/server/store.ts';

describe('RoomStore', () => {
  it('prunes rooms not updated within the TTL', () => {
    const s = new RoomStore(openDatabase(':memory:'));
    s.save(createRoom('old', 100));
    s.save(createRoom('new', 200));
    s.pruneOlderThan(150);
    assert.equal(s.load('old'), undefined);
    assert.equal(s.load('new')?.slug, 'new');
  });
});

describe('openDatabase', () => {
  it('adopts a database from before migrations existed without losing rooms', () => {
    const file = path.join(os.tmpdir(), `legacy-${String(Date.now())}.db`);
    const legacy = new DatabaseSync(file);
    legacy.exec(`CREATE TABLE rooms (
      slug TEXT PRIMARY KEY, status TEXT NOT NULL, duration_ms INTEGER NOT NULL,
      end_timestamp INTEGER, remaining_ms INTEGER NOT NULL, updated_at INTEGER NOT NULL)`);
    legacy
      .prepare('INSERT INTO rooms VALUES (?, ?, ?, ?, ?, ?)')
      .run('keep', 'idle', 1, null, 1, 5);
    legacy.close();

    const upgraded = openDatabase(file);
    const room = new RoomStore(upgraded).load('keep');
    assert.equal(room?.slug, 'keep');
    assert.equal(room.mode, 'timer');
    assert.equal(room.focusMs, 25 * 60_000);
    assert.ok(upgraded.prepare('SELECT COUNT(*) AS n FROM users').get());
    upgraded.close();
    fs.rmSync(file, { force: true });
  });
});

describe('RoomStore pomodoro state', () => {
  it('round-trips pomodoro fields and deletes rooms', () => {
    const s = new RoomStore(openDatabase(':memory:'));
    const room = {
      ...createRoom('p', 10),
      mode: 'pomodoro' as const,
      phase: 'break' as const,
      focusMs: 50 * 60_000,
      breakMs: 10 * 60_000,
      cycle: 3,
    };
    s.save(room);
    assert.deepEqual(s.load('p'), room);
    s.delete('p');
    assert.equal(s.load('p'), undefined);
  });
});
