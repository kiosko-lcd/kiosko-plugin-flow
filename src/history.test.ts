import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compact, dayKey, emptyHistory, LIMITS, observe, sessionsIn, stateNow } from './history.ts';
import type { History, SessionIn } from './types.ts';

const MIN = 60_000;
const T0 = Date.parse('2026-12-09T09:00:00');
const s = (id: string, state: SessionIn['state'], since: number, more: Partial<SessionIn> = {}): SessionIn => ({ session_id: id, provider: 'claude', state, project: id, since, ...more });
const L = { ...LIMITS, gapMs: 3_600_000 };
const spans = (h: History, id: string) => h.lanes.find((l) => l.id === id)!.spans.map((x) => [x.state, (x.from - T0) / MIN, x.to === undefined ? undefined : (x.to - T0) / MIN]);

test('a new session is drawn from its `since`, even from before the first look', () => {
  const h = emptyHistory(T0);
  observe(h, [s('a', 'permission', T0 - 40 * MIN)], T0);
  assert.deepEqual(spans(h, 'a'), [['permission', -40, undefined]]);
});

test('a change of state closes the stretch at the new `since`, or now when `since` is not believable', () => {
  const h = emptyHistory(T0);
  observe(h, [s('a', 'active', T0)], T0, L);
  observe(h, [s('a', 'permission', T0 + 5 * MIN)], T0 + 5 * MIN + 300, L);
  observe(h, [s('a', 'active', T0 + 2 * MIN)], T0 + 6 * MIN, L); // since before the open stretch: now
  assert.deepEqual(spans(h, 'a'), [['active', 0, 5], ['permission', 5, 6], ['active', 6, undefined]]);
});

test('looks with nothing new change nothing but the time of the last look', () => {
  const h = emptyHistory(T0);
  for (let m = 0; m <= 10; m++) observe(h, [s('a', 'active', T0)], T0 + m * MIN);
  assert.deepEqual(spans(h, 'a'), [['active', 0, undefined]]);
  assert.equal(h.at, T0 + 10 * MIN);
  assert.deepEqual(h.gaps, []);
});

test('no data from the agents plugin changes nothing (and the wait becomes a gap if long)', () => {
  const h = emptyHistory(T0);
  observe(h, [s('a', 'active', T0)], T0);
  observe(h, undefined, T0 + 30 * MIN);
  assert.equal(h.at, T0);
  observe(h, [s('a', 'active', T0)], T0 + 31 * MIN);
  assert.deepEqual(h.gaps, [[T0, T0 + 31 * MIN]]);
});

test('a gap: a state that `since` says went on through it is kept; one that changed in it starts at its `since`', () => {
  const h = emptyHistory(T0);
  observe(h, [s('a', 'active', T0), s('b', 'active', T0 - 20 * MIN)], T0);
  // An hour with no look (Kiosko stopped). a kept working; b asked for permission 10 minutes before the look.
  observe(h, [s('a', 'active', T0), s('b', 'permission', T0 + 50 * MIN)], T0 + 60 * MIN);
  assert.deepEqual(h.gaps, [[T0, T0 + 60 * MIN]]);
  assert.deepEqual(spans(h, 'a'), [['active', 0, undefined]]);
  assert.deepEqual(spans(h, 'b'), [['active', -20, 0], ['permission', 50, undefined]], 'nothing drawn in the gap');
});

test('a session that is no longer listed ended: at the look, or at the last look before a gap', () => {
  const h = emptyHistory(T0);
  observe(h, [s('a', 'active', T0), s('b', 'ready', T0)], T0);
  observe(h, [s('b', 'ready', T0)], T0 + MIN);
  const a = h.lanes.find((l) => l.id === 'a')!;
  assert.equal(a.alive, false);
  assert.equal(a.endedAt, T0 + MIN);
  assert.equal(stateNow(a), undefined);
  observe(h, [], T0 + 90 * MIN);
  const b = h.lanes.find((l) => l.id === 'b')!;
  assert.equal(b.endedAt, T0 + MIN, 'ended at the last look: the gap hides when');
  assert.deepEqual(spans(h, 'b'), [['ready', 0, 1]]);
});

