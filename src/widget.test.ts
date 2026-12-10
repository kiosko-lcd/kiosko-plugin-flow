import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderWidget, tapWidget, widgetState } from '@kiosko/sdk/testing';
import { demoHistory, type DemoCase } from './demo.ts';
import { lanesGeometry, lanesShown, planOf, queueOf, shortModel } from './layout.ts';
import { HISTORY } from './types.ts';
import { compact, figureBoxes, laneLabel, lanesLayout, queueLayout, timeline, timelineOptions, type TimelineOptions } from './widget.ts';

const NOW = Date.parse('2026-12-09T11:42:00');
const LOCALES = ['en', 'es', 'de', 'zh-Hans', 'zh-Hant'];
const of = (which: DemoCase = 'morning') => ({ [HISTORY]: demoHistory(NOW, which) });
const all = (r: { texts: string[] }) => r.texts.join(' | ');
const opts = (o: Partial<TimelineOptions> = {}): TimelineOptions => ({ ...(timelineOptions.default as TimelineOptions), ...o });
const SIZES = [
  { w: 1920, h: 462 },
  { w: 1280, h: 308 },
  { w: 800, h: 480 },
  { w: 480, h: 320 },
  { w: 420, h: 240 },
  { w: 320, h: 240 },
  { w: 290, h: 250 },
  { w: 172, h: 320 },
  { w: 160, h: 120 },
];

test('it paints inside its box at the sizes panels have, in every language, case and theme', () => {
  for (const size of SIZES) {
    for (const locale of LOCALES) {
      for (const which of ['morning', 'nobody', 'empty', 'rebooted'] as const) {
        const r = renderWidget(timeline, { now: NOW, locale, size, sources: of(which) });
        assert.equal(r.error, undefined, `${size.w}×${size.h} ${locale} ${which}`);
        assert.equal(r.outside, 0, `${size.w}×${size.h} ${locale} ${which}: ${r.outside} px outside`);
      }
    }
  }
  for (const theme of ['paper', 'ink', 'graphite']) {
    const r = renderWidget(timeline, { now: NOW, locale: 'es', size: { w: 1920, h: 462 }, sources: of(), theme });
    assert.equal(r.outside, 0, theme);
  }
});

test('the bar: who waits for you, blocked first, the lanes and today’s figures', () => {
  const r = renderWidget(timeline, { now: NOW, locale: 'es', size: { w: 1920, h: 462 }, sources: of() });
  const t = all(r);
  assert.ok(r.texts.some((x) => /^Te esperan · 3$/i.test(x)), t);
  // The queue: shop-web (permission, 12 min) before infra (question, 4 min), then user-manual (finished 25 min ago).
  const q = r.texts.findIndex((x) => /^Te esperan/.test(x));
  const order = ['shop-web', 'infra', 'user-manual'].map((p) => r.texts.indexOf(p, q));
  assert.ok(order.every((i) => i >= 0) && order[0]! < order[1]! && order[1]! < order[2]!, t);
  for (const s of ['25 min', '12 min', '4 min', 'Trabajando', 'Bloqueada por ti', 'ahora', 'Hoy', 'Esperándote', 'Tu respuesta', 'payments-api', 'db-migration']) assert.ok(r.texts.some((x) => x.includes(s)), `${s}: ${t}`);
  assert.ok(r.texts.some((x) => /del tiempo de agente/.test(x)), t);
  assert.ok(r.texts.some((x) => /^\$\d+,\d\d$/.test(x)), `the cost: ${t}`);
});

test('nobody waiting says so; no sessions says so; after a reboot the figures say since when', () => {
  const nobody = renderWidget(timeline, { now: NOW, locale: 'es', size: { w: 1280, h: 308 }, sources: of('nobody') });
  assert.ok(nobody.texts.includes('Nadie te espera'), all(nobody));
  const empty = renderWidget(timeline, { now: NOW, locale: 'en', size: { w: 1280, h: 308 }, sources: of('empty') });
  assert.ok(empty.texts.includes('No agent sessions in these hours'), all(empty));
  assert.equal(widgetState(timeline, 'empty', { sources: of('empty') }), true);
  assert.equal(widgetState(timeline, 'empty', { sources: of() }), false);
  const rebooted = renderWidget(timeline, { now: NOW, locale: 'es', size: { w: 1280, h: 308 }, sources: of('rebooted') });
  assert.ok(rebooted.texts.some((x) => /desde 10:52/.test(x)), all(rebooted));
  assert.ok(rebooted.texts.includes('sin registro'), all(rebooted));
});

