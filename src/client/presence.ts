import type { PresenceInfo } from '../shared/room.ts';

export interface PresenceItem {
  label: string;
  studying: boolean;
  /** Set for signed-in people, who can be added as friends. */
  nickname?: string;
}

/** Entries for the "here now" list: people first, then visitors who are not signed in. */
export function presenceItems(info: PresenceInfo): PresenceItem[] {
  const items: PresenceItem[] = info.members.map((m) => ({
    label: m.nickname,
    studying: m.studying,
    nickname: m.nickname,
  }));
  if (info.more > 0) items.push({ label: `+${String(info.more)} more`, studying: false });
  if (info.anonymous > 0) {
    items.push({
      label: info.anonymous === 1 ? '1 visitor' : `${String(info.anonymous)} visitors`,
      studying: false,
    });
  }
  return items;
}
