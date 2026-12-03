import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { goalProgress, streakLabel } from '../src/client/goal.ts';
import { phaseChanged, phaseLabel } from '../src/client/pomodoro.ts';
import { presenceItems } from '../src/client/presence.ts';

const MIN = 60_000;

describe('goalProgress', () => {
  it('shows a percentage against the goal and caps it', () => {
    assert.deepEqual(goalProgress(30 * MIN, 120), {
      percent: 25,
      reached: false,
      label: '30m of 2h 00m',
    });
    const done = goalProgress(150 * MIN, 120);
    assert.equal(done.percent, 100);
    assert.equal(done.reached, true);
  });

  it('only reports time when there is no goal', () => {
    assert.deepEqual(goalProgress(45 * MIN, null), {
      percent: 0,
      reached: false,
      label: '45m today',
    });
  });

  it('pluralises the streak', () => {
    assert.equal(streakLabel(1), '1 day streak');
    assert.equal(streakLabel(0), '0 day streak');
    assert.equal(streakLabel(12), '12 day streak');
  });
});

describe('pomodoro helpers', () => {
  it('labels phases and numbers focus sessions from one', () => {
    assert.equal(phaseLabel({ mode: 'timer', phase: 'focus', cycle: 0 }), null);
    assert.equal(phaseLabel({ mode: 'pomodoro', phase: 'focus', cycle: 0 }), 'Focus 1');
    assert.equal(phaseLabel({ mode: 'pomodoro', phase: 'focus', cycle: 3 }), 'Focus 4');
    assert.equal(phaseLabel({ mode: 'pomodoro', phase: 'break', cycle: 3 }), 'Break');
  });

  it('detects a phase rollover only while a pomodoro keeps running', () => {
    const running = { mode: 'pomodoro', status: 'running', phase: 'focus' } as const;
    assert.equal(phaseChanged(running, { ...running, phase: 'break' }), true);
    assert.equal(phaseChanged(running, running), false);
    assert.equal(
      phaseChanged({ ...running, status: 'paused' }, { ...running, phase: 'break' }),
      false,
    );
    assert.equal(phaseChanged(running, { ...running, status: 'paused', phase: 'break' }), false);
    assert.equal(
      phaseChanged({ ...running, mode: 'timer' }, { ...running, phase: 'break' }),
      false,
    );
  });
});

describe('presenceItems', () => {
  it('lists people, then overflow, then visitors', () => {
    assert.deepEqual(
      presenceItems({
        members: [
          { nickname: 'Ada', studying: true },
          { nickname: 'Bob', studying: false },
        ],
        anonymous: 2,
        more: 3,
      }),
      [
        { label: 'Ada', studying: true, nickname: 'Ada' },
        { label: 'Bob', studying: false, nickname: 'Bob' },
        { label: '+3 more', studying: false },
        { label: '2 visitors', studying: false },
      ],
    );
  });

  it('uses the singular for one visitor and is empty for an empty room', () => {
    assert.deepEqual(presenceItems({ members: [], anonymous: 1, more: 0 }), [
      { label: '1 visitor', studying: false },
    ]);
    assert.deepEqual(presenceItems({ members: [], anonymous: 0, more: 0 }), []);
  });
});
