import {
  DEFAULT_BREAK_MS,
  DEFAULT_DURATION_MS,
  DEFAULT_FOCUS_MS,
  type RoomAction,
  type RoomSnapshot,
} from '../shared/room.ts';
import type { UserSettings } from '../shared/settings.ts';
import {
  withPomodoroPreset,
  withTimerPreset,
  MAX_TIMER_PRESET_MIN,
  type PomodoroPreset,
} from '../shared/settings.ts';
import { newRoomSlug, RoomStream, saveSettings, sendAction, type RoomTarget } from './api.ts';
import { Alarm } from './audio.ts';
import { FillBackdrop } from './fill-backdrop.ts';
import { shouldReload } from './build.ts';
import { byId, initSegmented, show } from './dom.ts';
import { Notice } from './notice.ts';
import { createClock, type Readout } from './clock.ts';
import { Panels } from './panels.ts';
import { SettingsPane } from './settings-pane-ui.ts';
import { LAST_PATH_KEY } from './last-path.ts';
import { formatTime } from './format.ts';
import { createFriendButtons } from './friend-ui.ts';
import { FriendsModel } from './friends.ts';
import { initGoal } from './goal-ui.ts';
import { Preferences } from './preferences.ts';
import { suggestionChip } from './suggestions.ts';
import { applyAppearance } from './theme.ts';
import { initHistory } from './history-ui.ts';
import { initLeaderboard } from './leaderboard-ui.ts';
import { phaseChanged, phaseLabel } from './pomodoro.ts';
import { initPomodoro } from './pomodoro-ui.ts';
import { initPresence } from './presence-ui.ts';
import { Session } from './session.ts';
import { isNotifyEnabled } from './settings.ts';
import { safeGet, safeSet } from './storage.ts';

const TICK_MS = 200;
const MS_PER_MIN = 60_000;
const GOAL_REFRESH_MS = 60_000;
const RELOAD_KEY = 'study_timer_reloaded_at';

/** The build the server stamped into this page shell. */
const loadedBuild = (): string =>
  document.querySelector<HTMLMetaElement>('meta[name="build"]')?.content ?? '';

const els = {
  connDot: byId('connDot', HTMLSpanElement),
  copyBtn: byId('copyBtn', HTMLButtonElement),
  leaveBtn: byId('leaveBtn', HTMLAnchorElement),
  slugLabel: byId('slugLabel', HTMLSpanElement),
  wallClock: byId('wallClock', HTMLSpanElement),
  personalToggle: byId('personalToggle', HTMLButtonElement),
  roomToggle: byId('roomToggle', HTMLButtonElement),
  personalPanel: byId('personalPanel', HTMLElement),
  roomPanel: byId('roomPanel', HTMLElement),
  personalSignedOut: byId('personalSignedOut', HTMLDivElement),
  personalContent: byId('personalContent', HTMLDivElement),
  phaseLabel: byId('phaseLabel', HTMLDivElement),
  display: byId('display', HTMLDivElement),
  primaryBtn: byId('primaryBtn', HTMLButtonElement),
  resetBtn: byId('resetBtn', HTMLButtonElement),
  modeTabs: byId('modeTabs', HTMLDivElement),
  settingsPane: byId('settingsPane', HTMLDivElement),
  settingsContent: byId('settingsContent', HTMLElement),
  settingsReveal: byId('settingsReveal', HTMLButtonElement),
  settingsHide: byId('settingsHide', HTMLButtonElement),
  timerSettings: byId('timerSettings', HTMLDivElement),
  pomodoroSettings: byId('pomodoroSettings', HTMLDivElement),
  presetPills: byId('presetPills', HTMLDivElement),
  customForm: byId('customForm', HTMLFormElement),
  customInput: byId('customInput', HTMLInputElement),
  joinForm: byId('joinForm', HTMLFormElement),
  joinInput: byId('joinInput', HTMLInputElement),
  randomRoomBtn: byId('randomRoomBtn', HTMLButtonElement),
  notice: byId('notice', HTMLParagraphElement),
};

// "/" is the visitor's personal timer; any other path is a shared room.
const slug = decodeURIComponent(location.pathname.slice(1));
const target: RoomTarget = slug === '' ? null : slug;
const roomName = target === null ? 'Personal' : `/${target}`;

safeSet(sessionStorage, LAST_PATH_KEY, location.pathname);

