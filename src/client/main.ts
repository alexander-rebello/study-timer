import {
  DEFAULT_DURATION_MS,
  MAX_DURATION_MS,
  type RoomAction,
  type RoomSnapshot,
} from '../shared/room.ts';
import { sendAction, subscribe } from './api.ts';
import { Alarm } from './audio.ts';
import { byId } from './dom.ts';
import { formatTime } from './format.ts';
import { getHistory, recordHistory } from './history.ts';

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
  audioHint: byId('audioHint', HTMLDivElement),
  errorBanner: byId('errorBanner', HTMLDivElement),
};

const slug = location.pathname.slice(1);
const alarm = new Alarm();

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
    new Notification('Study Timer Done', { body: `Room /${slug} finished.` });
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
    els.primaryBtn.textContent = `Start Again (${Math.round(room.durationMs / MS_PER_MIN)}m)`;
    document.title = `Done! · /${slug}`;
    return;
  }

  const formatted = formatTime(rem);
  els.display.textContent = formatted;
  document.title = `${formatted} · /${slug}`;
  els.primaryBtn.textContent =
    room.status === 'running' ? 'Pause' : room.status === 'paused' ? 'Resume' : 'Start';
}

function pill(mins: number, activeMins: number): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = mins === activeMins ? 'pill active' : 'pill';
  btn.dataset.mins = String(mins);
  btn.textContent = `${mins}m`;
  return btn;
}

function renderPills(): void {
  const activeMins = Math.round(room.durationMs / MS_PER_MIN);
  els.presetPills.replaceChildren(...PRESET_MINUTES.map((m) => pill(m, activeMins)));
  const history = getHistory().filter((m) => !PRESET_MINUTES.includes(m));
  els.historySection.classList.toggle('hidden', history.length === 0);
  els.historyPills.replaceChildren(...history.map((m) => pill(m, activeMins)));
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
  sendAction(slug, action).then(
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

// --- Event wiring ---

els.slugLabel.textContent = slug;
els.customInput.max = String(MAX_DURATION_MS / MS_PER_MIN);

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
  const target = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-mins]') : null;
  const mins = Number(target?.dataset.mins);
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
  if (!PRESET_MINUTES.includes(mins)) recordHistory(mins);
  act({ action: 'set', durationMs: mins * MS_PER_MIN });
  els.customInput.value = '';
});

els.copyBtn.addEventListener('click', () => {
  void navigator.clipboard.writeText(location.href).then(() => {
    els.slugLabel.textContent = 'Copied!';
    window.setTimeout(() => (els.slugLabel.textContent = slug), 1200);
  });
});

subscribe(slug, { onSnapshot: applySnapshot, onConnectionChange: setConnected });
renderPills();
tick();
window.setInterval(tick, TICK_MS);
