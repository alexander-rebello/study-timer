import type { PresenceInfo } from '../shared/room.ts';
import { byId, el, show } from './dom.ts';
import type { FriendButtonFactory } from './friend-ui.ts';
import { presenceItems } from './presence.ts';

/** The "here now" strip for shared rooms, with a friend button next to each signed-in person. */
export function initPresence(
  enabled: boolean,
  friendButton: FriendButtonFactory,
): { render: (info: PresenceInfo) => void; refresh: () => void } {
  const section = byId('presenceSection', HTMLElement);
  const list = byId('presenceList', HTMLUListElement);
  let latest: PresenceInfo | null = null;

  const render = (info: PresenceInfo): void => {
    latest = info;
    const items = presenceItems(info);
    show(section, enabled && items.length > 0);
    list.replaceChildren(
      ...items.map((item) => {
        const li = el('li', item.studying ? 'presence-item studying' : 'presence-item', item.label);
        if (item.studying) li.title = 'Studying now';
        const button = item.nickname === undefined ? null : friendButton(item.nickname);
        if (button) li.append(button);
        return li;
      }),
    );
  };
  return {
    render,
    refresh: (): void => {
      if (latest) render(latest);
    },
  };
}
