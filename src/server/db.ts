import { DatabaseSync } from 'node:sqlite';

const MIGRATIONS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS rooms (
    slug TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    duration_ms INTEGER NOT NULL,
    end_timestamp INTEGER,
    remaining_ms INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    nickname TEXT NOT NULL,
    nickname_key TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE login_codes (
    email TEXT PRIMARY KEY,
    code_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE login_requests (
    email TEXT NOT NULL,
    requested_at INTEGER NOT NULL
  );
  CREATE INDEX login_requests_email ON login_requests (email, requested_at);
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE study_segments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    room_key TEXT NOT NULL,
    start_ms INTEGER NOT NULL,
    end_ms INTEGER NOT NULL
  );
  CREATE INDEX study_segments_user ON study_segments (user_id, end_ms);
  CREATE INDEX study_segments_room ON study_segments (room_key, end_ms);`,
  `ALTER TABLE rooms ADD COLUMN mode TEXT NOT NULL DEFAULT 'timer';
  ALTER TABLE rooms ADD COLUMN phase TEXT NOT NULL DEFAULT 'focus';
  ALTER TABLE rooms ADD COLUMN focus_ms INTEGER NOT NULL DEFAULT 1500000;
  ALTER TABLE rooms ADD COLUMN break_ms INTEGER NOT NULL DEFAULT 300000;
  ALTER TABLE rooms ADD COLUMN cycle INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE subjects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    name_key TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE (user_id, name_key)
  );
  ALTER TABLE users ADD COLUMN daily_goal_min INTEGER;
  ALTER TABLE users ADD COLUMN active_subject_id INTEGER REFERENCES subjects (id) ON DELETE SET NULL;
  ALTER TABLE study_segments ADD COLUMN subject_id INTEGER REFERENCES subjects (id) ON DELETE SET NULL;`,
  // Subjects were removed. SQLite cannot drop columns that carry foreign keys, so the schema stays
  // and the data is cleared; nothing reads or writes these columns any more.
  `UPDATE study_segments SET subject_id = NULL;
  UPDATE users SET active_subject_id = NULL;
  DELETE FROM subjects;
  ALTER TABLE users ADD COLUMN settings TEXT;`,
  `CREATE TABLE friendships (
    requester_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    addressee_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('pending', 'accepted')),
    created_at INTEGER NOT NULL,
    PRIMARY KEY (requester_id, addressee_id)
  );
  CREATE INDEX friendships_addressee ON friendships (addressee_id);`,
];

/**
 * Opens the database and applies pending migrations, tracked via `PRAGMA user_version`.
 * Databases created before migrations existed have version 0 and an identical `rooms` table,
 * so migration 1 is idempotent and adopts them as-is.
 */
export function openDatabase(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = db.prepare('PRAGMA user_version').get();
  const current = typeof row?.user_version === 'number' ? row.user_version : 0;
  MIGRATIONS.slice(current).forEach((sql, offset) => {
    db.exec('BEGIN');
    try {
      db.exec(sql);
      db.exec(`PRAGMA user_version = ${String(current + offset + 1)}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  });
  return db;
}
