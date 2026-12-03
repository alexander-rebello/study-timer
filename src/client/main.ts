import {
  DEFAULT_DURATION_MS,
  MAX_DURATION_MS,
  type RoomAction,
  type RoomSnapshot,
} from '../shared/room.ts';
import { initAccount } from './account-ui.ts';
import { newRoomSlug, RoomStream, sendAction, type RoomTarget } from './api.ts';
import { Alarm } from './audio.ts';
import { byId, el, show } from './dom.ts';
import { formatTime } from './format.ts';
import { CustomHistory } from './history.ts';
import { initHistory } from './history-ui.ts';
import { initLeaderboard } from './leaderboard-ui.ts';
import { Session } from './session.ts';
import { isSoundEnabled, setSoundEnabled } from './settings.ts';

const PRESET_MINUTES = [30, 45, 60, 90];
const TICK_MS = 200;
const MS_PER_MIN = 60_000;

const els = {
  connDot: byId('connDot', HTMLSpanElement),
  connText: byId('connText', HTMLSpanElement),
  copyBtn: byId('copyBtn', HTMLButtonElement),
  slugLabel: byId('slugLabel', HTMLSpanElement),
  finishedLabel: byId('finishedLabel', HTMLDivElement),
  display: byId('display', HTMLDivElement),
  primaryBtn: byId('primaryBtn', HTMLButtonElement),
  resetBtn: byId('resetBtn', HTMLButtonElement),
  presetPills: byId('presetPills', HTMLDivElement),
  historySection: byId('historySection', HTMLDivElement),
  historyPills: byId('historyPills', HTMLDivElement),
  customForm: byId('customForm', HTMLFormElement),
  customInput: byId('customInput', HTMLInputElement),
  soundToggle: byId('soundToggle', HTMLInputElement),
  nav: byId('nav', HTMLElement),
  historyBtn: byId('historyBtn', HTMLButtonElement),
  leaderboardBtn: byId('leaderboardBtn', HTMLButtonElement),
  accountBtn: byId('accountBtn', HTMLButtonElement),
  trackHint: byId('trackHint', HTMLParagraphElement),
  joinSection: byId('joinSection', HTMLElement),
  joinForm: byId('joinForm', HTMLFormElement),
  joinInput: byId('joinInput', HTMLInputElement),
  randomRoomBtn: byId('randomRoomBtn', HTMLButtonElement),
  personalSection: byId('personalSection', HTMLParagraphElement),
  audioHint: byId('audioHint', HTMLDivElement),
  errorBanner: byId('errorBanner', HTMLDivElement),
};

// "/" is the visitor's personal timer; any other path is a shared room.
const slug = decodeURIComponent(location.pathname.slice(1));
const target: RoomTarget = slug === '' ? null : slug;
const roomName = target === null ? 'Personal' : `/${target}`;

const alarm = new Alarm();
const customHistory = new CustomHistory(localStorage);
const session = new Session();

let room: RoomSnapshot = {
  slug,
  status: 'idle',
  durationMs: DEFAULT_DURATION_MS,
  endTimestamp: null,
  remainingMs: DEFAULT_DURATION_MS,
  serverNow: Date.now(),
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

function notifyFinished(): void {
  if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
    new Notification('Study Timer Done', { body: `${roomName} timer finished.` });
  }
}

function tick(): void {
  const rem = remainingMs();
  if (room.status === 'running') {
    if (rem > 0) sawRunning = true;
    else if (!finished) {
      finished = true;
      if (sawRunning) {
        alarm.start();
        notifyFinished();
      }
    }
  }
  render(rem);
}

function render(rem: number): void {
  els.display.classList.toggle('finished', finished);
  els.finishedLabel.classList.toggle('hidden', !finished);

  if (finished) {
    els.display.textContent = '00:00';
    els.primaryBtn.textContent = `Start Again (${String(Math.round(room.durationMs / MS_PER_MIN))}m)`;
    document.title = `Done! · ${roomName}`;
    return;
  }

  const formatted = formatTime(rem);
  els.display.textContent = formatted;
  document.title = `${formatted} · ${roomName}`;
  els.primaryBtn.textContent =
    room.status === 'running' ? 'Pause' : room.status === 'paused' ? 'Resume' : 'Start';
}

