# Study Timer

Shareable countdown timer rooms that stay in sync across every open tab and device.

The root URL (`/`) is your **personal timer**: private to you, and shared across your devices once you sign in. Any other URL is a **group room**: `/exam-prep` or a random `/k7m2q`. Everyone who opens the same group link sees, and controls, the same timer in real time. When the countdown reaches zero, every participant hears a chime and gets a desktop notification.

## Features

- **Personal and group timers**: `/` is private, any other path is a shared room (`[a-zA-Z0-9_-]{1,32}`). Words the app uses itself (`profile`, `settings`, `api`, `admin` and others) cannot be room names.
- **Real-time sync** over Server-Sent Events, with server clock-offset correction so all clients show the same time.
- **Start, pause, resume, reset**, suggestion pills (30/45/60 min to begin with) and custom durations (1 min to 24 h). Custom values join the pills; every pill, including the starting ones, can be removed with the small x on hover. Pomodoro has its own pills. They are saved to your account when signed in, otherwise in the browser.
- **Pomodoro mode**: a switch next to the timer settings; automatic focus and break cycles (25/5, 50/10 or custom), driven by the server so everyone in a room moves through the phases together. Break time is never counted as studying.
- **Who is here**: shared rooms show who is connected and who is studying right now.
- **Alarm**: Web Audio chime that plays for at most 15 seconds, plus a browser notification when the tab is in the background. The browser asks for notification permission on your first interaction; both are switches on the profile page.
- **One screen, no scrolling or popups**: the timer and its settings share one page. On wide screens your stats sit on the left and the room on the right (both hideable) with the timer exactly centred; on phones they open as full-page panels. A phone held sideways shows only a large LED clock.
- **Look**: light and dark themes (following the system or chosen), five colour palettes that each have a dark and a light variant, and two watch types (digital and analog). Chosen on the profile page. Settings sync to your account when signed in and live in the browser otherwise.
- **Passwordless accounts**: enter an email, receive a 6-digit code, done. No password. Choose and change a nickname, or delete your account and all its data.
- **Study history**: time studied while signed in, shown as daily, weekly, monthly and yearly bar charts in the left panel (a small selector in its corner picks the span). The panel starts hidden on the personal timer and open in a shared room.
- **Daily goal and streaks**: set a goal in minutes, see today's progress and your current streak.
- **Per-room leaderboard** (today, week, all time) for group rooms. Only nicknames are shown, never emails.
- **Friends**: the word "Add" appears on hover next to a name in a room (leaderboard or the "here now" strip) and sends a request; it then reads "Withdraw". You can only ask people you have shared a shared room with, either connected together right now or both having studied there. Requests and friends live in one table on the profile page, where you accept, decline or remove. The leaderboard has a small Room / Friends switch, also on the personal timer (where Room shows the form for joining a room); the friends view ranks you and your friends by total study time in any room. Friends see each other's totals, so nothing is shared until a request is accepted.
- **Installable app**: a web app manifest, icons and a small service worker let browsers install it like an app.
- **Leaving a room**: a door icon next to the stats button takes you back to your personal timer.
- **Persistence** in SQLite. Timer rooms expire after 7 days without changes; study history is kept until you delete your account.

### How study time is counted

Time counts while you are **signed in**, **connected to the room** and its **timer is running** (in Pomodoro mode, only during focus phases), from the moment you joined. Someone who joins 10 minutes into a session is credited for what remains. Pausing, resetting or leaving stops the clock.

**Leaderboards** list everyone who has studied in that room at least once, ranked by their _total_ study time in the chosen period across all rooms, personal timer included. Joining a room therefore shows your overall total, under your nickname, to anyone who opens that room's leaderboard.

**Streaks**: a day counts when you reach your daily goal (any studied minute counts if you have no goal). A streak stays alive through today if yesterday counted.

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

Security: a strict Content-Security-Policy (scripts and styles only from the app itself), `nosniff`, no framing, JSON-only writes, per-IP limits on login, on all other writes (300 per minute) and on open event streams (100 per address). Behind a proxy set `TRUST_PROXY=1` or every client shares the proxy's limit.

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

| Method   | Path                     | Description                                          |
| -------- | ------------------------ | ---------------------------------------------------- |
| `GET`    | `/`, `/:slug`            | App shell (personal timer, group room)               |
| `GET`    | `/api/events/:slug`      | SSE stream of group room snapshots                   |
| `POST`   | `/api/room/:slug`        | Apply an action to a group room                      |
| `GET`    | `/api/private/events`    | SSE stream of your personal room                     |
| `POST`   | `/api/private/room`      | Apply an action to your personal room                |
| `GET`    | `/api/new-room`          | A random free-form room name                         |
| `GET`    | `/api/me`                | Current user and whether accounts are enabled        |
| `PATCH`  | `/api/me`                | Change nickname or daily goal                        |
| `PUT`    | `/api/settings`          | Save appearance, alarm and suggestion settings       |
| `POST`   | `/api/auth/request`      | Email a login code                                   |
| `POST`   | `/api/auth/verify`       | Exchange email and code for a session cookie         |
| `POST`   | `/api/auth/logout`       | End the session                                      |
| `GET`    | `/api/history`           | Your studied time (`granularity`, `tz` query params) |
| `GET`    | `/api/leaderboard/:slug` | Ranking (`period`, `tz`, `scope=room\|friends`)      |
| `GET`    | `/api/friends`           | Friends and open requests                            |
| `POST`   | `/api/friends/request`   | Ask someone (`{nickname}`); asking back accepts      |
| `POST`   | `/api/friends/accept`    | Accept a request                                     |
| `DELETE` | `/api/friends`           | Withdraw, decline or remove                          |
| `GET`    | `/healthz`               | Health check                                         |

Shared room streams also send an `event: presence` message listing who is in the room. Writes require `Content-Type: application/json`. Room actions:

```json
{ "action": "start" }
{ "action": "pause" }
{ "action": "reset" }
{ "action": "set", "durationMs": 1500000 }
{ "action": "pomodoro", "focusMs": 1500000, "breakMs": 300000 }
```

## Project layout

```
src/
  shared/             Types and limits shared by server and client
  server/
    main.ts           Entry point: config, database, mail, signals
    app.ts            Composition root: wiring, static files, dispatch, errors
    router.ts         Route table types and matching
    routes/           HTTP handlers: rooms, accounts and settings, stats
    rooms.ts          Live room runtime: SSE, actions, Pomodoro phase timers, presence
    room.ts           Pure timer and Pomodoro state machine
    study.ts          Credits study time to connected, signed-in users
    stats.ts          Time-zone aware bucketing, daily totals, streaks
    auth.ts, sessions.ts   Passwordless login, sessions, profile, account deletion
    db.ts             SQLite connection and migrations
    store.ts, users.ts, friends.ts, study-store.ts   Persistence
    hub.ts, scheduler.ts, mailer.ts, ratelimit.ts, http.ts, static.ts, slug.ts, config.ts
  client/             Browser code, compiled to dist/public/assets/js
public/               HTML, CSS, manifest, service worker, icons (copied into dist/public)
scripts/              make-icons.py regenerates the PNG app icons
test/                 node:test suites
```
