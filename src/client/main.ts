import {
  DEFAULT_BREAK_MS,
  DEFAULT_DURATION_MS,
  DEFAULT_FOCUS_MS,
  MAX_DURATION_MS,
  type RoomAction,
  type RoomSnapshot,
} from '../shared/room.ts';
import { initAccount } from './account-ui.ts';
import { newRoomSlug, RoomStream, sendAction, type RoomTarget } from './api.ts';
import { Alarm } from './audio.ts';
import { byId, el, show } from './dom.ts';
import { Notice } from './notice.ts';
import { SegmentClock } from './segment-clock.ts';
import { Views } from './views.ts';
import { formatTime } from './format.ts';
import { initGoal } from './goal-ui.ts';
import { CustomHistory } from './history.ts';
import { initHistory } from './history-ui.ts';
import { initLeaderboard } from './leaderboard-ui.ts';
import { phaseChanged, phaseLabel } from './pomodoro.ts';
import { initPomodoro } from './pomodoro-ui.ts';
import { initPresence } from './presence-ui.ts';
import { initPwa } from './pwa.ts';
import { Session } from './session.ts';
import { isNotifyEnabled, isSoundEnabled, setNotifyEnabled, setSoundEnabled } from './settings.ts';
import { SubjectsModel } from './subjects.ts';
import { initSubjectSelect } from './subjects-ui.ts';

const PRESET_MINUTES = [30, 45, 60, 90];
const TICK_MS = 200;
const MS_PER_MIN = 60_000;
const GOAL_REFRESH_MS = 60_000;

const els = {
  connDot: byId('connDot', HTMLSpanElement),
  connText: byId('connText', HTMLSpanElement),
  copyBtn: byId('copyBtn', HTMLButtonElement),
  slugLabel: byId('slugLabel', HTMLSpanElement),
  personalLink: byId('personalLink', HTMLAnchorElement),
  wallClock: byId('wallClock', HTMLSpanElement),
  phaseLabel: byId('phaseLabel', HTMLDivElement),
  display: byId('display', HTMLDivElement),
  primaryBtn: byId('primaryBtn', HTMLButtonElement),
  resetBtn: byId('resetBtn', HTMLButtonElement),
  presetPills: byId('presetPills', HTMLDivElement),
  customForm: byId('customForm', HTMLFormElement),
  customInput: byId('customInput', HTMLInputElement),
  soundToggle: byId('soundToggle', HTMLInputElement),
  notifyToggle: byId('notifyToggle', HTMLInputElement),
  installBtn: byId('installBtn', HTMLButtonElement),
  trackHint: byId('trackHint', HTMLButtonElement),
  boardRoom: byId('boardRoom', HTMLDivElement),
  joinSection: byId('joinSection', HTMLDivElement),
  joinForm: byId('joinForm', HTMLFormElement),
  joinInput: byId('joinInput', HTMLInputElement),
  randomRoomBtn: byId('randomRoomBtn', HTMLButtonElement),
  notice: byId('notice', HTMLParagraphElement),
};

// "/" is the visitor's personal timer; any other path is a shared room.
const slug = decodeURIComponent(location.pathname.slice(1));
const target: RoomTarget = slug === '' ? null : slug;
const roomName = target === null ? 'Personal' : `/${target}`;

const alarm = new Alarm();
const views = new Views(document);
const notice = new Notice(els.notice);
const clock = new SegmentClock(els.display);
const customHistory = new CustomHistory(localStorage);
const session = new Session();
const subjects = new SubjectsModel();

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
};
/** Server clock minus local clock, so every client counts down against the same reference. */
let clockOffset = 0;
let finished = false;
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
  els.display.classList.toggle('break', room.mode === 'pomodoro' && room.phase === 'break');
  els.display.classList.toggle('running', room.status === 'running' && !finished);
  els.phaseLabel.textContent = finished ? 'Session complete' : (label ?? '');

  if (finished) {
    clock.set('00:00');
    els.primaryBtn.textContent = `Again · ${String(Math.round(room.durationMs / MS_PER_MIN))}m`;
    document.title = `Done! · ${roomName}`;
    return;
  }

  const formatted = formatTime(rem);
  clock.set(formatted);
  document.title = `${formatted} · ${label === null ? '' : `${label} · `}${roomName}`;
  els.primaryBtn.textContent =
    room.status === 'running' ? 'Pause' : room.status === 'paused' ? 'Resume' : 'Start';
}

function pill(mins: number, activeMins: number | null, removable: boolean): HTMLElement {
  const btn = el('button', mins === activeMins ? 'chip active' : 'chip', `${String(mins)}m`);
  btn.type = 'button';
  btn.dataset.mins = String(mins);
  if (!removable) return btn;

  const remove = el('button', 'chip-x', '×');
  remove.type = 'button';
  remove.dataset.removeMins = String(mins);
  remove.setAttribute('aria-label', `Forget ${String(mins)} minutes`);
  remove.title = 'Forget this duration';
  const group = el('span', 'chip-group');
  group.append(btn, remove);
  return group;
}

