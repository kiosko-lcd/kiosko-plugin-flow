import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sourceAlerts } from '@kiosko/sdk/testing';
import { demoHistory } from './demo.ts';
import { forgetHistory, historyAlerts, historySource, readHistory } from './source.ts';
import { fileOf } from './store.ts';

const MIN = 60_000;
const T0 = Date.parse('2026-12-09T09:00:00');
const KEEP = 48 * 60 * MIN;
const sessions = (state: string, since: number) => ({ sessions: [{ session_id: 'a', provider: 'claude', state, project: 'p', since, detail: 'secret text' }] });

test('the history is kept in the cache folder and taken up again after a restart, with the restart as a gap', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'flow-test-'));
  try {
    forgetHistory();
    await readHistory({ cacheDir: dir, now: T0, sessions: sessions('active', T0), keepMs: KEEP });
    await readHistory({ cacheDir: dir, now: T0 + MIN, sessions: sessions('permission', T0 + MIN), keepMs: KEEP });
    await readHistory({ cacheDir: dir, now: T0 + 2 * MIN, sessions: sessions('permission', T0 + MIN), keepMs: KEEP });
    const file = fileOf(dir);
    assert.doesNotMatch(readFileSync(file, 'utf8'), /secret/, 'nothing of what a session says');
    // Kiosko restarts (or the isolated process wakes up): the module forgets, the file remembers.
    forgetHistory();
    const h = await readHistory({ cacheDir: dir, now: T0 + 30 * MIN, sessions: sessions('active', T0 + 29 * MIN), keepMs: KEEP });
    assert.deepEqual(h.gaps, [[T0 + 2 * MIN, T0 + 30 * MIN]]);
    assert.deepEqual(h.lanes[0]!.spans.map((s) => s.state), ['active', 'permission', 'active']);
    assert.equal(h.since, T0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    forgetHistory();
  }
});

test('no history file (a reboot emptied the RAM folder) or a broken one: it starts afresh', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'flow-test-'));
  try {
    forgetHistory();
    writeFileSync(fileOf(dir), '{ not json');
    const h = await readHistory({ cacheDir: dir, now: T0, sessions: sessions('active', T0 - 5 * MIN), keepMs: KEEP });
    assert.equal(h.since, T0);
    assert.deepEqual(h.lanes[0]!.spans, [{ state: 'active', from: T0 - 5 * MIN }]);
    // A profile keeps a file of its own.
    assert.notEqual(fileOf(dir, 'work'), fileOf(dir));
  } finally {
    rmSync(dir, { recursive: true, force: true });
    forgetHistory();
  }
});

test('a cache folder that can’t be written leaves the history in memory', async () => {
  forgetHistory();
  // A file where the folder should be: mkdir fails at once with ENOTDIR. (Not a path in /proc:
  // on some kernels a recursive mkdir there gets ENOENT for ever and never returns.)
  const dir = mkdtempSync(join(tmpdir(), 'flow-test-'));
  try {
    const notADir = join(dir, 'file');
    writeFileSync(notADir, '');
    const h = await readHistory({ cacheDir: join(notADir, 'cache'), now: T0, sessions: sessions('active', T0), keepMs: KEEP });
    assert.equal(h.lanes.length, 1);
  } finally {
    forgetHistory();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('alerts: off by default; on, one per session blocked on you longer than asked', () => {
  const now = Date.parse('2026-12-09T11:42:00');
  const h = { ...demoHistory(now), demo: false };
  assert.deepEqual(historyAlerts(h, { keepMs: KEEP, waitAlertMs: 0 }, now), []);
  const alerts = historyAlerts(h, { keepMs: KEEP, waitAlertMs: 10 * MIN }, now);
  assert.deepEqual(alerts.map((a) => (a.title as Record<string, string>).es), ['shop-web te espera']);
  assert.equal(alerts[0]!.level, 'warn');
  assert.match((alerts[0]!.text as Record<string, string>).es!, /^permiso · 12 min$/);
  assert.deepEqual(sourceAlerts(historySource, { now }), [], 'the sample data raises nothing');
});