const alarm = new Alarm();
const settingsPane = new SettingsPane(
  els.settingsPane,
  els.settingsContent,
  els.settingsReveal,
  els.settingsHide,
);
const notice = new Notice(els.notice);
const session = new Session();
const friends = new FriendsModel();
const prefs = new Preferences(localStorage, saveSettings, (message) => {
  notice.error(message);
});

let clock: Readout = createClock('led', els.display);
let clockStyle: string | null = null;
/** Redraws the display with the chosen watch type; the next tick fills in the time. */
function setClockStyle(style: UserSettings['clock']): void {
  if (style === clockStyle) return;
  clockStyle = style;
  els.display.dataset.style = style;
  clock = createClock(style, els.display);
}

let backdrop: FillBackdrop | null = null;
function setFillEffect(on: boolean): void {
  if (on === (backdrop !== null)) return;
  backdrop?.destroy();
  backdrop = on ? new FillBackdrop() : null;
}

let room: RoomSnapshot = {
  slug,
  status: 'idle',
  durationMs: DEFAULT_DURATION_MS,
  endTimestamp: null,
  remainingMs: DEFAULT_DURATION_MS,
  serverNow: Date.now(),
  mode: 'timer',
  phase: 'focus',
  focusMs: DEFAULT_FOCUS_MS,
  breakMs: DEFAULT_BREAK_MS,
  cycle: 0,
  version: loadedBuild(),
};
/** Server clock minus local clock, so every client counts down against the same reference. */
let clockOffset = 0;
let finished = false;
/** Remembered so switching back from Pomodoro restores the countdown that was set before. */
let lastTimerMs = DEFAULT_DURATION_MS;
/** Only alarm for countdowns this tab actually watched reach zero, not ones that ended while it was closed. */
let sawRunning = false;

function remainingMs(): number {
  if (room.status !== 'running' || room.endTimestamp === null) return room.remainingMs;
  return Math.max(0, room.endTimestamp - (Date.now() + clockOffset));
}

function notify(title: string, body: string): void {
  if (
    isNotifyEnabled(localStorage) &&
    'Notification' in window &&
    Notification.permission === 'granted' &&
    document.hidden
  ) {
    new Notification(title, { body });
  }
}

let wallText = '';
function tickWallClock(): void {
  const text = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (text === wallText) return;
  wallText = text;
  els.wallClock.textContent = text;
}

function tick(): void {
  tickWallClock();
  const rem = remainingMs();
  // A Pomodoro never "finishes": the server rolls it into the next phase and pushes a new snapshot.
  if (room.status === 'running' && room.mode === 'timer') {
    if (rem > 0) sawRunning = true;
    else if (!finished) {
      finished = true;
      settingsPane.dispatch({ type: 'stopped' });
      if (sawRunning) {
        alarm.start();
        notify('Study Timer Done', `${roomName} timer finished.`);
      }
    }
  }
  render(rem);
}

function render(rem: number): void {
  const label = phaseLabel(room);
  els.display.classList.toggle('finished', finished);
  const onBreak = room.mode === 'pomodoro' && room.phase === 'break';
  els.display.classList.toggle('break', onBreak);
  els.display.classList.toggle('running', room.status === 'running' && !finished);
  els.phaseLabel.textContent = finished ? 'Session complete' : (label ?? '');

  if (finished) {
    clock.set('00:00', 0);
    backdrop?.set(0, onBreak);
    els.primaryBtn.textContent = `Again · ${String(Math.round(room.durationMs / MS_PER_MIN))}m`;
    document.title = `Done! · ${roomName}`;
    return;
  }

  const formatted = formatTime(rem);
  const share = room.durationMs > 0 ? rem / room.durationMs : 0;
  clock.set(formatted, share);
  backdrop?.set(share, onBreak);
  document.title = `${formatted} · ${label === null ? '' : `${label} · `}${roomName}`;
  els.primaryBtn.textContent =
    room.status === 'running' ? 'Pause' : room.status === 'paused' ? 'Resume' : 'Start';
}

function renderPills(): void {
  const activeMins = room.mode === 'timer' ? Math.round(room.durationMs / MS_PER_MIN) : null;
  els.presetPills.replaceChildren(
    ...prefs.value.timerPresets
      .toSorted((x, y) => x - y)
      .map((mins) => {
        const chip = suggestionChip(`${String(mins)}m`, mins === activeMins, {
          forgetLabel: `Remove ${String(mins)} minutes`,
        });
        chip.dataset.mins = String(mins);
        return chip;
      }),
  );
}

function setConnected(connected: boolean): void {
  const text = connected ? 'Synced' : 'Reconnecting…';
  els.connDot.classList.toggle('offline', !connected);
  els.connDot.setAttribute('aria-label', text);
  els.connDot.title = text;
}

