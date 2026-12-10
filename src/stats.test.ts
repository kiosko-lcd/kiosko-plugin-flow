import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_WORKDAY } from '@kiosko/sdk';
import { dayKey } from './history.ts';
import { computeStats, median, workingStretches } from './stats.ts';
import type { Lane, Span } from './types.ts';

const MIN = 60_000;
const H = 60 * MIN;
// A Wednesday.
const DAY = Date.parse('2026-12-09T00:00:00');
const at = (hh: number, mm = 0) => DAY + hh * H + mm * MIN;
const lane = (id: string, spans: [Span['state'], number, number?][], more: Partial<Lane> = {}): Lane => ({
  id,
  provider: 'claude',
  project: id,
  alive: true,
  marks: [],
  spans: spans.map(([state, from, to]) => (to === undefined ? { state, from } : { state, from, to })),
  ...more,
});
const ALWAYS = { doneCounts: 'always' as const };

test('nothing at all: zeros, and no share, response or parallelism to make up', () => {
  const s = computeStats([], [], DAY, DAY, at(12), at(12), ALWAYS);
  assert.equal(s.workMs, 0);
  assert.equal(s.waitingMs, 0);
  assert.equal(s.share, undefined);
  assert.equal(s.responseMs, undefined);
  assert.equal(s.parallel, undefined);
  assert.equal(s.responses, 0);
  assert.equal(s.tokens, undefined);
  assert.equal(s.cost, undefined);
});

test('working, blocked and done add up per agent; the open stretch counts until now', () => {
  const a = lane('a', [['active', at(9), at(10)], ['permission', at(10), at(10, 10)], ['active', at(10, 10), at(11)], ['ready', at(11), at(11, 30)], ['active', at(11, 30)]]);
  const b = lane('b', [['idle', at(9, 30), at(9, 31)], ['active', at(9, 31), at(10, 31)], ['waiting', at(10, 31)]]);
  const s = computeStats([a, b], [], DAY, DAY, at(12), at(12), ALWAYS);
  assert.equal(s.workMs, (60 + 50 + 30 + 60) * MIN);
  assert.equal(s.blockedMs, (10 + 89) * MIN);
  assert.equal(s.doneMs, 30 * MIN);
  assert.equal(s.waitingMs, 129 * MIN);
  assert.ok(Math.abs(s.share! - 129 / 329) < 1e-9);
  assert.equal(s.sessions, 2);
});

test('response time: the median of asks that were answered (followed by work), not the open or abandoned ones', () => {
  const a = lane('a', [['active', at(9), at(9, 10)], ['permission', at(9, 10), at(9, 12)], ['active', at(9, 12), at(9, 30)], ['ready', at(9, 30), at(9, 50)], ['active', at(9, 50), at(10)], ['waiting', at(10), at(10, 6)], ['active', at(10, 6), at(10, 20)], ['permission', at(10, 20)]]);
  // b asked and then ended: no answer.
  const b = lane('b', [['active', at(9), at(9, 5)], ['ready', at(9, 5), at(9, 40)]], { alive: false, endedAt: at(9, 40) });
  const s = computeStats([a, b], [], DAY, DAY, at(11), at(11), ALWAYS);
  assert.equal(s.responses, 3);
  assert.equal(s.responseMs, 6 * MIN);
  const never = computeStats([a, b], [], DAY, DAY, at(11), at(11), { doneCounts: 'never' });
  assert.equal(never.responses, 2, 'finished ones are not asks then');
  assert.equal(never.responseMs, 4 * MIN);
  assert.equal(never.doneMs, 0);
});

test('a finished session counts as waiting for you only in your working hours, by default', () => {
  // Finished at 17:00, picked up the next morning at 09:30 (working hours 09:00–17:00 on weekdays here).
  const workday = { ...DEFAULT_WORKDAY, days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00' };
  const a = lane('a', [['active', at(16), at(17) - 30 * MIN], ['ready', at(17) - 30 * MIN, at(24 + 9, 30)], ['active', at(24 + 9, 30)]]);
  const o = { doneCounts: 'work-hours' as const, workday };
  const s = computeStats([a], [], DAY, at(16), at(24 + 10), at(24 + 10), o);
  assert.equal(s.doneMs, 60 * MIN, '30 min that evening and 30 the next morning');
  assert.equal(s.responseMs, 60 * MIN);
  const always = computeStats([a], [], DAY, at(16), at(24 + 10), at(24 + 10), ALWAYS);
  assert.equal(always.doneMs, 17 * H);
  assert.deepEqual(workingStretches(workday, at(16), at(24 + 10)), [[at(16), at(17)], [at(24 + 9), at(24 + 10)]]);
});

test('sessions at once: agent time over the time any worked, and the peak', () => {
  const a = lane('a', [['active', at(9), at(11)]]);
  const b = lane('b', [['active', at(10), at(12)]]);
  const c = lane('c', [['active', at(10, 30), at(10, 45)]]);
  const s = computeStats([a, b, c], [], DAY, DAY, at(13), at(13), ALWAYS);
  assert.equal(s.peak, 3);
  assert.ok(Math.abs(s.parallel! - (4 * H + 15 * MIN) / (3 * H)) < 1e-9);
});

test('only what falls in the stretch counts; a stretch before it is cut', () => {
  const a = lane('a', [['active', at(8), at(10)], ['permission', at(10), at(11)]]);
  const s = computeStats([a], [], DAY, at(9, 30), at(10, 30), at(12), ALWAYS);
  assert.equal(s.workMs, 30 * MIN);
  assert.equal(s.blockedMs, 30 * MIN);
});

test('after a reboot the record starts late, and gaps are not counted as anything', () => {
  const a = lane('a', [['active', at(10), at(11)], ['active', at(11, 30)]]);
  const s = computeStats([a], [[at(11), at(11, 30)]], at(10), DAY, at(12), at(12), ALWAYS);
  assert.equal(s.coveredFrom, at(10));
  assert.equal(s.unrecordedMs, 10 * H + 30 * MIN);
  assert.equal(s.workMs, 90 * MIN);
});

test('today’s cost and tokens: now minus each session’s total at its first look today', () => {
  const k = dayKey(at(12));
  const a = lane('a', [['active', at(9)]], { tokens: 9000, cost: 4, base: { [k]: { tokens: 1000, cost: 1 } } });
  const b = lane('b', [['active', at(10)]], { tokens: 500, base: { [k]: { tokens: 0 } } });
  const c = lane('c', [['active', at(10)]]); // no totals
  const s = computeStats([a, b, c], [], DAY, DAY, at(12), at(12), ALWAYS);
  assert.equal(s.tokens, 8500);
  assert.equal(s.cost, 3);
  const window = computeStats([a, b], [], DAY, at(-2), at(12), at(12), ALWAYS);
  assert.equal(window.tokens, undefined, 'a stretch that is not today has no day’s totals');
});

test('median', () => {
  assert.equal(median([3]), 3);
  assert.equal(median([4, 1, 3, 2]), 2.5);
});
