// The week's hourly summary: added up by local clock hour, across midnight,
// weeks and changes of the clocks, kept on disk across restarts and reboots
// without counting anything twice, within its bounds. In Madrid's time zone,
// whatever the machine's, for the changes of the clocks.
process.env.TZ = 'Europe/Madrid';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_WORKDAY } from '@kiosko/sdk';
import { emptyHistory, observe } from './history.ts';
import { forgetHistory, flushWeeks, readHistory, readWeek } from './source.ts';
import { liveFileOf, loadWeek, weekFileOf } from './store.ts';
import type { History, SessionIn } from './types.ts';
import { aggregate, cellOf, emptyWeek, fold, hourStart, liveJson, measure, nextHour, parseWeek, prune, weekJson, WEEK_LIMITS, type Bucket, type WeekStore } from './week.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const at = (s: string) => Date.parse(s); // local time (Madrid)

/** A history made by hand: one lane, its stretches, a record from `since`. */
function history(since: number, now: number, spans: History['lanes'][number]['spans'], gaps: [number, number][] = []): History {
  return { v: 1, since, at: now, gaps, lanes: [{ id: 'a', provider: 'claude', project: 'p', spans, marks: [], alive: true }] };
}

test('an hour adds up its working, blocked and finished time, and the answers in it', () => {
  const t0 = at('2026-12-08T10:00:00');
  const h = history(t0 - HOUR, t0 + HOUR, [
    { state: 'active', from: t0 - 20 * MIN, to: t0 + 40 * MIN },
    { state: 'permission', from: t0 + 40 * MIN, to: t0 + 50 * MIN },
    { state: 'active', from: t0 + 50 * MIN, to: t0 + 55 * MIN },
    { state: 'ready', from: t0 + 55 * MIN },
  ]);
  const b = measure(h, t0, t0 + HOUR, DEFAULT_WORKDAY);
  assert.equal(b.rec, 3600);
  assert.equal(b.work, 45 * 60);
  assert.equal(b.blk, 10 * 60);
  assert.equal(b.done, 5 * 60);
  assert.equal(b.doneW, 5 * 60, 'Tuesday 10:55: working hours');
  assert.deepEqual(b.rb, [600]);
  assert.deepEqual(b.rd, []);
});

test('only what has a record counts: before the record started and gaps are left out', () => {
  const t0 = at('2026-12-08T10:00:00');
  const h = history(t0 + 15 * MIN, t0 + HOUR, [{ state: 'permission', from: t0 - HOUR }], [[t0 + 30 * MIN, t0 + 40 * MIN]]);
  const b = measure(h, t0, t0 + HOUR);
  assert.equal(b.rec, 35 * 60);
  assert.equal(b.blk, 35 * 60, 'the blocked stretch, only within the record');
});

test('a finished session counts as waiting for you only in working hours; its answer, the working-hours part of the wait', () => {
  const eve = at('2026-12-08T16:30:00');
  const h = history(eve - HOUR, at('2026-12-09T09:30:00'), [
    { state: 'ready', from: eve, to: at('2026-12-09T09:20:00') },
    { state: 'active', from: at('2026-12-09T09:20:00') },
  ]);
  const b5 = measure(h, at('2026-12-08T16:00:00'), at('2026-12-08T17:00:00'), DEFAULT_WORKDAY);
  assert.equal(b5.done, 30 * 60);
  assert.equal(b5.doneW, 30 * 60);
  const b20 = measure(h, at('2026-12-08T20:00:00'), at('2026-12-08T21:00:00'), DEFAULT_WORKDAY);
  assert.equal(b20.done, 3600);
  assert.equal(b20.doneW, 0, 'the evening is not your time');
  const b9 = measure(h, at('2026-12-09T09:00:00'), at('2026-12-09T10:00:00'), DEFAULT_WORKDAY);
  assert.deepEqual(b9.rd, [50 * 60], '16:30–17:00 and 09:00–09:20');
});

