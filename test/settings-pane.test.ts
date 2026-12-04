import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { nextPaneState, type PaneEvent, type PaneState } from '../src/client/settings-pane.ts';

const run = (start: PaneState, ...events: PaneEvent[]): PaneState =>
  events.reduce(nextPaneState, start);

describe('settings pane', () => {
  it('starts open on an idle room and closed on one already in progress', () => {
    assert.equal(run('open', { type: 'init', running: false }), 'open');
    assert.equal(run('open', { type: 'init', running: true }), 'closed');
  });

  it('closes when a timer starts and opens again when it stops', () => {
    assert.equal(run('open', { type: 'started' }), 'closed');
    assert.equal(run('closed', { type: 'stopped' }), 'open');
    assert.equal(run('peek', { type: 'stopped' }), 'open');
  });

  it('peeks on hover only while closed, and goes back when the pointer leaves', () => {
    assert.equal(run('closed', { type: 'hover' }), 'peek');
    assert.equal(run('peek', { type: 'leave' }), 'closed');
    assert.equal(run('open', { type: 'hover' }), 'open');
    assert.equal(run('open', { type: 'leave' }), 'open');
  });

  it('can be hidden by hand at any time', () => {
    assert.equal(run('open', { type: 'close' }), 'closed');
    assert.equal(run('open', { type: 'started' }, { type: 'open' }, { type: 'close' }), 'closed');
  });

  it('stays open after a click until the timer starts again', () => {
    const opened = run('closed', { type: 'hover' }, { type: 'open' }, { type: 'leave' });
    assert.equal(opened, 'open');
    assert.equal(run(opened, { type: 'started' }), 'closed');
  });
});
