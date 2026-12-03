import {
  LEADERBOARD_PERIODS,
  LEADERBOARD_SCOPES,
  type LeaderboardEntry,
  type LeaderboardPeriod,
  type LeaderboardScope,
} from '../shared/api.ts';
import { fetchLeaderboard } from './api.ts';
import { byId, el, initSegmented, show } from './dom.ts';
import type { FriendButtonFactory } from './friend-ui.ts';
import type { FriendsModel } from './friends.ts';
import { formatDuration } from './format.ts';
import { visibleEntries } from './ranking.ts';
import type { Session } from './session.ts';
import type { Panels } from './panels.ts';

const REFRESH_MS = 30_000;
const FALLBACK_ROW_PX = 44;

/** Ranking of studied time within one shared room, refreshed while its panel is open. */
export function initLeaderboard(
  /** Null on the personal timer, where the room view offers joining a room instead of a ranking. */
  slug: string | null,
  session: Session,
  panels: Panels,
  friends: FriendsModel,
  friendButton: FriendButtonFactory,
): void {
  const scopeTabs = byId('boardScope', HTMLDivElement);
  const periodSelect = byId('leaderboardPeriod', HTMLSelectElement);
  const tools = byId('boardTools', HTMLDivElement);
  const board = byId('boardRoom', HTMLDivElement);
  const join = byId('joinSection', HTMLDivElement);
  const list = byId('leaderboardList', HTMLOListElement);
  const empty = byId('leaderboardEmpty', HTMLParagraphElement);
  const hint = byId('leaderboardHint', HTMLParagraphElement);
  const error = byId('leaderboardError', HTMLParagraphElement);

  let period: LeaderboardPeriod = 'day';
  let scope: LeaderboardScope = 'room';
  let timer: number | null = null;
  let requestId = 0;
  let entries: LeaderboardEntry[] = [];

  /** Rows are fixed-height, so the number that fits is known without measuring each one. */
  const rowLimit = (): number => {
    const rowPx =
      Number.parseFloat(getComputedStyle(list).getPropertyValue('--row')) || FALLBACK_ROW_PX;
    return Math.max(1, Math.floor(list.clientHeight / rowPx));
  };

  const draw = (): void => {
    list.replaceChildren(
      ...visibleEntries(entries, rowLimit()).map((entry) => {
        const item = el('li', entry.isYou ? 'rank-row you' : 'rank-row');
        const name = el('span', 'rank-name');
        name.append(
          el('span', 'rank-label', entry.isYou ? `${entry.nickname} (you)` : entry.nickname),
        );
        // Friends are already added, so only the room view offers the plus.
        const button = scope === 'room' && !entry.isYou ? friendButton(entry.nickname) : null;
        if (button) name.append(button);
        item.append(
          el('span', 'rank-pos', String(entry.rank)),
          name,
          el('span', 'rank-time', formatDuration(entry.ms)),
        );
        return item;
      }),
    );
    empty.textContent =
      scope === 'friends'
        ? friends.entries.some((e) => e.status === 'friend')
          ? 'None of your friends studied in this period.'
          : 'Hover a name in a room and choose Add to make friends.'
        : 'Nobody has studied here yet.';
    show(empty, entries.length === 0);
  };

  /** On the personal timer the room view is the join form; friends always show the ranking. */
  const joinMode = (): boolean => slug === null && scope === 'room';
  const applyView = (): void => {
    show(board, !joinMode());
    show(join, joinMode());
    show(periodSelect, !joinMode());
  };

  const load = (): void => {
    if (joinMode()) return;
    const id = ++requestId;
    // Friends rank across all rooms, so the room name is not used there.
    fetchLeaderboard(slug ?? 'friends', period, scope)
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
    show(scopeTabs, session.user !== null);
    if (session.user === null && scope === 'friends') {
      scope = 'room';
      markScope();
    }
    applyView();
  };
  const markScope = (): void => {
    scopeTabs.querySelectorAll<HTMLButtonElement>('[data-scope]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.scope === scope));
    });
  };
  friends.onChange(() => {
    if (panels.isOpen('right')) draw();
  });
  initSegmented(scopeTabs, 'scope', LEADERBOARD_SCOPES, (value) => {
    scope = value;
    entries = [];
    applyView();
    draw();
    load();
  });
  session.onChange(() => {
    syncHint();
    if (panels.isOpen('right')) load();
  });

  show(tools, true);
  applyView();
  periodSelect.addEventListener('change', () => {
    const value = LEADERBOARD_PERIODS.find((p) => p === periodSelect.value);
    if (value === undefined) return;
    period = value;
    load();
  });
  window.addEventListener('resize', () => {
    if (panels.isOpen('right')) draw();
  });

  panels.onOpen('right', () => {
    syncHint();
    load();
    timer = window.setInterval(load, REFRESH_MS);
  });
  panels.onClose('right', () => {
    if (timer !== null) window.clearInterval(timer);
    timer = null;
  });
}
