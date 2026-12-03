import fs from 'node:fs';
import path from 'node:path';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openDatabase } from './db.ts';
import { consoleMailer, createSmtpMailer, type Mailer } from './mailer.ts';
import { RoomStore } from './store.ts';
import { StudyStore } from './study-store.ts';
import { SubjectStore } from './subjects.ts';
import { UserStore } from './users.ts';

const ROOM_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PRUNE_INTERVAL_MS = 60 * 60 * 1000;
const HEARTBEAT_INTERVAL_MS = 30 * 1000;
const LOGIN_REQUEST_RETENTION_MS = 60 * 60 * 1000;

const config = loadConfig();
fs.mkdirSync(config.dataDir, { recursive: true });
const db = openDatabase(path.join(config.dataDir, 'timer.db'));
const store = new RoomStore(db);
const users = new UserStore(db);

function chooseMailer(): Mailer | null {
  if (config.smtpUrl !== null) return createSmtpMailer(config.smtpUrl, config.mailFrom);
  if (config.allowConsoleMailer) {
    console.warn('SMTP_URL is not set: login codes will be printed to this console');
    return consoleMailer;
  }
  console.warn('SMTP_URL is not set: accounts, history and leaderboards are disabled');
  return null;
}

const app = createApp({
  store,
  users,
  subjects: new SubjectStore(db),
  study: new StudyStore(db),
  mailer: chooseMailer(),
  staticDir: config.staticDir,
  roomTtlMs: ROOM_TTL_MS,
  trustProxy: config.trustProxy,
});

function prune(): void {
  const now = Date.now();
  store.pruneOlderThan(now - ROOM_TTL_MS);
  users.pruneExpired(now, LOGIN_REQUEST_RETENTION_MS);
}
prune();
const pruneTimer = setInterval(prune, PRUNE_INTERVAL_MS);
const heartbeatTimer = setInterval(() => {
  app.heartbeat();
}, HEARTBEAT_INTERVAL_MS);
pruneTimer.unref();
heartbeatTimer.unref();

app.server.listen(config.port, config.host, () => {
  console.log(`Study timer listening on http://${config.host}:${String(config.port)}`);
});

// Node as PID 1 in a container ignores SIGTERM unless handled, which stalls `docker stop` for 10s.
function shutdown(signal: string): void {
  console.log(`${signal} received, shutting down`);
  clearInterval(pruneTimer);
  clearInterval(heartbeatTimer);
  app
    .close()
    .then(() => {
      db.close();
      process.exit(0);
    })
    .catch((err: unknown) => {
      console.error(err);
      process.exit(1);
    });
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
