import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { ALARM_MAX_MS, ALARM_REPEAT_MS, RepeatingAlarm } from '../src/client/alarm.ts';

describe('RepeatingAlarm', () => {
  let plays: number;

  beforeEach(() => {
    plays = 0;
    mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  });
  afterEach(() => {
    mock.timers.reset();
  });

  const make = (): RepeatingAlarm =>
    new RepeatingAlarm(() => {
      plays += 1;
    });

  it('plays immediately and then repeats', () => {
    const alarm = make();
    alarm.start();
    assert.equal(plays, 1);
    mock.timers.tick(ALARM_REPEAT_MS * 2);
    assert.equal(plays, 3);
  });

  it('stops by itself after 15 seconds', () => {
    const alarm = make();
    alarm.start();
    mock.timers.tick(ALARM_MAX_MS);
    assert.equal(alarm.active, false);
    const playedByDeadline = plays;
    mock.timers.tick(60_000);
    assert.equal(plays, playedByDeadline, 'silent after the cap');
    assert.equal(ALARM_MAX_MS, 15_000);
  });

  it('stops immediately when asked, and a later start gets a fresh 15 seconds', () => {
    const alarm = make();
    alarm.start();
    mock.timers.tick(5_000);
    alarm.stop();
    const stoppedAt = plays;
    mock.timers.tick(60_000);
    assert.equal(plays, stoppedAt);

    alarm.start();
    mock.timers.tick(ALARM_MAX_MS - 1_000);
    assert.equal(alarm.active, true);
    mock.timers.tick(1_000);
    assert.equal(alarm.active, false);
  });

  it('ignores a second start while already ringing', () => {
    const alarm = make();
    alarm.start();
    alarm.start();
    assert.equal(plays, 1);
  });
});