test('folding closes the hours gone by, once, and keeps the hour going on apart', () => {
  const since = at('2026-12-08T09:30:00');
  const h = history(since, at('2026-12-08T12:05:00'), [{ state: 'active', from: since }]);
  const w = emptyWeek();
  assert.equal(fold(w, h), true);
  assert.deepEqual([...w.buckets.keys()], [at('2026-12-08T09:00:00'), at('2026-12-08T10:00:00'), at('2026-12-08T11:00:00')]);
  assert.equal(w.buckets.get(at('2026-12-08T09:00:00'))!.rec, 30 * 60);
  assert.equal(w.upTo, at('2026-12-08T12:00:00'));
  assert.equal(w.live!.rec, 5 * 60);
  h.at = at('2026-12-08T12:30:00');
  assert.equal(fold(w, h), false, 'no hour closed');
  assert.equal(w.live!.rec, 30 * 60);
  assert.equal(w.buckets.size, 3);
});

test('across midnight and across the week: each part in its own weekday’s cell', () => {
  const sun = at('2026-12-13T23:30:00'); // a Sunday
  const h = history(sun - HOUR, at('2026-12-14T01:00:00'), [{ state: 'waiting', from: sun }]);
  const w = emptyWeek();
  fold(w, h);
  const week = aggregate(w, h.at, 1);
  assert.equal(cellOf(sun), 6 * 24 + 23);
  assert.equal(week.cells[6 * 24 + 23]!.blk, 30 * 60);
  assert.equal(week.cells[0]!.blk, 3600, 'Monday 00:00');
  assert.equal(week.cells[6 * 24 + 22]!.rec, 30 * 60, 'the record started at 22:30');
});

test('the clocks go back: the hour 2:00 comes twice, both in its cell; they go forward: there is no 2:00', () => {
  // 25 October 2026, Madrid: 03:00 CEST → 02:00 CET.
  const start = at('2026-10-25T01:00:00');
  const hours = [start];
  while (hours.length < 5) hours.push(nextHour(hours.at(-1)!));
  assert.deepEqual(hours.map((t) => new Date(t).getHours()), [1, 2, 2, 3, 4]);
  assert.deepEqual(hours.map((t, i) => (i ? (t - hours[i - 1]!) / HOUR : 0)), [0, 1, 1, 1, 1]);
  const h = history(start, start + 5 * HOUR, [{ state: 'permission', from: start }]);
  const w = emptyWeek();
  fold(w, h);
  assert.equal(w.buckets.size, 5);
  const week = aggregate(w, h.at, 1);
  assert.equal(week.cells[6 * 24 + 2]!.rec, 7200, 'two hours of record in Sunday 2:00');
  assert.equal(week.cells[6 * 24 + 2]!.weeks, 1, 'one week, though');
  // 29 March 2026: 02:00 CET → 03:00 CEST.
  const spring = at('2026-03-29T01:00:00');
  assert.equal(new Date(nextHour(spring)).getHours(), 3);
  const h2 = history(spring, spring + 3 * HOUR, [{ state: 'active', from: spring }]);
  const w2 = emptyWeek();
  fold(w2, h2);
  assert.deepEqual([...w2.buckets.values()].map((b) => new Date(b.t).getHours()), [1, 3, 4]);
  assert.ok([...w2.buckets.values()].every((b) => b.rec === 3600));
});

test('a half-hour time zone: hours start on its own clock', () => {
  const was = process.env.TZ;
  process.env.TZ = 'Asia/Kolkata';
  try {
    const t = Date.parse('2026-12-08T10:17:00+05:30');
    assert.equal(hourStart(t), Date.parse('2026-12-08T10:00:00+05:30'));
  } finally {
    process.env.TZ = was;
  }
});

/** A session working from `from`, as the agents plugin would give it. */
const working = (from: number): SessionIn[] => [{ session_id: 'a', provider: 'claude', state: 'active', project: 'p', since: from }];

