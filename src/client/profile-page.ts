import { CLOCK_STYLES, PALETTES, THEMES, type UserSettings } from '../shared/settings.ts';
import {
  deleteAccount,
  logout,
  requestLoginCode,
  saveSettings,
  updateProfile,
  verifyLoginCode,
} from './api.ts';
import { Alarm } from './audio.ts';
import { byId, initSegmented, show } from './dom.ts';
import { Notice } from './notice.ts';
import { LAST_PATH_KEY } from './last-path.ts';
import { initPwa } from './pwa.ts';
import { Session } from './session.ts';
import { Preferences } from './preferences.ts';
import { CLOCK_LABELS, isNotifyEnabled, PALETTE_LABELS, setNotifyEnabled } from './settings.ts';
import { safeGet } from './storage.ts';
import { applyAppearance } from './theme.ts';

const els = {
  backLink: byId('backLink', HTMLAnchorElement),
  accountsOff: byId('accountsOff', HTMLParagraphElement),
  signedOut: byId('accountSignedOut', HTMLDivElement),
  signedIn: byId('accountSignedIn', HTMLDivElement),
  emailForm: byId('emailForm', HTMLFormElement),
  emailInput: byId('emailInput', HTMLInputElement),
  codeForm: byId('codeForm', HTMLFormElement),
  codeInput: byId('codeInput', HTMLInputElement),
  codeHint: byId('codeHint', HTMLParagraphElement),
  differentEmail: byId('differentEmailBtn', HTMLButtonElement),
  accountEmail: byId('accountEmail', HTMLElement),
  profileForm: byId('profileForm', HTMLFormElement),
  nicknameInput: byId('nicknameInput', HTMLInputElement),
  goalInput: byId('goalInput', HTMLInputElement),
  soundToggle: byId('soundToggle', HTMLInputElement),
  notifyToggle: byId('notifyToggle', HTMLInputElement),
  themeTabs: byId('themeTabs', HTMLDivElement),
  clockSelect: byId('clockSelect', HTMLSelectElement),
  paletteSelect: byId('paletteSelect', HTMLSelectElement),
  installBtn: byId('installBtn', HTMLButtonElement),
  dangerCard: byId('dangerCard', HTMLElement),
  dangerRow: byId('dangerRow', HTMLDivElement),
  logoutBtn: byId('logoutBtn', HTMLButtonElement),
  deleteOpenBtn: byId('deleteOpenBtn', HTMLButtonElement),
  deleteForm: byId('deleteForm', HTMLFormElement),
  deleteEmail: byId('deleteEmailInput', HTMLInputElement),
  deleteCancel: byId('deleteCancelBtn', HTMLButtonElement),
  notice: byId('profileNotice', HTMLParagraphElement),
};

const notice = new Notice(els.notice);
const session = new Session();
const prefs = new Preferences(localStorage, saveSettings, (message) => {
  notice.error(message);
});
let pendingEmail: string | null = null;

const last = safeGet(sessionStorage, LAST_PATH_KEY);
if (last !== null && /^\/(?!\/)/.test(last) && last !== '/profile') els.backLink.href = last;

const say = (text: string, isError = false): void => {
  if (isError) notice.error(text);
  else if (text === '') notice.error(null);
  else notice.info(text);
};

/** Runs an async action with the form's controls disabled and errors shown in the status line. */
function submit(form: HTMLFormElement, action: () => Promise<void>): void {
  const controls = form.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input');
  controls.forEach((c) => (c.disabled = true));
  say('');
  action()
    .catch((err: unknown) => {
      say(err instanceof Error ? err.message : String(err), true);
    })
    .finally(() => {
      controls.forEach((c) => (c.disabled = false));
    });
}

function render(): void {
  const user = session.user;
  const enabled = session.authEnabled;
  show(els.accountsOff, !enabled);
  show(els.signedOut, enabled && user === null);
  show(els.signedIn, user !== null);
  show(els.dangerCard, user !== null);
  show(els.emailForm, pendingEmail === null);
  show(els.codeForm, pendingEmail !== null);
  els.codeHint.textContent =
    pendingEmail === null ? '' : `We sent a 6-digit code to ${pendingEmail}.`;
  if (user) {
    els.accountEmail.textContent = user.email;
    els.nicknameInput.value = user.nickname;
    els.goalInput.value = user.dailyGoalMinutes === null ? '' : String(user.dailyGoalMinutes);
  }
}
session.onChange(() => {
  prefs.adopt(session.user !== null, session.settings);
  render();
});