test('an ESP32 gets the queue and one figure', () => {
  const r = renderWidget(timeline, { now: NOW, locale: 'es', size: { w: 172, h: 320 }, sources: of() });
  assert.ok(r.texts.includes('user-manual'), all(r));
  assert.ok(r.texts.includes('Esperándote'), all(r));
  assert.ok(!r.texts.includes('Tu respuesta'), all(r));
  assert.ok(!r.texts.includes('ahora'), 'no lanes');
});

test('labels: the project, with its model, or nothing at all', () => {
  const none = renderWidget(timeline, { now: NOW, locale: 'en', size: { w: 1920, h: 462 }, sources: of(), options: { labels: 'none' } });
  for (const p of ['shop-web', 'payments-api', 'user-manual', 'infra', 'db-migration', 'mobile-app']) assert.ok(!none.texts.some((x) => x.includes(p)), `${p} shown: ${all(none)}`);
  assert.ok(none.texts.some((x) => /^Session \d$/.test(x)), all(none));
  const model = renderWidget(timeline, { now: NOW, locale: 'en', size: { w: 1920, h: 462 }, sources: of(), options: { labels: 'project-model' } });
  assert.ok(model.texts.includes('shop-web · opus 4.5'), all(model));
  assert.equal(shortModel('claude-sonnet-4-5-20250929'), 'sonnet 4.5');
  assert.equal(shortModel('gpt-5-codex'), 'gpt-5-codex');
  assert.equal(shortModel(undefined), '');
});

test('cost can be left out; filters leave out projects and agents', () => {
  const r = renderWidget(timeline, { now: NOW, locale: 'en', size: { w: 1920, h: 462 }, sources: of(), options: { showCost: false } });
  assert.ok(!r.texts.some((x) => x.startsWith('$')), all(r));
  const f = renderWidget(timeline, { now: NOW, locale: 'en', size: { w: 1920, h: 462 }, sources: of(), options: { agents: ['codex'] } });
  assert.ok(f.texts.includes('payments-api') && !f.texts.includes('shop-web'), all(f));
  const p = renderWidget(timeline, { now: NOW, locale: 'en', size: { w: 1920, h: 462 }, sources: of(), options: { projects: ['!shop-web'] } });
  assert.ok(!p.texts.includes('shop-web') && p.texts.includes('infra'), all(p));
});

test('finished sessions leave the queue when they don’t count', () => {
  const r = renderWidget(timeline, { now: NOW, locale: 'en', size: { w: 1920, h: 462 }, sources: of(), options: { doneCounts: 'never' } });
  assert.ok(r.texts.some((x) => /Waiting for you · 2/i.test(x)), all(r));
});

test('the queue’s rows never overlap and stay in their box, however many wait', () => {
  const h = demoHistory(NOW);
  for (const lane of h.lanes) if (lane.alive) lane.spans.push({ state: 'permission', from: NOW - 1000 });
  for (let i = 0; i < 20; i++) h.lanes.push({ id: `x${i}`, provider: 'claude', project: `p${i}`, alive: true, marks: [], spans: [{ state: 'waiting', from: NOW - i * 60_000 }] });
  for (const size of SIZES) {
    const plan = planOf({ x: 0, y: 0, ...size });
    const q = queueLayout(plan.queue, h, opts());
    q.rows.forEach((r, i) => {
      assert.ok(r.y >= plan.queue.y - 0.01 && r.y + r.h <= plan.queue.y + plan.queue.h + 0.01, `${size.w}×${size.h} row ${i}`);
      if (i) assert.ok(r.y >= q.rows[i - 1]!.y + q.rows[i - 1]!.h - 0.01, `${size.w}×${size.h} rows ${i - 1} and ${i} overlap`);
    });
    assert.equal(q.rows.length + q.hidden, q.items.length);
    const r = renderWidget(timeline, { now: NOW, locale: 'es', size, sources: { [HISTORY]: h } });
    assert.equal(r.outside, 0, `${size.w}×${size.h}`);
  }
});

test('the queue: blocked sessions first, each group the longest wait first, finished ones only when they count', () => {
  const h = demoHistory(NOW);
  assert.deepEqual(queueOf(h.lanes, true).map((w) => [w.lane.project, w.state]), [['shop-web', 'permission'], ['infra', 'waiting'], ['user-manual', 'ready']]);
  assert.deepEqual(queueOf(h.lanes, false).map((w) => w.lane.project), ['shop-web', 'infra']);
});