test('Kiosko restarts mid-hour (the history in RAM survives): taken up from what was written, nothing twice', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'flow-week-'));
  try {
    const file = weekFileOf(dir);
    const t0 = at('2026-12-08T10:00:00');
    const h = emptyHistory(t0);
    for (let m = 0; m <= 20; m++) observe(h, working(t0), t0 + m * MIN);
    const w = emptyWeek();
    fold(w, h);
    writeFileSync(liveFileOf(file), liveJson(w.live!));
    // Restart: the summary comes back from disk; the history goes on.
    const back = (await loadWeek(file))!;
    assert.equal(back.buckets.get(t0)!.to, t0 + 20 * MIN);
    observe(h, working(t0), t0 + 21 * MIN);
    for (let m = 22; m <= 65; m++) observe(h, working(t0), t0 + m * MIN);
    fold(back, h);
    const b = back.buckets.get(t0)!;
    assert.equal(b.rec, 3600, 'the whole hour once');
    assert.equal(b.work, 3600);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a reboot mid-hour (the history in RAM is gone): what was written stays, the time down is no record', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'flow-week-'));
  try {
    const file = weekFileOf(dir);
    const t0 = at('2026-12-08T10:00:00');
    const h = emptyHistory(t0);
    for (let m = 0; m <= 20; m++) observe(h, working(t0), t0 + m * MIN);
    const w = emptyWeek();
    fold(w, h);
    writeFileSync(file, weekJson(w));
    writeFileSync(liveFileOf(file), liveJson(w.live!));
    // Up again at 10:50 with an empty history.
    const back = (await loadWeek(file))!;
    const h2 = emptyHistory(t0 + 50 * MIN);
    observe(h2, working(t0 + 50 * MIN), t0 + 50 * MIN);
    for (let m = 51; m <= 65; m++) observe(h2, working(t0 + 50 * MIN), t0 + m * MIN);
    fold(back, h2);
    const b = back.buckets.get(t0)!;
    assert.equal(b.rec, 30 * 60, '20 min before, 10 after');
    assert.equal(b.work, 30 * 60);
    assert.equal(back.live!.rec, 5 * 60);
    // An hour written as closed is never taken from the live file again.
    writeFileSync(file, weekJson(back));
    const again = (await loadWeek(file))!;
    assert.equal(again.buckets.get(t0)!.rec, 30 * 60);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a broken summary is set aside and the weeks start afresh; bad rows are left out', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'flow-week-'));
  try {
    const file = weekFileOf(dir);
    writeFileSync(file, '{ "v": 1, "upTo": 12, "hours": [ broken');
    assert.equal(await loadWeek(file), undefined);
    assert.ok(existsSync(`${file}.broken`));
    assert.equal(await loadWeek(join(dir, 'none.json')), undefined);
    const t = at('2026-12-08T10:00:00');
    const w = parseWeek(JSON.stringify({ v: 1, upTo: t + HOUR, hours: [[t, t + HOUR, 3600, 1, 2, 3, 3, [5], []], [t + HOUR, t, 1, 1, 1, 1, 1, [], []], ['x'], [t + 2 * HOUR, t + 3 * HOUR, -5, 0, 0, 0, 0, [], []]] }))!;
    assert.deepEqual([...w.buckets.keys()], [t]);
    assert.equal(parseWeek(JSON.stringify({ v: 2, upTo: 0, hours: [] })), undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('bounds: eight weeks, a few answers an hour, a file of some tens of kilobytes', () => {
  const now = at('2026-12-08T10:30:00');
  const w: WeekStore = emptyWeek();
  const samples = Array.from({ length: 40 }, (_, i) => 60 + i);
  for (let t = hourStart(now - 10 * 7 * 24 * HOUR); t < hourStart(now); t = nextHour(t)) {
    const b: Bucket = { t, to: nextHour(t), rec: 3600, work: 3000, blk: 400, done: 200, doneW: 200, rb: samples, rd: samples };
    w.buckets.set(t, b);
  }
  prune(w, now);
  assert.ok(w.buckets.size <= WEEK_LIMITS.weeks * 168 + 1, String(w.buckets.size));
  assert.ok(Math.min(...w.buckets.keys()) >= hourStart(now) - 8 * 7 * 24 * HOUR);
  const back = parseWeek(weekJson(w))!;
  assert.ok([...back.buckets.values()].every((b) => b.rb.length <= WEEK_LIMITS.samples && b.rd.length <= WEEK_LIMITS.samples));
  // Without the extra answers (a real hour has a few at most): the size of eight full weeks.
  for (const b of w.buckets.values()) b.rb = b.rd = [65, 130];
  const size = Buffer.byteLength(weekJson(w));
  assert.ok(size < 120_000, `${size} bytes`);
  const week = aggregate(w, now, 4);
  assert.equal(week.weeks, 4);
  assert.ok(week.cells.every((c) => c.weeks <= 5));
  assert.ok(week.cells.every((c) => c.rb.length <= 48));
});

test('the weeks shown: the days with a record, since when', () => {
  const now = at('2026-12-09T11:30:00');
  const w = emptyWeek();
  const days = [at('2026-12-07T09:00:00'), at('2026-12-08T09:00:00')];
  for (const d of days) for (let i = 0; i < 3; i++) w.buckets.set(d + i * HOUR, { t: d + i * HOUR, to: d + (i + 1) * HOUR, rec: 3600, work: 0, blk: 600, done: 0, doneW: 0, rb: [], rd: [] });
  // Short of an hour: not a day.
  w.buckets.set(at('2026-12-06T09:00:00'), { t: at('2026-12-06T09:00:00'), to: at('2026-12-06T10:00:00'), rec: 1200, work: 0, blk: 0, done: 0, doneW: 0, rb: [], rd: [] });
  const week = aggregate(w, now, 4);
  assert.equal(week.days, 2);
  assert.equal(week.first, at('2026-12-06T09:00:00'));
  assert.equal(week.cells[0 * 24 + 9]!.blk, 600);
  assert.equal(aggregate(w, now, 99).weeks, 8);
});

test('the source keeps the summary on disk: closed hours when an hour closes, the hour going on every ten minutes and on the way out', async () => {
  const cache = mkdtempSync(join(tmpdir(), 'flow-cache-'));
  const data = mkdtempSync(join(tmpdir(), 'flow-data-'));
  try {
    forgetHistory();
    const t0 = at('2026-12-08T10:50:00');
    const look = (m: number) => readHistory({ cacheDir: cache, dataDir: data, now: t0 + m * MIN, sessions: { sessions: working(t0) }, keepMs: 48 * HOUR, workday: DEFAULT_WORKDAY });
    await look(0);
    const file = weekFileOf(data);
    assert.ok(!existsSync(liveFileOf(file)), 'nothing recorded yet');
    await look(1);
    assert.ok(!existsSync(file), 'no hour closed yet');
    assert.ok(existsSync(liveFileOf(file)), 'the hour going on, at once the first time');
    for (let m = 2; m <= 12; m++) await look(m);
    assert.ok(existsSync(file), 'the hour closed at 11:00');
    const closed = JSON.parse(readFileSync(file, 'utf8')) as { hours: unknown[][] };
    assert.equal(closed.hours.length, 1);
    assert.equal(closed.hours[0]![2], 600, '10:50–11:00');
    const mtime = statSync(liveFileOf(file)).mtimeMs;
    await look(13);
    assert.equal(statSync(liveFileOf(file)).mtimeMs, mtime, 'not every look');
    await look(24);
    flushWeeks();
    const live = JSON.parse(readFileSync(liveFileOf(file), 'utf8')) as { hour: number[] };
    assert.equal(live.hour[1], t0 + 24 * MIN, 'as far as it got');
    // flow/week: the cells, from the summary in memory, in whole minutes.
    const week = await readWeek({ dataDir: data, now: t0 + 24 * MIN, weeks: 4 });
    const tue10 = week.cells[1 * 24 + 10]!;
    assert.equal(tue10.rec, 600);
    assert.equal(week.cells[1 * 24 + 11]!.rec % 60, 0, 'whole minutes');
    assert.equal((await readWeek({ dataDir: data, now: t0 + 24 * MIN + 20_000, weeks: 4 })).cells[1 * 24 + 11]!.rec, week.cells[1 * 24 + 11]!.rec, 'the same within the minute: no repaint');
    // After a restart of the process, before the history looks: what is on disk.
    forgetHistory();
    const cold = await readWeek({ dataDir: data, now: t0 + 30 * MIN, weeks: 4 });
    assert.equal(cold.cells[1 * 24 + 10]!.rec, 600);
  } finally {
    rmSync(cache, { recursive: true, force: true });
    rmSync(data, { recursive: true, force: true });
    forgetHistory();
  }
});