els.emailForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const email = els.emailInput.value.trim();
  submit(els.emailForm, async () => {
    await requestLoginCode(email);
    pendingEmail = email;
    els.codeInput.value = '';
    render();
    els.codeInput.focus();
  });
});

els.codeForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const email = pendingEmail;
  if (email === null) return;
  submit(els.codeForm, async () => {
    await verifyLoginCode(email, els.codeInput.value);
    pendingEmail = null;
    els.emailInput.value = '';
    // Reloads the account together with its saved settings.
    await session.refresh();
  });
});

els.differentEmail.addEventListener('click', () => {
  pendingEmail = null;
  say('');
  render();
  els.emailInput.focus();
});

els.profileForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const goal = els.goalInput.value.trim();
  submit(els.profileForm, async () => {
    session.set(
      await updateProfile({
        nickname: els.nicknameInput.value,
        dailyGoalMinutes: goal === '' ? null : Number(goal),
      }),
    );
    say('Saved');
  });
});

els.deleteOpenBtn.addEventListener('click', () => {
  show(els.dangerRow, false);
  show(els.deleteForm, true);
  els.deleteEmail.focus();
});

els.deleteCancel.addEventListener('click', () => {
  els.deleteEmail.value = '';
  show(els.deleteForm, false);
  show(els.dangerRow, true);
  say('');
});

els.deleteForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const email = els.deleteEmail.value;
  submit(els.deleteForm, async () => {
    await deleteAccount(email);
    els.deleteEmail.value = '';
    pendingEmail = null;
    session.set(null);
    show(els.deleteForm, false);
    show(els.dangerRow, true);
    say('Account deleted');
  });
});

els.logoutBtn.addEventListener('click', () => {
  void logout().then(() => {
    session.set(null);
  });
});

// --- Preferences: synced to the account when signed in, otherwise kept on this device ---

const alarm = new Alarm();

function labelled<T extends string>(
  select: HTMLSelectElement,
  values: readonly T[],
  labels: Readonly<Record<T, string>>,
): void {
  select.replaceChildren(...values.map((v) => new Option(labels[v], v)));
}
labelled(els.clockSelect, CLOCK_STYLES, CLOCK_LABELS);
labelled(els.paletteSelect, PALETTES, PALETTE_LABELS);

function showSettings(settings: UserSettings): void {
  els.soundToggle.checked = settings.sound;
  els.clockSelect.value = settings.clock;
  els.paletteSelect.value = settings.palette;
  els.themeTabs.querySelectorAll<HTMLButtonElement>('[data-theme-choice]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.themeChoice === settings.theme));
  });
  alarm.enabled = settings.sound;
  applyAppearance(settings);
}
prefs.onChange(showSettings);
showSettings(prefs.value);

els.soundToggle.addEventListener('change', () => {
  const sound = els.soundToggle.checked;
  prefs.update((s) => ({ ...s, sound }));
  // Previews the chime so the switch is audible, and unlocks audio for later.
  if (sound) {
    alarm.unlock();
    alarm.chimeOnce();
  }
});

els.clockSelect.addEventListener('change', () => {
  const clock = CLOCK_STYLES.find((c) => c === els.clockSelect.value);
  if (clock !== undefined) prefs.update((s) => ({ ...s, clock }));
});

els.paletteSelect.addEventListener('change', () => {
  const palette = PALETTES.find((p) => p === els.paletteSelect.value);
  if (palette !== undefined) prefs.update((s) => ({ ...s, palette }));
});

initSegmented(els.themeTabs, 'theme-choice', THEMES, (theme) => {
  prefs.update((s) => ({ ...s, theme }));
});

// Notifications stay per device because the browser's permission is per device.
els.notifyToggle.checked = isNotifyEnabled(localStorage);
if (!('Notification' in window)) {
  els.notifyToggle.checked = false;
  els.notifyToggle.disabled = true;
} else if (Notification.permission === 'denied') {
  els.notifyToggle.checked = false;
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
    if (!granted) say('Notifications are blocked in the browser settings', true);
  });
});

initPwa(els.installBtn);
render();
void session.refresh();
