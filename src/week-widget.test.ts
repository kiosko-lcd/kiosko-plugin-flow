import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBaseContext, DEFAULT_WORKDAY, THEMES } from '@kiosko/sdk';
import { renderWidget, tapWidget, widgetState } from '@kiosko/sdk/testing';
import { demoWeek } from './demo.ts';
import { binOf, insightsOf, nice, scaleMax, valueOf } from './insights.ts';
import { lightness, ramp, zeroStep } from './ramp.ts';
import { WEEK } from './types.ts';
import { axesOf, gridLayout, week, weekOptions, weekPlan, type WeekOptions } from './week-widget.ts';
import type { Cell, WeekData } from './week.ts';

const NOW = Date.parse('2026-12-09T11:42:00');
const LOCALES = ['en', 'es', 'de', 'zh-Hans', 'zh-Hant'];
type Case = 'weeks' | 'young' | 'empty';
/** Five weeks of sample data; two days; or a summary with nothing recorded yet. */
const of = (which: Case = 'weeks') => ({ [WEEK]: demoWeek(NOW, which === 'young' ? 2 : which === 'empty' ? 0 : 35) });
const all = (r: { texts: string[] }) => r.texts.join(' | ');
const opts = (o: Partial<WeekOptions> = {}): WeekOptions => ({ ...(weekOptions.default as WeekOptions), ...o });
const SIZES = [
  { w: 1920, h: 462 },
  { w: 1280, h: 308 },
  { w: 800, h: 480 },
  { w: 480, h: 320 },
  { w: 320, h: 240 },
  { w: 290, h: 250 },
  { w: 172, h: 320 },
  { w: 160, h: 120 },
  { w: 120, h: 90 },
];

test('it paints inside its box at the sizes panels have, in every language, case, metric and theme', () => {
  for (const size of SIZES) {
    for (const locale of LOCALES) {
      for (const which of ['weeks', 'young', 'empty'] as const) {
        for (const metric of size.w === 1920 || size.w === 172 || size.w === 800 ? (['waiting', 'response', 'work'] as const) : (['waiting'] as const)) {
          const r = renderWidget(week, { now: NOW, locale, size, sources: of(which), options: { metric } });
          assert.equal(r.error, undefined, `${size.w}×${size.h} ${locale} ${which} ${metric}`);
          assert.equal(r.outside, 0, `${size.w}×${size.h} ${locale} ${which} ${metric}: ${r.outside} px outside`);
        }
      }
    }
  }
  for (const theme of THEMES.map((t) => t.id)) {
    const r = renderWidget(week, { now: NOW, locale: 'es', size: { w: 1920, h: 462 }, sources: of(), theme });
    assert.equal(r.outside, 0, theme);
  }
});

test('the bar: what it shows over how many weeks, days and hours, the scale, no record, now, and what it says', () => {
  const r = renderWidget(week, { now: NOW, locale: 'es', size: { w: 1920, h: 462 }, sources: of() });
  const t = all(r);
  assert.ok(r.texts.some((x) => /^Tiempo de agente esperándote, por hora · últimas 4 semanas$/.test(x)), t);
  for (const s of ['lun', 'mar', 'dom', '0', '9', '23', 'sin registro', 'ahora', '0']) assert.ok(r.texts.includes(s), `${s}: ${t}`);
  assert.ok(r.texts.some((x) => /^Lo que más te espera: martes 9–11 h · \d+ min\/h$/.test(x)), t);
  assert.ok(r.texts.some((x) => /^Respondes antes por la tarde: \d min \(\d min por la mañana\)$/.test(x)), t);
  const en = renderWidget(week, { now: NOW, locale: 'en', size: { w: 1920, h: 462 }, sources: of(), timeFormat: '12h' } as never);
  assert.ok(en.texts.some((x) => /^Waits for you most: Tuesday 9–11 AM/.test(x)), all(en));
});

test('two days of record: no conclusions yet, it says how many days there are', () => {
  const r = renderWidget(week, { now: NOW, locale: 'es', size: { w: 1280, h: 308 }, sources: of('young') });
  assert.ok(r.texts.some((x) => /^Conclusiones tras una semana de registro: 2 de 7 días$/.test(x)), all(r));
  assert.ok(!r.texts.some((x) => /más te espera/.test(x)), all(r));
});

