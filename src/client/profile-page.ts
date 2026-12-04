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
import { reloadIfStale } from './build-reload.ts';
import { byId, el, initSegmented, show } from './dom.ts';
import { FriendsModel } from './friends.ts';
import { paginate } from './pager.ts';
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
  hideSettingsToggle: byId('hideSettingsToggle', HTMLInputElement),
  fillToggle: byId('fillToggle', HTMLInputElement),
  themeTabs: byId('themeTabs', HTMLDivElement),
  clockSelect: byId('clockSelect', HTMLSelectElement),
  paletteSwatches: byId('paletteSwatches', HTMLDivElement),
  installBtn: byId('installBtn', HTMLButtonElement),
  friendsCard: byId('friendsCard', HTMLElement),
  friendsList: byId('friendsList', HTMLUListElement),
  friendsEmpty: byId('friendsEmpty', HTMLParagraphElement),
  friendsPager: byId('friendsPager', HTMLDivElement),
  friendsPrev: byId('friendsPrev', HTMLButtonElement),
  friendsNext: byId('friendsNext', HTMLButtonElement),
  friendsPage: byId('friendsPage', HTMLSpanElement),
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
const friends = new FriendsModel();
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
  show(els.friendsCard, user !== null);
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
  if (reloadIfStale(session.version)) return;
  prefs.adopt(session.user !== null, session.settings);
  if (session.user === null) friends.clear();
  else loadFriends();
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

// --- Friends: one table of friends and open requests, paged so nothing scrolls ---

const FRIEND_STATE_LABEL = {
  friend: 'Friend',
  incoming: 'Wants to add you',
  outgoing: 'Request sent',
} as const;
const FALLBACK_ROW_PX = 40;
let friendsPage = 0;

function loadFriends(): void {
  friends.load().catch((err: unknown) => {
    say(err instanceof Error ? err.message : String(err), true);
  });
}

function friendAction(
  label: string,
  symbol: string,
  run: () => Promise<void>,
  accept = false,
): HTMLButtonElement {
  const button = el('button', accept ? 'row-btn accept' : 'row-btn', symbol);
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.addEventListener('click', () => {
    button.disabled = true;
    run().catch((err: unknown) => {
      say(err instanceof Error ? err.message : String(err), true);
      button.disabled = false;
    });
  });
  return button;
}

function renderFriends(): void {
  const rowPx =
    Number.parseFloat(getComputedStyle(els.friendsList).getPropertyValue('--row')) ||
    FALLBACK_ROW_PX;
  const size = Math.max(1, Math.floor(els.friendsList.clientHeight / rowPx));
  const view = paginate(friends.entries, size, friendsPage);
  friendsPage = view.page;
  show(els.friendsEmpty, friends.entries.length === 0);
  show(els.friendsPager, view.pages > 1);
  els.friendsPage.textContent = `${String(view.page + 1)} / ${String(view.pages)}`;
  els.friendsPrev.disabled = view.page === 0;
  els.friendsNext.disabled = view.page >= view.pages - 1;
  els.friendsList.replaceChildren(
    ...view.items.map((entry) => {
      const row = el('li', `friend-row ${entry.status}`);
      const actions = el('span', 'row-actions');
      const name = entry.nickname;
      if (entry.status === 'incoming') {
        actions.append(
          friendAction(`Accept ${name}`, 'Accept', () => friends.accept(name), true),
          friendAction(`Decline ${name}`, 'Decline', () => friends.remove(name)),
        );
      } else if (entry.status === 'outgoing') {
        actions.append(
          friendAction(`Withdraw request to ${name}`, 'Withdraw', () => friends.remove(name)),
        );
      } else {
        actions.append(friendAction(`Remove ${name}`, 'Remove', () => friends.remove(name)));
      }
      row.append(
        el('span', 'friend-name', name),
        el('span', 'friend-state', FRIEND_STATE_LABEL[entry.status]),
        actions,
      );
      return row;
    }),
  );
}
friends.onChange(renderFriends);
new ResizeObserver(renderFriends).observe(els.friendsList);
els.friendsPrev.addEventListener('click', () => {
  friendsPage -= 1;
  renderFriends();
});
els.friendsNext.addEventListener('click', () => {
  friendsPage += 1;
  renderFriends();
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
// Each swatch carries data-palette, so the stylesheet paints it with that palette's own accent.
els.paletteSwatches.replaceChildren(
  ...PALETTES.map((id) => {
    const swatch = el('button', 'swatch');
    swatch.type = 'button';
    swatch.dataset.palette = id;
    swatch.title = PALETTE_LABELS[id];
    swatch.setAttribute('aria-label', PALETTE_LABELS[id]);
    return swatch;
  }),
);

function showSettings(settings: UserSettings): void {
  els.soundToggle.checked = settings.sound;
  els.hideSettingsToggle.checked = settings.hideTimerSettings;
  els.fillToggle.checked = settings.fillEffect;
  els.clockSelect.value = settings.clock;
  els.paletteSwatches.querySelectorAll<HTMLButtonElement>('[data-palette]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.palette === settings.palette));
  });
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

els.hideSettingsToggle.addEventListener('change', () => {
  const hideTimerSettings = els.hideSettingsToggle.checked;
  prefs.update((s) => ({ ...s, hideTimerSettings }));
});

els.fillToggle.addEventListener('change', () => {
  const fillEffect = els.fillToggle.checked;
  prefs.update((s) => ({ ...s, fillEffect }));
});

els.clockSelect.addEventListener('change', () => {
  const clock = CLOCK_STYLES.find((c) => c === els.clockSelect.value);
  if (clock !== undefined) prefs.update((s) => ({ ...s, clock }));
});

initSegmented(els.paletteSwatches, 'palette', PALETTES, (palette) => {
  prefs.update((s) => ({ ...s, palette }));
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

// The page opens no stream, so a tab left open across a deploy only learns about it when asked.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void session.refresh();
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) void session.refresh();
});
