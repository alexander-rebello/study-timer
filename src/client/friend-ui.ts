import { el } from './dom.ts';
import type { FriendsModel } from './friends.ts';
import type { Session } from './session.ts';

/**
 * Builds the small button shown next to a person's name: a plus asks (or accepts their request),
 * and once you have asked it becomes an x that withdraws the request. Friends and you get none.
 */
export function createFriendButtons(
  session: Session,
  friends: FriendsModel,
  onError: (message: string) => void,
): (nickname: string) => HTMLButtonElement | null {
  return (nickname) => {
    if (session.user === null || session.user.nickname === nickname) return null;
    const status = friends.statusOf(nickname);
    if (status === 'friend') return null;

    const pending = status === 'outgoing';
    const label = pending
      ? `Withdraw friend request to ${nickname}`
      : status === 'incoming'
        ? `Accept friend request from ${nickname}`
        : `Add ${nickname} as a friend`;
    const button = el('button', pending ? 'friend-btn pending' : 'friend-btn', pending ? '×' : '+');
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.addEventListener('click', () => {
      button.disabled = true;
      const action = pending
        ? friends.remove(nickname)
        : status === 'incoming'
          ? friends.accept(nickname)
          : friends.request(nickname);
      action.catch((err: unknown) => {
        onError(err instanceof Error ? err.message : String(err));
        button.disabled = false;
      });
    });
    return button;
  };
}

export type FriendButtonFactory = ReturnType<typeof createFriendButtons>;
