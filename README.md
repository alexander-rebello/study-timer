# Study Timer

Shareable countdown timer rooms that stay in sync across every open tab and device.

The root URL (`/`) is your **personal timer**: private to you, and shared across your devices once you sign in. Any other URL is a **group room**: `/exam-prep` or a random `/k7m2q`. Everyone who opens the same group link sees, and controls, the same timer in real time. When the countdown reaches zero, every participant hears a chime and gets a desktop notification.

## Features

- **Personal and group timers**: `/` is private, any other path is a shared room (`[a-zA-Z0-9_-]{1,32}`).
- **Real-time sync** over Server-Sent Events, with server clock-offset correction so all clients show the same time.
- **Start, pause, resume, reset**, presets (30/45/60/90 min) and custom durations (1 min to 24 h). Recent custom durations are remembered per browser and can be removed individually.
- **Alarm**: Web Audio chime that plays for at most 15 seconds, with an on/off toggle, plus a browser notification when the tab is in the background.
- **Passwordless accounts**: enter an email, receive a 6-digit code, done. No password. Choose and change a nickname.
- **Study history**: time studied while signed in, shown as daily, weekly, monthly and yearly charts (with a table view).
- **Per-room leaderboard** for group rooms (today, week, month, all time). Only nicknames are shown, never emails.
- **Persistence** in SQLite. Timer rooms expire after 7 days without changes; study history is kept.

### How study time is counted

Time counts while you are **signed in**, **connected to the room** and its **timer is running**, from the moment you joined. Someone who joins 10 minutes into a session is credited for what remains. Pausing, resetting or leaving stops the clock. Time in your personal timer counts toward your history but never appears on a leaderboard.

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

| Variable      | Default                            | Description                                                             |
| ------------- | ---------------------------------- | ----------------------------------------------------------------------- |
| `PORT`        | `3000`                             | HTTP port                                                               |
| `HOST`        | `0.0.0.0`                          | Bind address                                                            |
| `DATA_DIR`    | `./data`                           | Directory for the SQLite database                                       |
| `STATIC_DIR`  | `dist/public`                      | Built client (output of `npm run build`)                                |
| `SMTP_URL`    | unset                              | SMTP server for login emails, e.g. `smtps://user:pass@smtp.example.com` |
| `MAIL_FROM`   | `Study Timer <no-reply@localhost>` | Sender of login emails                                                  |
| `TRUST_PROXY` | unset                              | Set to `1` behind a reverse proxy so rate limits use `X-Real-IP`        |

Without `SMTP_URL`, development (`NODE_ENV` not `production`) prints login codes to the console. In production, accounts, history and leaderboards are disabled and the timers keep working.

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

| Method  | Path                     | Description                                          |
| ------- | ------------------------ | ---------------------------------------------------- |
| `GET`   | `/`, `/:slug`            | App shell (personal timer, group room)               |
| `GET`   | `/api/events/:slug`      | SSE stream of group room snapshots                   |
| `POST`  | `/api/room/:slug`        | Apply an action to a group room                      |
| `GET`   | `/api/private/events`    | SSE stream of your personal room                     |
| `POST`  | `/api/private/room`      | Apply an action to your personal room                |
| `GET`   | `/api/new-room`          | A random free-form room name                         |
| `GET`   | `/api/me`                | Current user and whether accounts are enabled        |
| `PATCH` | `/api/me`                | Change nickname                                      |
| `POST`  | `/api/auth/request`      | Email a login code                                   |
| `POST`  | `/api/auth/verify`       | Exchange email and code for a session cookie         |
| `POST`  | `/api/auth/logout`       | End the session                                      |
| `GET`   | `/api/history`           | Your studied time (`granularity`, `tz` query params) |
| `GET`   | `/api/leaderboard/:slug` | Room ranking (`period`, `tz` query params)           |
| `GET`   | `/healthz`               | Health check                                         |

Writes require `Content-Type: application/json`. Room actions:

```json
{ "action": "start" }
{ "action": "pause" }
{ "action": "reset" }
{ "action": "set", "durationMs": 1500000 }
```

## Project layout

```
src/
  shared/             Types and limits shared by server and client
  server/
    main.ts           Entry point: config, database, mail, signals
    app.ts            HTTP router and handlers
    room.ts           Pure timer state machine
    study.ts          Credits study time to connected, signed-in users
    stats.ts          Time-zone aware bucketing for history and leaderboards
    auth.ts           Passwordless login, sessions, nicknames
    db.ts             SQLite connection and migrations
    store.ts, users.ts, study-store.ts   Persistence
    hub.ts            SSE subscriber registry
    mailer.ts         SMTP and console mailers
    ratelimit.ts, http.ts, static.ts, slug.ts, config.ts
  client/             Browser code, compiled to dist/public/assets/js
public/               HTML and CSS, copied into dist/public
test/                 node:test suites
```
