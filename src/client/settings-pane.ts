export type PaneState = 'open' | 'peek' | 'closed';

export type PaneEvent =
  /** First look at the room: tuck the settings away if a timer is already in progress. */
  | { type: 'init'; running: boolean }
  | { type: 'started' }
  | { type: 'stopped' }
  | { type: 'hover' }
  | { type: 'leave' }
  | { type: 'open' }
  | { type: 'close' };

/**
 * Settings are open until a timer starts, then closed. Hovering the closed pane peeks at half
 * height, a click opens it fully, and it opens by itself again when the timer stops.
 */
export function nextPaneState(state: PaneState, event: PaneEvent): PaneState {
  switch (event.type) {
    case 'init':
      return event.running ? 'closed' : 'open';
    case 'started':
      return 'closed';
    case 'stopped':
    case 'open':
      return 'open';
    case 'close':
      return 'closed';
    case 'hover':
      return state === 'closed' ? 'peek' : state;
    case 'leave':
      return state === 'peek' ? 'closed' : state;
  }
}
