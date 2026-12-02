import test from 'node:test';
import assert from 'node:assert/strict';
import { demoEvents, chicagoIso, DEMO_MARK } from '../lib/demo-events.mjs';
import { validateEvent } from '../lib/events-core.mjs';

test('chicagoIso handles CST and CDT', () => {
  assert.equal(chicagoIso(2026, 12, 2, 18, 30), '2026-12-03T00:30:00.000Z');
  assert.equal(chicagoIso(2026, 7, 2, 18, 30), '2026-07-02T23:30:00.000Z');
});

test('demo events are six valid, marked games within the next 8 days', () => {
  const now = new Date('2026-12-02T01:30:00Z'); // Tue Dec 1, 7:30 PM Chicago
  const list = demoEvents(now);
  assert.equal(list.length, 6);
  for (const e of list) {
    assert.ok(e.notes.startsWith(DEMO_MARK));
    assert.equal(validateEvent(e, now).ok, true, e.sport);
    assert.ok(new Date(e.startsAt) - now < 8 * 86400000);
  }
});