test('no record at all, or too small: it says so', () => {
  const empty = renderWidget(week, { now: NOW, locale: 'es', size: { w: 1280, h: 308 }, sources: of('empty') });
  assert.ok(empty.texts.includes('Aún sin registro: el mapa se llena hora a hora'), all(empty));
  assert.equal(widgetState(week, 'empty', { sources: of('empty') }), true);
  assert.equal(widgetState(week, 'empty', { sources: of() }), false);
  const tiny = renderWidget(week, { now: NOW, locale: 'es', size: { w: 120, h: 90 }, sources: of() });
  assert.ok(tiny.texts.includes('Demasiado pequeño para la semana'), all(tiny));
});

test('working hours only: the working days and hours of Settings', () => {
  assert.deepEqual(axesOf({ hours: 'work' }, DEFAULT_WORKDAY), { days: [0, 1, 2, 3, 4], hours: [9, 10, 11, 12, 13, 14, 15, 16] });
  assert.deepEqual(axesOf({ hours: 'work' }, { ...DEFAULT_WORKDAY, days: [1, 2, 3, 4, 5, 6], byDay: { '5': { end: '19:30' } } }).hours.at(-1), 19);
  assert.equal(axesOf({ hours: 'all' }, DEFAULT_WORKDAY).hours.length, 24);
  const r = renderWidget(week, { now: NOW, locale: 'en', size: { w: 1280, h: 308 }, sources: of(), options: { hours: 'work' } });
  assert.ok(!r.texts.includes('Sun') && r.texts.includes('Fri') && !r.texts.includes('23'), all(r));
});

test('layout: beside on a bar, under on a middle panel, the grid alone on a small one, hours down on a tall one', () => {
  assert.equal(weekPlan({ x: 0, y: 0, w: 1920, h: 462 }).mode, 'wide');
  assert.equal(weekPlan({ x: 0, y: 0, w: 800, h: 480 }).mode, 'stacked');
  assert.equal(weekPlan({ x: 0, y: 0, w: 320, h: 240 }).mode, 'grid');
  assert.equal(weekPlan({ x: 0, y: 0, w: 172, h: 320 }).tall, true);
  assert.equal(weekPlan({ x: 0, y: 0, w: 120, h: 90 }).mode, 'tiny');
});

const ctxOf = (size: { w: number; h: number }, o: Partial<WeekOptions> = {}) => ({ ...createBaseContext({ now: NOW, locale: 'en' }), box: { x: 0, y: 0, ...size }, options: opts(o) });

test('a tap on a cell shows it in numbers; on it again, or outside the grid, goes back', async () => {
  for (const size of [{ w: 1920, h: 462 }, { w: 800, h: 480 }, { w: 172, h: 320 }]) {
    const { geo, plan } = gridLayout(ctxOf(size));
    // Tuesday 9:00: row 1, column 9 (hours down on a tall panel: row 9, column 1).
    const [row, col] = plan.tall ? [9, 1] : [1, 9];
    const point = { fx: (geo.cells.x + (col + 0.5) * geo.cw) / size.w, fy: (geo.cells.y + (row + 0.5) * geo.ch) / size.h };
    const first = (await tapWidget(week, point, { size, sources: of(), now: NOW })) as { view?: { cell: number } };
    assert.equal(first.view?.cell, 1 * 24 + 9, `${size.w}×${size.h}`);
    const shown = renderWidget(week, { now: NOW, locale: 'es', size, sources: of(), view: first.view });
    assert.ok(shown.texts.some((x) => /^martes 9–10 h$/.test(x)), all(shown));
    assert.ok(shown.texts.some((x) => /^Registro: 4 h 00 en 4 de 4 semanas$/.test(x)), all(shown));
    assert.ok(shown.texts.some((x) => /^Esperándote: \d+ min\/h$/.test(x)), all(shown));
    assert.ok(shown.texts.some((x) => /^Tu respuesta: \d+ min$/.test(x)), all(shown));
    const again = (await tapWidget(week, point, { size, sources: of(), now: NOW, view: first.view })) as { view?: unknown };
    assert.equal(again.view, null);
  }
  const outside = (await tapWidget(week, { fx: 0.01, fy: 0.01 }, { size: { w: 1920, h: 462 }, sources: of(), now: NOW })) as { pass?: boolean };
  assert.equal(outside.pass, true);
});

