# Study Timer

Shareable countdown timer rooms that stay in sync across every open tab and device.

Open the site and you land in a fresh room with a short random URL (for example `/k7m2q`). Share that link and everyone in the room sees, and controls, the same timer in real time. When the countdown reaches zero, every participant hears a chime and gets a desktop notification.

## Features

- **Rooms by URL**: any path matching `[a-zA-Z0-9_-]{1,32}` is a room, so `/team-standup` works as well as a random slug.
- **Real-time sync** over Server-Sent Events, with server clock-offset correction so all clients show the same time.
- **Start, pause, resume, reset**, presets (30/45/60/90 min) and custom durations (1 min to 24 h).
- **Recent custom durations** remembered per browser.
- **Alarm**: Web Audio chime plus a browser notification when the tab is in the background.
- **Persistence** in SQLite; rooms expire after 7 days without changes.
- **No runtime dependencies**: Node's built-in `http` and `node:sqlite`.

## Quick start

Requires Node.js 24+.

```sh
npm install
npm run build   # compiles the browser client into dist/public
npm start       # http://localhost:3000
```

For development, `npm run dev` builds the client and restarts the server on changes to server code.

## Scripts

| Script              | Purpose                                         |
| ------------------- | ----------------------------------------------- |
| `npm run build`     | Compile the client and copy static files        |
| `npm start`         | Run the server                                  |
| `npm run dev`       | Build, then run the server in watch mode        |
| `npm test`          | Unit and HTTP integration tests (`node --test`) |
| `npm run typecheck` | Type-check server and client                    |
| `npm run lint`      | ESLint and Prettier check                       |
| `npm run format`    | Format all files with Prettier                  |
| `npm run check`     | Typecheck, lint and test                        |

## Configuration

| Variable     | Default       | Description                              |
| ------------ | ------------- | ---------------------------------------- |
| `PORT`       | `3000`        | HTTP port                                |
| `HOST`       | `0.0.0.0`     | Bind address                             |
| `DATA_DIR`   | `./data`      | Directory for the SQLite database        |
| `STATIC_DIR` | `dist/public` | Built client (output of `npm run build`) |

## Deployment

### Docker

```sh
mkdir -p data && sudo chown -R 1000:1000 data
docker compose up -d --build
```

The container listens on `127.0.0.1:3000`, stores its database in `./data`, exposes a health check at `/healthz` and shuts down cleanly on `SIGTERM`.

### Reverse proxy

SSE needs response buffering disabled and a long read timeout. See [`nginx.conf.example`](nginx.conf.example).

## HTTP API

| Method | Path                | Description                                               |
| ------ | ------------------- | --------------------------------------------------------- |
| `GET`  | `/`                 | Redirects to a new random room                            |
| `GET`  | `/:slug`            | Room page                                                 |
| `GET`  | `/api/events/:slug` | SSE stream of room snapshots (sent on connect and change) |
| `POST` | `/api/room/:slug`   | Apply an action (JSON body, see below)                    |
| `GET`  | `/healthz`          | Health check                                              |

Action bodies:

```json
{ "action": "start" }
{ "action": "pause" }
{ "action": "reset" }
{ "action": "set", "durationMs": 1500000 }
```

## Project layout

```
src/
  shared/room.ts      Types and limits shared by server and client
  server/
    main.ts           Entry point: config, database, signals
    app.ts            HTTP routing and handlers
    room.ts           Pure timer state machine
    store.ts          SQLite persistence
    hub.ts            SSE subscriber registry
    static.ts         In-memory static file map
    slug.ts           Room slug generation and validation
    config.ts         Environment parsing
  client/             Browser code, compiled to dist/public/assets/js
public/               HTML and CSS, copied into dist/public
test/                 node:test suites
```