function renderMode(): void {
  const pomodoroMode = room.mode === 'pomodoro';
  show(els.timerSettings, !pomodoroMode);
  show(els.pomodoroSettings, pomodoroMode);
  els.modeTabs.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.mode === room.mode));
  });
}

function showError(message: string | null): void {
  notice.error(message);
}

function act(action: RoomAction): void {
  alarm.unlock();
  sendAction(target, action).then(
    () => {
      showError(null);
    },
    (err: unknown) => {
      showError(err instanceof Error ? err.message : String(err));
    },
  );
}

const pomodoro = initPomodoro({
  start: (focusMin, breakMin) => {
    act({ action: 'pomodoro', focusMs: focusMin * MS_PER_MIN, breakMs: breakMin * MS_PER_MIN });
  },
  remember: (preset) => {
    prefs.update((s) => ({ ...s, pomodoroPresets: withPomodoroPreset(s.pomodoroPresets, preset) }));
  },
  forget: (preset: PomodoroPreset) => {
    prefs.update((s) => ({
      ...s,
      pomodoroPresets: s.pomodoroPresets.filter(
        (p) => p.focusMin !== preset.focusMin || p.breakMin !== preset.breakMin,
      ),
    }));
  },
});
const friendButton = createFriendButtons(session, friends, showError);
const presence = initPresence(target !== null, friendButton, () => session.user?.nickname ?? null);
friends.onChange(presence.refresh);
session.onChange(presence.refresh);

/** A deploy replaces the files under an open tab; reload so the old client never reads new snapshots. */
function reloadIfStale(served: string): boolean {
  const lastRaw = safeGet(sessionStorage, RELOAD_KEY);
  const last = lastRaw === null ? null : Number(lastRaw);
  const now = Date.now();
  if (!shouldReload(loadedBuild(), served, Number.isFinite(last) ? last : null, now)) {
    return false;
  }
  safeSet(sessionStorage, RELOAD_KEY, String(now));
  location.reload();
  return true;
}

let snapshotSeen = false;
function applySnapshot(next: RoomSnapshot): void {
  if (reloadIfStale(next.version)) return;
  const previous = room;
  const restarted = finished;
  clockOffset = next.serverNow - Date.now();
  room = next;
  finished = false;
  sawRunning = false;
  alarm.stop();
  if (phaseChanged(previous, next)) {
    alarm.chimeOnce();
    notify(
      next.phase === 'break' ? 'Break time' : 'Back to focus',
      `${roomName}: ${phaseLabel(next) ?? ''}`,
    );
  }
  if (next.mode === 'timer') lastTimerMs = next.durationMs;
  renderMode();
  if (!snapshotSeen) {
    snapshotSeen = true;
    settingsPane.dispatch({ type: 'init', running: next.status !== 'idle' });
  } else if (next.status === 'running' && (previous.status !== 'running' || restarted)) {
    settingsPane.dispatch({ type: 'started' });
  } else if (next.status === 'idle' && previous.status !== 'idle') {
    settingsPane.dispatch({ type: 'stopped' });
  }
  renderPills();
  pomodoro.render(next, prefs.value.pomodoroPresets);
  tick();
  // Enabled only after the first snapshot so a saved Pomodoro room does not slide in on load.
  requestAnimationFrame(() => {
    els.modeTabs.classList.add('ready');
  });
  notice.hint(
    room.status === 'running' && !alarm.unlocked ? 'Tap anywhere to enable the alarm' : null,
  );
  // Study time is credited by the server, so progress changes whenever the timer starts or stops.
  if (previous.status !== next.status) goal.refresh();
}

const stream = new RoomStream(target, {
  onSnapshot: applySnapshot,
  onPresence: presence.render,
  onConnectionChange: setConnected,
});

// --- Side panels: your stats (left) and the room (right) ---

const panels = new Panels(
  {
    left: { panel: els.personalPanel, toggle: els.personalToggle },
    right: { panel: els.roomPanel, toggle: els.roomToggle },
  },
  localStorage,
  window.matchMedia('(max-width: 999px)'),
  // Your stats start hidden on the personal timer and open in a shared room.
  {
    name: target === null ? 'personal' : 'room',
    defaultOpen: { left: target !== null, right: true },
  },
);
initHistory(session, panels);
const goal = initGoal(session);
initLeaderboard(target, session, panels, friends, friendButton);
panels.onOpen('right', loadFriends);