test('a session back after it ended (resumed) goes on in the same lane', () => {
  const h = emptyHistory(T0);
  observe(h, [s('a', 'active', T0)], T0);
  observe(h, [], T0 + MIN);
  observe(h, [s('a', 'idle', T0 + 2 * MIN)], T0 + 2 * MIN);
  assert.deepEqual(spans(h, 'a'), [['active', 0, 1], ['idle', 2, undefined]]);
  assert.equal(h.lanes[0]!.alive, true);
});

test('an API error is a stretch of its own, seen when it is seen, with a mark', () => {
  const h = emptyHistory(T0);
  observe(h, [s('a', 'active', T0)], T0, L);
  observe(h, [s('a', 'active', T0, { apiError: 'rate_limit' })], T0 + 3 * MIN, L);
  observe(h, [s('a', 'active', T0 + 9 * MIN)], T0 + 9 * MIN, L);
  assert.deepEqual(spans(h, 'a'), [['active', 0, 3], ['error', 3, 9], ['active', 9, undefined]]);
  assert.deepEqual(h.lanes[0]!.marks, [{ kind: 'error', at: T0 + 3 * MIN }]);
});

test('marks: a PR opened while watched, a compaction at its time; a PR it already had is not news', () => {
  const h = emptyHistory(T0);
  observe(h, [s('a', 'active', T0, { pr: { number: 3 } }), s('b', 'active', T0)], T0);
  observe(h, [s('a', 'active', T0, { pr: { number: 3 }, compactAt: T0 + MIN }), s('b', 'active', T0, { pr: { number: 9 } })], T0 + 2 * MIN);
  assert.deepEqual(h.lanes.find((l) => l.id === 'a')!.marks, [{ kind: 'compact', at: T0 + MIN }]);
  assert.deepEqual(h.lanes.find((l) => l.id === 'b')!.marks, [{ kind: 'pr', at: T0 + 2 * MIN }]);
  // The same compaction again is not a second mark.
  observe(h, [s('a', 'active', T0, { compactAt: T0 + MIN })], T0 + 3 * MIN);
  assert.equal(h.lanes.find((l) => l.id === 'a')!.marks.length, 1);
});

test('today’s tokens start from the totals at the first look today; zero for a session born today', () => {
  const h = emptyHistory(T0);
  observe(h, [s('old', 'active', T0, { started: T0 - 20 * 3_600_000, tokens: 5000, cost: 2 }), s('new', 'active', T0, { started: T0 - MIN, tokens: 300, cost: 0.1 })], T0);
  const k = dayKey(T0);
  assert.deepEqual(h.lanes.find((l) => l.id === 'old')!.base?.[k], { tokens: 5000, cost: 2 });
  assert.deepEqual(h.lanes.find((l) => l.id === 'new')!.base?.[k], { tokens: 0, cost: 0 });
  // Past midnight the base of the new day is the last total of the old one.
  const next = Date.parse('2026-12-10T00:05:00');
  observe(h, [s('old', 'active', T0, { tokens: 9000, cost: 3 })], T0 + 30 * MIN);
  observe(h, [s('old', 'active', T0, { tokens: 9100, cost: 3.1 })], next);
  assert.deepEqual(h.lanes.find((l) => l.id === 'old')!.base?.[dayKey(next)], { tokens: 9000, cost: 3 });
});

