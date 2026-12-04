import type { ClockStyle } from '../shared/settings.ts';
import { AnalogClock } from './analog-clock.ts';
import { DotsClock } from './dots-clock.ts';
import { FillClock } from './fill-clock.ts';
import { FlipClock } from './flip-clock.ts';
import { MinimalClock } from './minimal-clock.ts';
import { RingClock } from './ring-clock.ts';
import { SegmentClock } from './segment-clock.ts';

/**
 * Something that can draw the countdown. `remaining` is the share of the current phase still to
 * go (1 = full, 0 = done) for the watch faces that show progress; the others ignore it.
 */
export interface Readout {
  set: (text: string, remaining: number) => void;
  /** Removes anything the face put outside its container. */
  destroy?: () => void;
}

export function createClock(style: ClockStyle, container: HTMLElement): Readout {
  switch (style) {
    case 'led':
      return new SegmentClock(container);
    case 'analog':
      return new AnalogClock(container);
    case 'ring':
      return new RingClock(container);
    case 'flip':
      return new FlipClock(container);
    case 'minimal':
      return new MinimalClock(container);
    case 'fill':
      return new FillClock(container);
    case 'dots':
      return new DotsClock(container);
  }
}
