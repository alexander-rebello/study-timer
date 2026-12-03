import { LEADERBOARD_PERIODS, type LeaderboardPeriod } from '../shared/api.ts';
import { fetchLeaderboard } from './api.ts';
import { byId, el, initDialog, show } from './dom.ts';
import { formatDuration } from './format.ts';
import type { Session } from './session.ts';

const REFRESH_MS = 30_000;

/** Ranking of studied time within one shared room. */
export function initLeaderboard(
  slug: string,
  session: Session,
  openAccount: () => void,
): { open: () => void } {
  const dialog = byId('leaderboardDialog', HTMLDialogElement);
  const tabs = byId('leaderboardTabs', HTMLDivElement);
  const list = byId('leaderboardList', HTMLOListElement);
  const empty = byId('leaderboardEmpty', HTMLParagraphElement);
  const hint = byId('leaderboardHint', HTMLDivElement);
  const error = byId('leaderboardError', HTMLParagraphElement);
  const signIn = byId('leaderboardSignInBtn', HTMLButtonElement);
  const roomName = byId('leaderboardRoom', HTMLElement);
  initDialog(dialog);
  roomName.textContent = `/${slug}`;

  let period: LeaderboardPeriod = 'day';
  let timer: number | null = null;
  let requestId = 0;

  const load = (): void => {
    const id = ++requestId;
    fetchLeaderboard(slug, period)
      .then((data) => {
        if (id !== requestId) return;
        error.textContent = '';
        list.replaceChildren(
          ...data.entries.map((entry) => {
            const item = el('li', entry.isYou ? 'rank-row you' : 'rank-row');
            item.append(
              el('span', 'rank-pos', String(entry.rank)),
              el('span', 'rank-name', entry.isYou ? `${entry.nickname} (you)` : entry.nickname),
              el('span', 'rank-time', formatDuration(entry.ms)),
            );
            return item;
          }),
        );
        show(empty, data.entries.length === 0);
      })
      .catch((err: unknown) => {
        if (id === requestId) error.textContent = err instanceof Error ? err.message : String(err);
      });
  };

  const syncHint = (): void => {
    show(hint, session.user === null && session.authEnabled);
  };
  session.onChange(() => {
    syncHint();
    if (dialog.open) load();
  });

  tabs.addEventListener('click', (e) => {
    const button =
      e.target instanceof Element ? e.target.closest<HTMLButtonElement>('[data-period]') : null;
    const value = LEADERBOARD_PERIODS.find((p) => p === button?.dataset.period);
    if (!value) return;
    period = value;
    tabs.querySelectorAll<HTMLButtonElement>('[data-period]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.period === value));
    });
    load();
  });

  signIn.addEventListener('click', () => {
    dialog.close();
    openAccount();
  });

  dialog.addEventListener('close', () => {
    if (timer !== null) window.clearInterval(timer);
    timer = null;
  });

  return {
    open: (): void => {
      syncHint();
      dialog.showModal();
      load();
      timer = window.setInterval(load, REFRESH_MS);
    },
  };
}