test('the scale: one hue, each step further from the card, in light and dark themes', () => {
  for (const t of THEMES.filter((x) => !x.id.startsWith('ink'))) {
    for (const color of [t.colors.warn, t.colors.ok]) {
      const steps = ramp(color, t.colors.surface, 5).map(lightness);
      const card = lightness(t.colors.surface);
      const dist = steps.map((l) => Math.abs(l - card));
      for (let i = 1; i < dist.length; i++) assert.ok(dist[i]! - dist[i - 1]! >= 0.06, `${t.id} ${color}: ${steps.map((x) => x.toFixed(2))}`);
      assert.ok(dist[0]! >= 0.06, `${t.id}: the first step stands off the card`);
      const zero = Math.abs(lightness(zeroStep(t.colors.surface, t.colors.surfaceEdge, ramp(color, t.colors.surface, 5)[0]!)) - card);
      assert.ok(zero > 0.005 && zero < dist[0]!, `${t.id}: zero between the card and the first step (${zero.toFixed(3)})`);
    }
  }
  assert.deepEqual([nice(7.3), nice(13), nice(0.4), nice(0), nice(41)], [8, 15, 1, 1, 50]);
  assert.deepEqual([0, 0.1, 8, 8.1, 40, 99].map((v) => binOf(v, 40, 5)), [0, 1, 1, 2, 5, 5]);
});

const cell = (o: Partial<Cell>): Cell => ({ rec: 3600, work: 0, blk: 0, done: 0, doneW: 0, rb: [], rd: [], weeks: 1, ...o });

test('a cell’s value: waiting per hour of record, the median answer, none without a record', () => {
  assert.equal(valueOf(cell({ rec: 1800, blk: 300, doneW: 300 }), 'waiting', true), 20);
  assert.equal(valueOf(cell({ rec: 1800, blk: 300, doneW: 300 }), 'waiting', false), 10);
  assert.equal(valueOf(cell({ rb: [60, 600, 120], rd: [6000] }), 'response', false), 2);
  assert.equal(valueOf(cell({ rb: [60, 600, 120], rd: [6000] }), 'response', true), 6);
  assert.equal(valueOf(cell({}), 'response', true), undefined);
  assert.equal(valueOf(cell({ rec: 30, blk: 30 }), 'waiting', true), undefined, 'half a minute is no record');
  assert.equal(scaleMax([undefined, 3, 7.4], [0, 3600, 3600]), 8);
  assert.equal(scaleMax([90, 5], [60, 3600]), 5, 'a cell with a minute of record doesn’t set the scale');
});

const weekOfCells = (cells: Cell[], days = 10): WeekData => ({ weeks: 2, from: 0, days, cells });

test('the conclusions: none with few days; the peak, the faster part of the day, the day apart, or calm', () => {
  assert.deepEqual(insightsOf(weekOfCells([], 3), true), [{ kind: 'more', days: 3, need: 7 }]);
  assert.deepEqual(insightsOf(undefined, true), [{ kind: 'more', days: 0, need: 7 }]);
  const demo = insightsOf(demoWeek(NOW, 35), true);
  assert.deepEqual(demo.map((i) => i.kind), ['peak', 'fastest']);
  assert.deepEqual(demo[0] && demo[0].kind === 'peak' && [demo[0].day, demo[0].from, demo[0].to], [1, 9, 11]);
  // A Monday that waits three times as much as the rest, nothing at one hour.
  const cells = Array.from({ length: 168 }, (_, i) => cell({ blk: Math.floor(i / 24) === 0 ? 600 : 180, rb: [] }));
  const mondays = insightsOf(weekOfCells(cells), true);
  assert.ok(mondays.some((i) => i.kind === 'day' && i.day === 0), JSON.stringify(mondays));
  // Hardly anything waits.
  const calm = insightsOf(weekOfCells(Array.from({ length: 168 }, () => cell({ blk: 30 }))), true);
  assert.deepEqual(calm.map((i) => i.kind), ['calm']);
  // Answers: too few in a part of the day say nothing.
  const few = Array.from({ length: 168 }, (_, i) => cell({ rb: i === 9 ? [600, 600, 600, 600] : i === 15 ? [60, 60, 60, 60, 60] : [] }));
  assert.ok(!insightsOf(weekOfCells(few), true).some((i) => i.kind === 'fastest'));
});