test('compaction: old stretches, marks and gaps go; neighbours of one state merge; lanes and stretches stay within bounds', () => {
  const limits = { ...LIMITS, keepMs: 10 * MIN, maxLanes: 3, maxSpans: 4 };
  const h = emptyHistory(T0);
  h.gaps.push([T0 - 30 * MIN, T0 - 20 * MIN]);
  h.lanes.push({ id: 'x', provider: 'claude', project: 'x', alive: false, endedAt: T0 - 15 * MIN, spans: [{ state: 'active', from: T0 - 30 * MIN, to: T0 - 15 * MIN }], marks: [{ kind: 'pr', at: T0 - 20 * MIN }] });
  h.lanes.push({ id: 'y', provider: 'claude', project: 'y', alive: true, spans: [{ state: 'active', from: T0 - 30 * MIN, to: T0 - 5 * MIN }, { state: 'active', from: T0 - 5 * MIN }], marks: [] });
  compact(h, T0, limits);
  assert.deepEqual(h.gaps, []);
  assert.deepEqual(h.lanes.map((l) => l.id), ['y']);
  assert.deepEqual(h.lanes[0]!.spans, [{ state: 'active', from: T0 - 10 * MIN }]);
  // Many lanes and a flickering session: the live ones and the latest stay, the oldest stretches go.
  const many = emptyHistory(T0);
  for (let i = 0; i < 6; i++) observe(many, [s(`s${i}`, 'active', T0)], T0, limits);
  observe(many, [s('s5', 'active', T0)], T0 + MIN, limits);
  for (let m = 2; m < 12; m++) observe(many, [s('s5', m % 2 ? 'active' : 'permission', T0 + m * MIN)], T0 + m * MIN, limits);
  assert.ok(many.lanes.length <= 3);
  assert.ok(many.lanes.some((l) => l.id === 's5' && l.alive));
  assert.equal(many.lanes.find((l) => l.id === 's5')!.spans.length, 4);
});

test('a day of busy agents stays small', () => {
  const h = emptyHistory(T0);
  // 12 sessions changing state every 2 minutes for 24 hours, a new session every half hour.
  for (let m = 0; m < 24 * 60; m += 2) {
    const list: SessionIn[] = [];
    for (let k = 0; k < 12; k++) {
      const id = `s${k}-${Math.floor((m + k * 5) / 30)}`;
      const states = ['active', 'permission', 'active', 'ready', 'waiting'] as const;
      list.push(s(id, states[(m / 2 + k) % states.length]!, T0 + m * MIN, { tokens: m * 1000, cost: m / 100 }));
    }
    observe(h, list, T0 + m * MIN);
  }
  const size = JSON.stringify(h).length;
  assert.ok(size < 300_000, `${size} bytes`);
  assert.ok(h.lanes.length <= LIMITS.maxLanes);
});

test('the clock going back is held, not drawn backwards', () => {
  const h = emptyHistory(T0);
  observe(h, [s('a', 'active', T0)], T0 + 5 * MIN);
  observe(h, [s('a', 'permission', T0 + 2 * MIN)], T0 + MIN);
  assert.equal(h.at, T0 + 5 * MIN);
  for (const sp of h.lanes[0]!.spans) assert.ok(sp.to === undefined || sp.to >= sp.from);
});

test('only the fields needed are taken from the agents plugin: nothing of what a session says', () => {
  const list = sessionsIn({
    sessions: [
      { session_id: 'a', provider: 'claude', state: 'active', project: 'p', since: 1, detail: 'rm -rf secret', files: ['/x'], dirtyFiles: ['y'], model: 'claude-opus-4-5', tokens: 5, cost: 1, pr: { number: 2, url: 'https://x', repo: 'r' } },
      { session_id: 'm', provider: 'cal', state: 'ready', project: '', since: 1, startsAt: 5 },
      { session_id: 'bad', state: 'nope', since: 1 },
      null,
    ],
  });
  assert.deepEqual(list, [{ session_id: 'a', provider: 'claude', state: 'active', project: 'p', since: 1, model: 'claude-opus-4-5', tokens: 5, cost: 1, pr: { number: 2 } }]);
  assert.equal(sessionsIn(undefined), undefined);
  assert.equal(sessionsIn({}), undefined);
});