test('layout: wide bars get three parts, middle panels two rows, small ones the queue and a figure', () => {
  assert.equal(planOf({ x: 0, y: 0, w: 1920, h: 462 }).mode, 'wide');
  assert.equal(planOf({ x: 0, y: 0, w: 1280, h: 308 }).mode, 'wide');
  assert.equal(planOf({ x: 0, y: 0, w: 800, h: 480 }).mode, 'middle');
  assert.equal(planOf({ x: 0, y: 0, w: 320, h: 240 }).mode, 'small');
  assert.equal(planOf({ x: 0, y: 0, w: 172, h: 320 }).mode, 'small');
  for (const size of SIZES) {
    const p = planOf({ x: 0, y: 0, ...size });
    for (const b of [p.queue, p.figures, ...(p.lanes ? [p.lanes] : [])]) assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= size.w + 0.01 && b.y + b.h <= size.h + 0.01, `${size.w}×${size.h}`);
  }
  const boxes = figureBoxes({ x: 0, y: 0, w: 440, h: 400 }, 5, 16, 5);
  assert.equal(boxes.length, 5);
  assert.equal(boxes[0]!.w, 440, 'the headline across');
});

test('lanes: as many as fit, the live and the ones asking first, in the order they started; the rest as +N', () => {
  const h = demoHistory(NOW);
  const { shown, hidden } = lanesShown(h.lanes, NOW - 3 * 3_600_000, NOW, 3);
  assert.equal(hidden, h.lanes.length - 3);
  assert.deepEqual(new Set(shown.map((l) => l.project)), new Set(['user-manual', 'shop-web', 'infra']));
  const geo = lanesGeometry({ x: 0, y: 0, w: 900, h: 300 }, 30, true);
  assert.ok(geo.rowH * Math.min(30, geo.fit) <= geo.plot.h + 0.01);
  const small = lanesLayout({ x: 0, y: 0, w: 900, h: 80 }, h, opts(), NOW);
  assert.ok(small.shown.length < h.lanes.length && small.hidden > 0);
  const r = renderWidget(timeline, { now: NOW, locale: 'en', size: { w: 1280, h: 308 }, sources: of(), options: { maxLanes: 3 } });
  assert.ok(r.texts.some((x) => /^\+\d more$/.test(x)), all(r));
});

test('a tap on a lane shows its session; on it again, or elsewhere, goes back', async () => {
  const size = { w: 1280, h: 308 };
  const plan = planOf({ x: 0, y: 0, w: size.w, h: size.h });
  const { geo, shown } = lanesLayout(plan.lanes!, demoHistory(NOW), opts(), NOW);
  const i = shown.findIndex((l) => l.id === 'demo-shop');
  const point = { fx: (geo.plot.x + 20) / size.w, fy: (geo.plot.y + (i + 0.5) * geo.rowH) / size.h };
  const first = (await tapWidget(timeline, point, { size, sources: of(), now: NOW })) as { view?: { lane: string } };
  assert.equal(first.view?.lane, 'demo-shop');
  const shownView = renderWidget(timeline, { now: NOW, locale: 'en', size, sources: of(), view: first.view });
  assert.ok(shownView.texts.some((x) => /Blocked on you for 12 min/.test(x)), all(shownView));
  assert.ok(shownView.texts.includes('PR #214'), all(shownView));
  assert.ok(shownView.texts.some((x) => x.startsWith('$9.42')), all(shownView));
  const again = (await tapWidget(timeline, point, { size, sources: of(), now: NOW, view: first.view })) as { view?: unknown };
  assert.equal(again.view, null);
  // A queue row taps its session too.
  const q = queueLayout(plan.queue, demoHistory(NOW), opts());
  const row = q.rows[0]!;
  const qt = (await tapWidget(timeline, { fx: (row.x + 10) / size.w, fy: (row.y + row.h / 2) / size.h }, { size, sources: of(), now: NOW })) as { view?: { lane: string } };
  assert.equal(qt.view?.lane, 'demo-shop');
  // Nothing there: passed on.
  const none = (await tapWidget(timeline, { fx: (plan.figures.x + 5) / size.w, fy: (plan.figures.y + 5) / size.h }, { size, sources: of(), now: NOW })) as { pass?: boolean };
  assert.equal(none.pass, true);
});

test('urgent while a session is blocked on you, not for a finished one; it doesn’t take the tile by default', () => {
  assert.equal(widgetState(timeline, 'urgent', { sources: of() }), true);
  assert.equal(widgetState(timeline, 'urgent', { sources: of('nobody') }), false);
  assert.equal(timeline.takeOver, false);
});

test('numbers: compact tokens, labels per lane', () => {
  assert.equal(compact(3_120_000, 'en'), '3.1 M');
  assert.equal(compact(3_120_000, 'es'), '3,1 M');
  assert.equal(compact(45_000, 'en'), '45 k');
  const h = demoHistory(NOW);
  assert.equal(laneLabel(h.lanes[0]!, 0, opts(), (x) => (typeof x === 'string' ? x : x.en!)), 'shop-web');
});