function renderPills(): void {
  const activeMins = room.mode === 'timer' ? Math.round(room.durationMs / MS_PER_MIN) : null;
  const recent = customHistory.list().filter((m) => !PRESET_MINUTES.includes(m));
  els.presetPills.replaceChildren(
    ...PRESET_MINUTES.map((m) => pill(m, activeMins, false)),
    ...recent.map((m) => pill(m, activeMins, true)),
  );
}

function setConnected(connected: boolean): void {
  els.connDot.classList.toggle('offline', !connected);
  els.connText.textContent = connected ? 'Synced' : 'Reconnecting…';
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

const pomodoro = initPomodoro((focusMin, breakMin) => {
  act({ action: 'pomodoro', focusMs: focusMin * MS_PER_MIN, breakMs: breakMin * MS_PER_MIN });
});
const presence = initPresence(target !== null);

function applySnapshot(next: RoomSnapshot): void {
  const previous = room;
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
  renderPills();
  pomodoro.render(next);
  tick();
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

// --- Accounts, goal, subjects, history and leaderboard ---

const openAccount = (): void => {
  views.go('me');
};
initAccount(session, subjects, notice, () => {
  // The server credits study time per connection, so the stream must be reopened under the new identity.
  stream.reconnect();
});
initHistory(session, subjects, views, openAccount);
const goal = initGoal(session);
if (target !== null) initLeaderboard(target, session, views, openAccount);
initSubjectSelect(session, subjects, showError);
initPwa(els.installBtn);

let wasSignedIn = false;
function renderSession(): void {
  const user = session.user;
  views.setAvailable('stats', session.authEnabled);
  views.setAvailable('me', session.authEnabled);
  views.setAvailable('board', target === null || session.authEnabled);
  show(els.trackHint, session.authEnabled && user === null);
  els.trackHint.textContent =
    target === null
      ? 'Sign in to track your study time'
      : 'Sign in to track time and join the board';
  if ((user !== null) !== wasSignedIn) {
    wasSignedIn = user !== null;
    if (user) void subjects.load();
    else subjects.clear();
  }
}
session.onChange(renderSession);
els.trackHint.addEventListener('click', openAccount);

// --- Personal vs shared rooms ---

els.slugLabel.textContent = roomName;
els.copyBtn.disabled = target === null;
show(els.personalLink, target !== null);
show(els.boardRoom, target !== null);
show(els.joinSection, target === null);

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

els.customInput.max = String(MAX_DURATION_MS / MS_PER_MIN);

els.soundToggle.checked = isSoundEnabled(localStorage);
alarm.enabled = els.soundToggle.checked;
els.soundToggle.addEventListener('change', () => {
  alarm.enabled = els.soundToggle.checked;
  setSoundEnabled(localStorage, els.soundToggle.checked);
  if (els.soundToggle.checked) alarm.unlock();
});

els.notifyToggle.checked = isNotifyEnabled(localStorage);
if (!('Notification' in window)) {
  els.notifyToggle.checked = false;
  els.notifyToggle.disabled = true;
}
els.notifyToggle.addEventListener('change', () => {
  if (!els.notifyToggle.checked) {
    setNotifyEnabled(localStorage, false);
    return;
  }
  void Notification.requestPermission().then((permission) => {
    const granted = permission === 'granted';
    els.notifyToggle.checked = granted;
    setNotifyEnabled(localStorage, granted);
    if (!granted) notice.error('Notifications are blocked in the browser settings');
  });
});

window.addEventListener('focus', () => {
  alarm.stop();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) alarm.stop();
});
for (const type of ['click', 'keydown'] as const) {
  window.addEventListener(type, () => {
    alarm.unlock();
    alarm.stop();
    notice.hint(null);
  });
}

document.addEventListener('click', (e) => {
  const source = e.target instanceof Element ? e.target : null;
  const removeMins = Number(source?.closest<HTMLElement>('[data-remove-mins]')?.dataset.removeMins);
  if (removeMins > 0) {
    customHistory.remove(removeMins);
    renderPills();
    return;
  }
  const mins = Number(source?.closest<HTMLElement>('[data-mins]')?.dataset.mins);
  if (mins > 0) act({ action: 'set', durationMs: mins * MS_PER_MIN });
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
  if (!PRESET_MINUTES.includes(mins)) customHistory.add(mins);
  act({ action: 'set', durationMs: mins * MS_PER_MIN });
  els.customInput.value = '';
});

els.copyBtn.addEventListener('click', () => {
  void navigator.clipboard.writeText(location.href).then(() => {
    notice.info('Room link copied');
  });
});

renderPills();
pomodoro.render(room);
renderSession();
tick();
stream.connect();
void session.refresh();
window.setInterval(tick, TICK_MS);
window.setInterval(() => {
  if (room.status === 'running') goal.refresh();
}, GOAL_REFRESH_MS);
