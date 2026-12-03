import type { PresenceInfo } from '../shared/room.ts';
import { byId, el, show } from './dom.ts';
import { presenceItems } from './presence.ts';

/** The single-line "here now" strip for shared rooms. */
export function initPresence(enabled: boolean): { render: (info: PresenceInfo) => void } {
  const section = byId('presenceSection', HTMLElement);
  const list = byId('presenceList', HTMLUListElement);
  return {
    render: (info: PresenceInfo): void => {
      const items = presenceItems(info);
      show(section, enabled && items.length > 0);
      list.replaceChildren(
        ...items.map((item) => {
          const li = el(
            'li',
            item.studying ? 'presence-item studying' : 'presence-item',
            item.label,
          );
          if (item.studying) li.title = 'Studying now';
          return li;
        }),
      );
    },
  };
}