function loadFriends(): void {
  if (session.user === null) return;
  friends.load().catch(() => {
    // Friend buttons simply keep their previous state if a refresh fails.
  });
}

function renderSession(): void {
  const user = session.user;
  if (user === null) friends.clear();
  else loadFriends();
  show(els.personalSignedOut, user === null);
  show(els.personalContent, user !== null);
  panels.setAvailable('left', session.authEnabled);
  panels.setAvailable('right', target === null || session.authEnabled);
  prefs.adopt(user !== null, session.settings);
}
session.onChange(renderSession);

// --- Personal vs shared rooms ---

els.slugLabel.textContent = roomName;
show(els.copyBtn, target !== null);
show(els.leaveBtn, target !== null);

els.joinForm.addEventListener('submit', (e) => {
  e.preventDefault();
  location.assign(`/${encodeURIComponent(els.joinInput.value.trim())}`);
});

els.randomRoomBtn.addEventListener('click', () => {
  newRoomSlug().then(
    (name) => {
      location.assign(`/${name}`);
    },
    (err: unknown) => {
      showError(err instanceof Error ? err.message : String(err));
    },
  );
});

// --- Timer controls ---

els.customInput.max = String(MAX_TIMER_PRESET_MIN);

function applySettings(settings: UserSettings): void {
  applyAppearance(settings);
  setClockStyle(settings.clock);
  setFillEffect(settings.fillEffect);
  alarm.enabled = settings.sound;
  settingsPane.enabled = settings.hideTimerSettings;
  renderPills();
  pomodoro.render(room, settings.pomodoroPresets);
  tick();
}
prefs.onChange(applySettings);
applySettings(prefs.value);

// Browsers only show the permission prompt after a gesture, so ask on the first interaction.
let notifyAsked = false;
function askForNotifications(): void {
  if (notifyAsked) return;
  notifyAsked = true;
  if (
    isNotifyEnabled(localStorage) &&
    'Notification' in window &&
    Notification.permission === 'default'
  ) {
    void Notification.requestPermission();
  }
}

window.addEventListener('focus', () => {
  alarm.stop();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) alarm.stop();
});
for (const type of ['click', 'keydown'] as const) {
  window.addEventListener(type, () => {
    askForNotifications();
    alarm.unlock();
    alarm.stop();
    notice.hint(null);
  });
}

els.presetPills.addEventListener('click', (e) => {
  const source = e.target instanceof Element ? e.target : null;
  const mins = Number(source?.closest<HTMLElement>('[data-mins]')?.dataset.mins);
  if (!(mins > 0)) return;
  if (source?.closest('[data-forget]')) {
    prefs.update((s) => ({ ...s, timerPresets: s.timerPresets.filter((m) => m !== mins) }));
  } else {
    act({ action: 'set', durationMs: mins * MS_PER_MIN });
  }
});

els.primaryBtn.addEventListener('click', () => {
  // An expired timer is treated as idle by the server, so "start" restarts it from the full duration.
  act({ action: !finished && room.status === 'running' ? 'pause' : 'start' });
});

els.resetBtn.addEventListener('click', () => {
  act({ action: 'reset' });
});

els.customForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const mins = Number.parseInt(els.customInput.value, 10);
  if (!Number.isInteger(mins) || mins < 1) return;
  prefs.update((s) => ({ ...s, timerPresets: withTimerPreset(s.timerPresets, mins) }));
  act({ action: 'set', durationMs: mins * MS_PER_MIN });
  els.customInput.value = '';
});

els.copyBtn.addEventListener('click', () => {
  void navigator.clipboard.writeText(location.href).then(() => {
    els.copyBtn.classList.add('done');
    window.setTimeout(() => {
      els.copyBtn.classList.remove('done');
    }, 1500);
  });
});

// Switching mode stops the countdown; the server loads the remembered values for the new mode.
initSegmented(els.modeTabs, 'mode', ['timer', 'pomodoro'] as const, (mode) => {
  if (mode === room.mode) return;
  if (mode === 'pomodoro') {
    act({ action: 'pomodoro', focusMs: room.focusMs, breakMs: room.breakMs });
  } else {
    act({ action: 'set', durationMs: lastTimerMs });
  }
});

renderMode();
renderPills();
pomodoro.render(room, prefs.value.pomodoroPresets);
renderSession();
panels.start();
tick();
stream.connect();
void session.refresh();
window.setInterval(tick, TICK_MS);
window.setInterval(() => {
  if (room.status === 'running') goal.refresh();
}, GOAL_REFRESH_MS);