function pill(mins: number, activeMins: number, removable: boolean): HTMLElement {
  const btn = el('button', mins === activeMins ? 'pill active' : 'pill', `${String(mins)}m`);
  btn.type = 'button';
  btn.dataset.mins = String(mins);
  if (!removable) return btn;

  const remove = el('button', 'pill-remove', '×');
  remove.type = 'button';
  remove.dataset.removeMins = String(mins);
  remove.setAttribute('aria-label', `Forget ${String(mins)} minutes`);
  remove.title = 'Forget this duration';
  const group = el('span', 'pill-group');
  group.append(btn, remove);
  return group;
}

function renderPills(): void {
  const activeMins = Math.round(room.durationMs / MS_PER_MIN);
  els.presetPills.replaceChildren(...PRESET_MINUTES.map((m) => pill(m, activeMins, false)));
  const recent = customHistory.list().filter((m) => !PRESET_MINUTES.includes(m));
  show(els.historySection, recent.length > 0);
  els.historyPills.replaceChildren(...recent.map((m) => pill(m, activeMins, true)));
}

function setConnected(connected: boolean): void {
  els.connDot.classList.toggle('offline', !connected);
  els.connText.textContent = connected ? 'Synced' : 'Reconnecting…';
}

function showError(message: string | null): void {
  els.errorBanner.textContent = message ?? '';
  els.errorBanner.classList.toggle('hidden', message === null);
}

function act(action: RoomAction): void {
  alarm.unlock();
  if ('Notification' in window && Notification.permission === 'default') {
    void Notification.requestPermission();
  }
  sendAction(target, action).then(
    () => {
      showError(null);
    },
    (err: unknown) => {
      showError(err instanceof Error ? err.message : String(err));
    },
  );
}

function applySnapshot(next: RoomSnapshot): void {
  clockOffset = next.serverNow - Date.now();
  room = next;
  finished = false;
  sawRunning = false;
  alarm.stop();
  renderPills();
  tick();
  els.audioHint.classList.toggle('hidden', room.status !== 'running' || alarm.unlocked);
}

const stream = new RoomStream(target, {
  onSnapshot: applySnapshot,
  onConnectionChange: setConnected,
});

// --- Accounts, history and leaderboard ---

const account = initAccount(session, () => {
  // The server credits study time per connection, so the stream must be reopened under the new identity.
  stream.reconnect();
});
const history = initHistory(session, account.open);
const leaderboard = target === null ? null : initLeaderboard(target, session, account.open);

function renderSession(): void {
  const user = session.user;
  show(els.nav, session.authEnabled);
  show(els.leaderboardBtn, target !== null);
  els.accountBtn.textContent = user ? user.nickname : 'Sign in';
  show(els.trackHint, session.authEnabled && user === null);
  els.trackHint.textContent =
    target === null
      ? 'Sign in to track your study time and keep your personal timer on every device.'
      : 'Sign in to track your study time and appear on the leaderboard.';
}
session.onChange(renderSession);

els.historyBtn.addEventListener('click', history.open);
els.leaderboardBtn.addEventListener('click', () => leaderboard?.open());
els.accountBtn.addEventListener('click', account.open);

// --- Personal vs shared rooms ---

els.slugLabel.textContent = roomName;
show(els.copyBtn, target !== null);
show(els.joinSection, target === null);
show(els.personalSection, target !== null);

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
    els.audioHint.classList.add('hidden');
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
    els.slugLabel.textContent = 'Copied!';
    window.setTimeout(() => {
      els.slugLabel.textContent = roomName;
    }, 1200);
  });
});

renderPills();
renderSession();
tick();
stream.connect();
void session.refresh();
window.setInterval(tick, TICK_MS);
