import fs from 'node:fs';
import path from 'node:path';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { RoomStore } from './store.ts';

const ROOM_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PRUNE_INTERVAL_MS = 60 * 60 * 1000;

const config = loadConfig();
fs.mkdirSync(config.dataDir, { recursive: true });
const store = new RoomStore(path.join(config.dataDir, 'timer.db'));
const app = createApp({ store, staticDir: config.staticDir, roomTtlMs: ROOM_TTL_MS });

store.pruneOlderThan(Date.now() - ROOM_TTL_MS);
const pruneTimer = setInterval(() => {
  store.pruneOlderThan(Date.now() - ROOM_TTL_MS);
}, PRUNE_INTERVAL_MS);
pruneTimer.unref();

app.server.listen(config.port, config.host, () => {
  console.log(`Study timer listening on http://${config.host}:${config.port}`);
});

// Node as PID 1 in a container ignores SIGTERM unless handled, which stalls `docker stop` for 10s.
function shutdown(signal: string): void {
  console.log(`${signal} received, shutting down`);
  clearInterval(pruneTimer);
  app
    .close()
    .then(() => {
      store.close();
      process.exit(0);
    })
    .catch((err: unknown) => {
      console.error(err);
      process.exit(1);
    });
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
