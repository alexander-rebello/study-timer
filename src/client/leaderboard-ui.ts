import {
  LEADERBOARD_PERIODS,
  type LeaderboardEntry,
  type LeaderboardPeriod,
} from '../shared/api.ts';
import { fetchLeaderboard } from './api.ts';
import { byId, el, initSegmented, show } from './dom.ts';
import { formatDuration } from './format.ts';
import { visibleEntries } from './ranking.ts';
import type { Session } from './session.ts';
import type { Views } from './views.ts';

const REFRESH_MS = 30_000;
const FALLBACK_ROW_PX = 44;
/** Space the tabs, notes and padding take around the list. */
const CHROME_PX = 150;

/** Ranking of studied time within one shared room, refreshed while its tab is open. */
export function initLeaderboard(
  slug: string,
  session: Session,
  views: Views,
  openAccount: () => void,
): void {
  const tabs = byId('leaderboardTabs', HTMLDivElement);
  const list = byId('leaderboardList', HTMLOListElement);
  const empty = byId('leaderboardEmpty', HTMLParagraphElement);
  const hint = byId('leaderboardHint', HTMLDivElement);
  const error = byId('leaderboardError', HTMLParagraphElement);
  const signIn = byId('leaderboardSignInBtn', HTMLButtonElement);

  let period: LeaderboardPeriod = 'day';
  let timer: number | null = null;
  let requestId = 0;
  let entries: LeaderboardEntry[] = [];

  /** Rows are fixed-height, so the number that fits is known without measuring each one. */
  const rowLimit = (): number => {
    const rowPx =
      Number.parseFloat(getComputedStyle(list).getPropertyValue('--row')) || FALLBACK_ROW_PX;
    const stage = list.closest('.stage');
    const available = (stage?.clientHeight ?? window.innerHeight) - CHROME_PX;
    return Math.max(3, Math.floor(available / rowPx));
  };

  const draw = (): void => {
    list.replaceChildren(
      ...visibleEntries(entries, rowLimit()).map((entry) => {
        const item = el('li', entry.isYou ? 'rank-row you' : 'rank-row');
        item.append(
          el('span', 'rank-pos', String(entry.rank)),
          el('span', 'rank-name', entry.isYou ? `${entry.nickname} (you)` : entry.nickname),
          el('span', 'rank-time', formatDuration(entry.ms)),
        );
        return item;
      }),
    );
    show(empty, entries.length === 0);
  };

  const load = (): void => {
    const id = ++requestId;
    fetchLeaderboard(slug, period)
      .then((data) => {
        if (id !== requestId) return;
        error.textContent = '';
        entries = data.entries;
        draw();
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
    if (views.current === 'board') load();
  });

  initSegmented(tabs, 'period', LEADERBOARD_PERIODS, (value) => {
    period = value;
    load();
  });
  signIn.addEventListener('click', openAccount);
  window.addEventListener('resize', () => {
    if (views.current === 'board') draw();
  });

  views.onEnter('board', () => {
    syncHint();
    load();
    timer = window.setInterval(load, REFRESH_MS);
  });
  views.onLeave('board', () => {
    if (timer !== null) window.clearInterval(timer);
    timer = null;
  });
}
