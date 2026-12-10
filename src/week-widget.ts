/**
 * `flow/week`: when you are the bottleneck, by weekday and hour. A grid of
 * 7 days × 24 hours (or only your working hours) over the last weeks, each
 * cell how much agent time waited for you per hour of record there (or your
 * median answer, or the agents' time working), on a one-hue scale from the
 * theme: more is always further from the card, so it reads without the hue.
 * Hours with no record are hatched, never drawn as zero. The cell of now is
 * outlined. Beside or under it, two or three things it says in words, once
 * there is a week of record; a tap on a cell shows it in numbers.
 *
 * Made from `flow/week`: the hourly summary `flow/history` keeps on disk
 * (week.ts), added up by weekday and hour.
 */
import { defineWidget, drawEmpty, t, type Box, type Graphics, type Infer, type RenderContext, type TapContext, type Workday } from '@kiosko/sdk';
import { scheduleOn } from '@kiosko/sdk';
import { demoWeek } from './demo.ts';
import { fill, L, LOCALES, langOf, nf } from './i18n.ts';
import { answersOf, binOf, insightsOf, MIN_REC, scaleMax, valueOf, waitOf, type Insight, type Metric } from './insights.ts';
import { ramp, zeroStep } from './ramp.ts';
import { median } from './stats.ts';
import { COUNT, PART, T, W, WEEKS } from './texts.ts';
import { WEEK } from './types.ts';
import { cellOf, type Cell, type WeekData } from './week.ts';
import { hatch } from './widget.ts';

/** Steps of the scale (besides zero). */
export const BINS = 5;

export const weekOptions = t.object({
  metric: t.enum(['waiting', 'response', 'work'], {
    label: L('Shows', 'Muestra', 'Zeigt', '显示', '顯示'),
    labels: {
      waiting: L('Time waiting for you', 'Tiempo esperándote', 'Zeit, die auf dich wartet', '等你的时间', '等你的時間'),
      response: L('Your median response', 'Tu respuesta mediana', 'Deine mittlere Antwortzeit', '你的响应时间中位数', '你的回應時間中位數'),
      work: L('Agent time working', 'Tiempo de agente trabajando', 'Arbeitszeit der Agenten', '智能体工作时间', '代理工作時間'),
    },
  }),
  finished: t.boolean({
    default: true,
    label: L('Finished sessions count', 'Las sesiones terminadas cuentan', 'Fertige Sitzungen zählen', '已完成的会话计入', '已完成的工作階段計入'),
    help: L(
      'A session that finished and waits for your next task counts as waiting for you in your working hours (Settings), and your answer to it as a response. Blocked ones (a permission, a question) always count.',
      'Una sesión que terminó y espera tu siguiente encargo cuenta como esperándote en tu horario (Ajustes), y tu respuesta a ella como respuesta. Las bloqueadas (un permiso, una pregunta) cuentan siempre.',
      'Eine fertige Sitzung, die auf deinen nächsten Auftrag wartet, zählt in deiner Arbeitszeit (Einstellungen) als wartend und deine Antwort darauf als Antwort. Blockierte (eine Berechtigung, eine Frage) zählen immer.',
      '已完成、等你下达新任务的会话，在你的工作时间内（设置）算作等你，你对它的回应也算作回应。被阻塞的（权限、提问）始终计入。',
      '已完成、等你下達新任務的工作階段，在你的工作時間內（設定）算作等你，你對它的回應也算作回應。被阻塞的（權限、提問）一律計入。',
    ),
  }),
  hours: t.enum(['all', 'work'], {
    label: L('Hours', 'Horas', 'Stunden', '时段', '時段'),
    labels: {
      all: L('All day, every day', 'Todo el día, todos los días', 'Ganzer Tag, jeden Tag', '全天、每天', '全天、每天'),
      work: L('My working hours', 'Mi horario laboral', 'Meine Arbeitszeit', '我的工作时间', '我的工作時間'),
    },
    help: L('Working hours and days from Settings.', 'El horario y los días de Ajustes.', 'Arbeitszeit und -tage aus den Einstellungen.', '工作时间和工作日取自设置。', '工作時間和工作日取自設定。'),
  }),
});

export type WeekOptions = Infer<typeof weekOptions>;
/** A tap's view: the cell shown in detail (weekday × 24 + hour). */
export type WeekView = { cell: number } | null | undefined;
type Ctx = RenderContext<WeekOptions, unknown>;

const weekOf = (sources: Record<string, unknown> | undefined) => sources?.[WEEK] as WeekData | undefined;

// ---------- where everything goes ----------

/** The weekdays (0 Monday … 6 Sunday) and hours shown. */
export function axesOf(o: Pick<WeekOptions, 'hours'>, workday: Workday | undefined): { days: number[]; hours: number[] } {
  const all = { days: [0, 1, 2, 3, 4, 5, 6], hours: Array.from({ length: 24 }, (_, i) => i) };
  if (o.hours !== 'work' || !workday) return all;
  // The working days, Monday first, and from the earliest start to the latest end of any of them.
  const days: number[] = [];
  let from = 24 * 60, to = 0;
  for (let d = 0; d < 7; d++) {
    const jsDay = (d + 1) % 7;
    if (!workday.days.includes(jsDay)) continue;
    // A day of that weekday, for its hours (byDay); holidays don't matter here.
    const s = scheduleOn({ ...workday, holidays: [] }, Date.UTC(2026, 0, 5 + d, 12));
    if (!s.working || s.endMin <= s.startMin) continue;
    days.push(d);
    from = Math.min(from, s.startMin);
    to = Math.max(to, s.endMin);
  }
  if (!days.length || to <= from) return all;
  const hours: number[] = [];
  for (let h = Math.floor(from / 60); h < Math.ceil(to / 60); h++) hours.push(h);
  return { days, hours };
}

export type WeekMode = 'wide' | 'stacked' | 'grid' | 'tiny';

export interface WeekPlan {
  mode: WeekMode;
  ts: number;
  head: Box;
  /** The grid with its labels. */
  grid: Box;
  /** Legend and conclusions (wide: beside; stacked: under); none on a small panel. */
  side?: Box;
  /** Hours down and days across (a tall panel). */
  tall: boolean;
}

export function weekPlan(box: Box): WeekPlan {
  const ts = Math.round(Math.max(9, Math.min(16, box.h * 0.042, box.w * 0.022)));
  if (box.w < 150 || box.h < 100) return { mode: 'tiny', ts, head: box, grid: box, tall: false };
  const headH = Math.round(ts * 1.8);
  const head = { x: box.x, y: box.y, w: box.w, h: headH };
  const body = { x: box.x, y: box.y + headH, w: box.w, h: box.h - headH };
  if (box.w >= 640 && box.w / box.h >= 2.2) {
    const sw = Math.round(Math.min(600, Math.max(240, box.w * 0.3)));
    const gap = Math.round(ts * 1.5);
    return { mode: 'wide', ts, head: { ...head, w: box.w - sw - gap }, grid: { ...body, w: body.w - sw - gap }, side: { x: box.x + box.w - sw, y: box.y, w: sw, h: box.h }, tall: false };
  }
  if (box.h >= 260 && box.w >= 300) {
    // Legend and one to three lines under the grid.
    const lines = box.h >= 420 ? 3 : box.h >= 330 ? 2 : 1;
    const sideH = Math.round(ts * (2.2 + lines * 1.5));
    return { mode: 'stacked', ts, head, grid: { ...body, h: body.h - sideH }, side: { x: box.x, y: box.y + box.h - sideH + ts * 0.4, w: box.w, h: sideH - ts * 0.4 }, tall: box.w < (body.h - sideH) * 0.9 };
  }
  return { mode: 'grid', ts, head, grid: body, tall: box.w < body.h * 0.9 };
}

export interface GridGeometry {
  /** The cells' area. */
  cells: Box;
  rows: number;
  cols: number;
  cw: number;
  ch: number;
  gap: number;
  /** Width of the row labels, height of the column labels. */
  labelW: number;
  axisH: number;
}

export function gridGeometry(box: Box, rows: number, cols: number, ts: number, labelW: number): GridGeometry {
  const axisH = Math.round(ts * 1.5);
  const cells = { x: box.x + labelW, y: box.y + axisH, w: Math.max(1, box.w - labelW), h: Math.max(1, box.h - axisH) };
  const cw = cells.w / cols, ch = cells.h / rows;
  const gap = cw >= 9 && ch >= 9 ? 2 : 1;
  return { cells, rows, cols, cw, ch, gap, labelW, axisH };
}

/** Which cell (weekday × 24 + hour) a grid position is. */
const cellAt = (tall: boolean, days: number[], hours: number[], row: number, col: number) => (tall ? days[col]! * 24 + hours[row]! : days[row]! * 24 + hours[col]!);

// ---------- words ----------

const MONDAY = Date.UTC(2026, 0, 5, 12); // a Monday
const dayNames = new Map<string, string[]>();
/** Weekday names, Monday first: `short` for the grid, `long` for the sentences. */
export function weekdays(locale: string, style: 'short' | 'long'): string[] {
  const tag = LOCALES[langOf(locale)] ?? 'en';
  const key = `${tag}|${style}`;
  let out = dayNames.get(key);
  if (!out) {
    const f = new Intl.DateTimeFormat(tag, { weekday: style, timeZone: 'UTC' });
    dayNames.set(key, (out = Array.from({ length: 7 }, (_, d) => f.format(MONDAY + d * 86_400_000))));
  }
  return out;
}

type Words = Pick<Ctx, 't' | 'fmt' | 'plural' | 'locale'>;

/** An hour on the axis: `9` on a 24-hour clock, `9 AM` on a 12-hour one. */
export function hourLabel(h: number, w: Words): string {
  if (!w.fmt.hour12) return String(h);
  const d = new Date(2026, 0, 5, h);
  return w.fmt.time(d).replace(':00', '');
}

/** A run of hours: `9–11 h`, `9–11 AM`. */
export function hoursLabel(from: number, to: number, w: Words): string {
  if (!w.fmt.hour12) return fill(w.t(W.hoursRange), { a: String(from), b: String(to % 24 === 0 && to ? 24 : to) });
  return w.fmt.range(new Date(2026, 0, 5, from), new Date(2026, 0, 5, to)).replace(/:00/g, '');
}

/** Minutes per hour: `18 min/h`, `2.5 min/h`. */
export const perHour = (v: number, w: Words) => fill(w.t(W.perHour), { v: nf(w.locale, v < 9.95 ? 1 : 0).format(v) });
/** A length in minutes: `<1 min`, `12 min`, `1 h 05`. */
export const minutes = (v: number, w: Words) => (v < 1 ? (v > 0 ? '<1 min' : '0 min') : w.fmt.duration(Math.round(v) * 60_000));

/** A conclusion in one line. */
export function insightText(i: Insight, w: Words): string {
  const days = weekdays(w.locale, 'long');
  switch (i.kind) {
    case 'peak':
      return fill(w.t(W.peak), { when: `${days[i.day]!} ${hoursLabel(i.from, i.to, w)}`, v: perHour(i.perHour, w) });
    case 'fastest':
      return fill(w.t(W.fastest), { fast: w.t(PART[i.fast]), a: minutes(i.fastMin, w), b: minutes(i.slowMin, w), slow: w.t(PART[i.slow]) });
    case 'day':
      return fill(w.t(W.day), { day: days[i.day]!, v: perHour(i.perHour, w), o: perHour(i.others, w) });
    case 'calm':
      return fill(w.t(W.calm), { v: perHour(i.perHour, w) });
    case 'more':
      return fill(w.t(W.more), { n: String(i.days), need: String(i.need) });
  }
}

const METRIC_LABEL = { waiting: W.waiting, response: W.response, work: W.work };

/** A value as the legend and the detail write it. */
const valueText = (v: number, metric: Metric, w: Words) => (metric === 'response' ? minutes(v, w) : perHour(v, w));

// ---------- drawing ----------

const font = (ctx: Ctx, size: number, o: { bold?: boolean; color?: string; align?: 'left' | 'right' | 'center'; smallCaps?: boolean; mono?: boolean } = {}) => ({
  size: Math.max(7, Math.round(size)),
  family: o.mono ? (o.bold ? ctx.theme.fonts.monoBold : ctx.theme.fonts.mono) : o.bold ? ctx.theme.fonts.sansBold : ctx.theme.fonts.sans,
  color: o.color ?? ctx.theme.colors.ink,
  ink: true,
  ...(o.align ? { align: o.align } : {}),
  ...(o.smallCaps ? { smallCaps: true } : {}),
});

function text(g: Graphics, ctx: Ctx, s: string, x: number, y: number, w: number, f: ReturnType<typeof font>): number {
  if (w < 4 || !s) return 0;
  const fitted = ctx.kit.truncate(g, s, w, f);
  if (!fitted) return 0;
  const tx = f.align === 'right' ? x + w : f.align === 'center' ? x + w / 2 : x;
  return ctx.kit.drawTracked(g, fitted, tx, y, f);
}

/** A panel of few colours (e-ink): sizes instead of shades. */
const isInk = (ctx: Ctx) => ctx.theme.id.startsWith('ink') || ctx.theme.colors.warn === ctx.theme.colors.ink;

/** The scale's colours, step 1…BINS (index 0 is for zero). */
function scaleOf(ctx: Ctx, metric: Metric): string[] {
  const c = ctx.theme.colors;
  const steps = ramp(metric === 'work' ? c.ok : c.warn, c.surface, BINS);
  return [zeroStep(c.surface, c.surfaceEdge, steps[0]!), ...steps];
}

/** One cell: its step's colour (or, on e-ink, a square of its step's size); no record, a hatch. */
function drawCell(g: Graphics, ctx: Ctx, x: number, y: number, w: number, h: number, bin: number | undefined, colors: string[]) {
  const c = ctx.theme.colors;
  if (w < 1 || h < 1) return;
  if (bin === undefined) {
    if (isInk(ctx)) {
      // On e-ink a hatch would weigh more than the data: one thin slash.
      g.strokeStyle = c.ink;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x + 1, y + h - 1);
      g.lineTo(x + w - 1, y + 1);
      g.stroke();
    } else hatch(g, x, y, w, h, withAlpha(c.inkFaint, 0.55), 'rgba(0,0,0,0)');
    return;
  }
  if (isInk(ctx)) {
    // The square's area grows with the step; zero, a dot.
    const k = bin === 0 ? 0 : Math.sqrt(bin / BINS);
    const s = Math.max(2, Math.min(w, h) * k);
    g.fillStyle = c.ink;
    g.fillRect(Math.round(x + (w - s) / 2), Math.round(y + (h - s) / 2), Math.round(s), Math.round(s));
    return;
  }
  g.fillStyle = colors[bin]!;
  g.fillRect(x, y, w, h);
}

function withAlpha(color: string, a: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) return color;
  const n = parseInt(m[1]!, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function outline(g: Graphics, x: number, y: number, w: number, h: number, color: string, lw: number) {
  g.strokeStyle = color;
  g.lineWidth = lw;
  g.strokeRect(x + lw / 2, y + lw / 2, Math.max(1, w - lw), Math.max(1, h - lw));
}

/** A text's width at `size`, guessed: wide enough for the short labels of the grid (CJK a full em, the rest about half). */
const guess = (s: string, size: number) => [...s].reduce((w, ch) => w + (ch.charCodeAt(0) > 0x2e80 ? size : size * 0.68), 0);

/** Everything the grid needs to be painted and tapped: shared by render and tap. */
export function gridLayout(ctx: Pick<Ctx, 'box' | 'options' | 'workday' | 'locale' | 'fmt' | 't' | 'plural'>) {
  const plan = weekPlan(ctx.box);
  const { days, hours } = axesOf(ctx.options, ctx.workday);
  const rows = plan.tall ? hours.length : days.length;
  const cols = plan.tall ? days.length : hours.length;
  const rowNames = plan.tall ? hours.map((h) => hourLabel(h, ctx)) : days.map((d) => weekdays(ctx.locale, 'short')[d]!);
  const size = plan.ts * 0.85;
  // Measured by a fair guess, not on a canvas: a tap has none, and it must find the cells where render put them.
  const labelW = Math.ceil(Math.max(...rowNames.map((s) => guess(s, size))) + plan.ts * 0.6);
  const geo = gridGeometry(plan.grid, rows, cols, plan.ts, labelW);
  return { plan, days, hours, geo, rowNames };
}

export function render(g: Graphics, ctx: Ctx) {
  const { theme, t } = ctx;
  const c = theme.colors;
  const o = ctx.options;
  const week = weekOf(ctx.sources);
  const measure = (s: string, size: number) => ctx.kit.measureTracked(g, s, font(ctx, size));
  const { plan, days, hours, geo, rowNames } = gridLayout(ctx);
  const ts = plan.ts;
  if (plan.mode === 'tiny' || geo.cw < 3 || geo.ch < 3) {
    // As big as fits on one line.
    const msg = t(W.tooSmall);
    const f = font(ctx, 10, { color: c.inkDim });
    const size = Math.max(7, Math.min(16, ctx.kit.fitSize(g, msg, ctx.box.w, { ...f, size: 16 }, 7)));
    text(g, ctx, msg, ctx.box.x, ctx.box.y + ctx.box.h / 2 + size * 0.36, ctx.box.w, font(ctx, size, { color: c.inkDim }));
    return;
  }
  if (!week || !week.cells.some((x) => x.rec >= MIN_REC)) {
    drawEmpty(g, { ...ctx, box: { x: ctx.box.x, y: ctx.box.y + ctx.box.h * 0.35, w: ctx.box.w, h: Math.min(ctx.box.h * 0.3, 40) } }, t(W.noRecordYet));
    return;
  }
  const metric = o.metric as Metric;
  const values = week.cells.map((x) => valueOf(x, metric, o.finished));
  // A floor to the scale: a first week of a few quiet minutes isn't painted as if they were the worst.
  const max = Math.max(scaleMax(values, week.cells.map((x) => x.rec)), metric === 'response' ? 2 : 5);
  const colors = scaleOf(ctx, metric);
  const view = ctx.view as WeekView;
  const selected = view && Number.isInteger(view.cell) && view.cell >= 0 && view.cell < 168 ? view.cell : undefined;

  // The head: what it shows, over how long, since when.
  const head = `${t(METRIC_LABEL[metric])} · ${ctx.plural(week.weeks, WEEKS)}`;
  const since = week.first !== undefined && week.first > week.from + 86_400_000 ? fill(t(W.sinceDay), { d: dateLabel(week.first, ctx.locale) }) : '';
  const hf = font(ctx, ts * 0.9, { color: c.inkDim, bold: true, smallCaps: true });
  const sinceW = since ? Math.min(plan.head.w * 0.4, measure(since, ts * 0.85) + ts) : 0;
  text(g, ctx, head, plan.head.x, plan.head.y + ts * 1.15, plan.head.w - sinceW, hf);
  if (since) text(g, ctx, since, plan.head.x + plan.head.w - sinceW, plan.head.y + ts * 1.15, sinceW, font(ctx, ts * 0.85, { color: c.inkDim, align: 'right' }));

  // Row labels.
  const lf = font(ctx, ts * 0.85, { color: c.inkDim });
  rowNames.forEach((name, r) => {
    const y = geo.cells.y + (r + 0.5) * geo.ch;
    if (geo.ch >= lf.size * 0.8 || r % Math.ceil((lf.size * 1.1) / geo.ch) === 0) text(g, ctx, name, plan.grid.x, y + lf.size * 0.36, geo.labelW - ts * 0.25, lf);
  });
  // Column labels, as many as fit.
  const colNames = plan.tall ? days.map((d) => weekdays(ctx.locale, 'short')[d]!) : hours.map((h) => hourLabel(h, ctx));
  const widest = Math.max(...colNames.map((s) => measure(s, ts * 0.85)));
  const step = [1, 2, 3, 4, 6, 8, 12].find((s) => s * geo.cw >= widest + ts * 0.5) ?? 24;
  colNames.forEach((name, i) => {
    const value = plan.tall ? i : hours[i]!;
    if (value % step && !(plan.tall && step === 1)) return;
    const x = geo.cells.x + i * geo.cw;
    text(g, ctx, name, x, geo.cells.y - ts * 0.45, Math.max(geo.cw * step, widest + 2), lf);
  });

  // The cells.
  const nowCell = cellOf(ctx.now);
  let nowBox: [number, number, number, number] | undefined;
  let selBox: [number, number, number, number] | undefined;
  for (let r = 0; r < geo.rows; r++) {
    for (let k = 0; k < geo.cols; k++) {
      const idx = cellAt(plan.tall, days, hours, r, k);
      const x = Math.round(geo.cells.x + k * geo.cw), y = Math.round(geo.cells.y + r * geo.ch);
      const w = Math.round(geo.cells.x + (k + 1) * geo.cw) - x - geo.gap, h = Math.round(geo.cells.y + (r + 1) * geo.ch) - y - geo.gap;
      const cell = week.cells[idx]!;
      const v = values[idx];
      const bin = cell.rec < MIN_REC ? undefined : v === undefined ? 0 : binOf(v, max, BINS);
      drawCell(g, ctx, x, y, w, h, bin, colors);
      if (idx === nowCell) nowBox = [x, y, w, h];
      if (idx === selected) selBox = [x, y, w, h];
    }
  }
  const lw = Math.max(1.5, Math.min(3, Math.min(geo.cw, geo.ch) * 0.12));
  if (nowBox) outline(g, ...nowBox, c.ink, lw);
  if (selBox) outline(g, ...selBox, c.accent === c.ink ? c.ink : c.accent, lw + 1);

  if (selected !== undefined) {
    // Beside the grid on a bar; over it where there is no room beside.
    if (plan.mode === 'wide' && plan.side) drawDetail(g, ctx, plan.side, week, selected, metric, false);
    else drawDetail(g, ctx, ctx.box, week, selected, metric, true);
    return;
  }
  if (!plan.side) return;
  const legendH = plan.mode === 'wide' ? drawLegend(g, ctx, plan.side, metric, max, colors, ts) : drawLegendRow(g, ctx, plan.side, metric, max, colors, ts);
  // The conclusions, a line each.
  const lines = insightsOf(week, o.finished).map((i) => insightText(i, ctx));
  const sf = font(ctx, ts * 0.92);
  let y = plan.side.y + legendH + sf.size * (plan.mode === 'wide' ? 1.8 : 1.25);
  for (const line of lines) {
    if (y > plan.side.y + plan.side.h) break;
    g.fillStyle = c.warn;
    g.fillRect(plan.side.x, Math.round(y - sf.size * 0.62), Math.max(3, Math.round(sf.size * 0.22)), Math.round(sf.size * 0.7));
    text(g, ctx, line, plan.side.x + sf.size * 0.6, y, plan.side.w - sf.size * 0.6, sf);
    y += sf.size * (plan.mode === 'wide' ? 1.75 : 1.5);
  }
}

/** `3 Nov`, `3. Nov.`, `11月3日`. */
function dateLabel(t: number, locale: string): string {
  return new Intl.DateTimeFormat(LOCALES[langOf(locale)] ?? 'en', { day: 'numeric', month: 'short' }).format(t);
}

/** The scale: zero, its steps from the lowest to `max`, *no record* and *now*. Returns the height used. */
function drawLegend(g: Graphics, ctx: Ctx, box: Box, metric: Metric, max: number, colors: string[], ts: number): number {
  const c = ctx.theme.colors;
  const size = ts * 0.85;
  const sw = Math.max(10, Math.min(34, box.w / 12));
  const sh = Math.round(size * 1.2);
  const f = font(ctx, size, { color: c.inkDim });
  let x = box.x;
  const y = box.y + ts * 0.4;
  // Zero (or, for answers, none), then the steps, with the ends written.
  const zero = metric === 'response' ? ctx.t(W.noAnswers) : '0';
  drawCell(g, ctx, x, y, sw, sh, 0, colors);
  x += sw + size * 0.4;
  x += text(g, ctx, zero, x, y + sh * 0.8, box.w - (x - box.x), f) + size * 1.1;
  const start = x;
  for (let b = 1; b <= BINS && x + sw <= box.x + box.w; b++) {
    drawCell(g, ctx, x, y, sw - 2, sh, b, colors);
    x += sw;
  }
  const lo = valueText(max / BINS, metric, ctx);
  const hi = valueText(max, metric, ctx);
  const y2 = y + sh + size * 1.2;
  text(g, ctx, `≤ ${lo}`, start, y2, sw * 2.5, f);
  text(g, ctx, hi, start, y2, Math.min(box.x + box.w, start + sw * BINS) - start, { ...f, align: 'right' });
  // No record, and now.
  let x2 = box.x;
  const y3 = y2 + size * 0.7;
  drawCell(g, ctx, x2, y3, sw, sh, undefined, colors);
  x2 += sw + size * 0.4;
  x2 += text(g, ctx, ctx.t(T.noRecord), x2, y3 + sh * 0.8, box.w - (x2 - box.x), f) + size * 1.1;
  if (x2 + sw < box.x + box.w) {
    outline(g, x2, y3, sw, sh, c.ink, 2);
    text(g, ctx, ctx.t(T.now), x2 + sw + size * 0.4, y3 + sh * 0.8, box.x + box.w - x2 - sw - size * 0.4, f);
  }
  return y3 + sh - box.y;
}

/** The scale on one line, for a panel with little room under the grid: zero, the steps up to `max`, no record, now. */
function drawLegendRow(g: Graphics, ctx: Ctx, box: Box, metric: Metric, max: number, colors: string[], ts: number): number {
  const c = ctx.theme.colors;
  const size = ts * 0.85;
  const sw = Math.round(Math.max(8, Math.min(24, box.w / 24)));
  const sh = Math.round(size * 1.1);
  const f = font(ctx, size, { color: c.inkDim });
  const y = box.y;
  const base = y + sh * 0.85;
  const end = box.x + box.w;
  let x = box.x;
  drawCell(g, ctx, x, y, sw, sh, 0, colors);
  x += sw + size * 0.35;
  x += text(g, ctx, metric === 'response' ? ctx.t(W.noAnswers) : '0', x, base, end - x, f) + size * 0.8;
  for (let b = 1; b <= BINS && x + sw <= end; b++) {
    drawCell(g, ctx, x, y, sw - 2, sh, b, colors);
    x += sw;
  }
  x += size * 0.35;
  x += text(g, ctx, valueText(max, metric, ctx), x, base, end - x, f) + size * 1.2;
  if (x + sw * 2 < end) {
    drawCell(g, ctx, x, y, sw, sh, undefined, colors);
    x += sw + size * 0.35;
    x += text(g, ctx, ctx.t(T.noRecord), x, base, end - x, f) + size * 1.2;
  }
  if (x + sw * 2 < end) {
    outline(g, x, y, sw, sh, c.ink, 2);
    text(g, ctx, ctx.t(T.now), x + sw + size * 0.35, base, end - x - sw - size * 0.35, f);
  }
  return sh;
}

/** A cell in numbers: its hour, its record, the time waiting for you (blocked and finished), your answers, the time working. */
function drawDetail(g: Graphics, ctx: Ctx, box: Box, week: WeekData, idx: number, metric: Metric, cover: boolean) {
  const { theme, t } = ctx;
  const c = theme.colors;
  const o = ctx.options;
  const cell: Cell = week.cells[idx]!;
  if (cover) {
    g.fillStyle = c.surface;
    g.fillRect(box.x, box.y, box.w, box.h);
  }
  const ts = Math.max(9, Math.min(17, box.w * 0.06, box.h * 0.075));
  const day = weekdays(ctx.locale, 'long')[Math.floor(idx / 24)]!;
  const hour = idx % 24;
  let y = box.y + ts * 1.3;
  text(g, ctx, `${day} ${hoursLabel(hour, hour + 1, ctx)}`, box.x, y, box.w, font(ctx, ts * 1.2, { bold: true }));
  y += ts * 1.7;
  // Each figure on its line, what it is made of dimmer under it; the metric shown first.
  const lines: [string, boolean][] = [];
  if (cell.rec < MIN_REC) lines.push([t(T.noRecord), true]);
  else {
    lines.push([fill(t(W.record), { d: minutes(cell.rec / 60, ctx), w: String(cell.weeks), n: String(week.weeks) }), true]);
    const wait = (waitOf(cell, o.finished) / cell.rec) * 60;
    const waiting: [string, boolean][] = [
      [`${t(T.waiting)}: ${perHour(wait, ctx)}`, false],
      [fill(t(W.split), { b: perHour((cell.blk / cell.rec) * 60, ctx), f: perHour(((o.finished ? cell.doneW : 0) / cell.rec) * 60, ctx) }), true],
    ];
    const answers = answersOf(cell, o.finished);
    const response: [string, boolean][] = answers.length
      ? [[`${t(T.response)}: ${minutes(median(answers) / 60, ctx)}`, false], [ctx.plural(answers.length, COUNT.answers!), true]]
      : [[`${t(T.response)}: ${t(W.noAnswers)}`, false]];
    const work: [string, boolean][] = [[`${t(T.work)}: ${perHour((cell.work / cell.rec) * 60, ctx)}`, false]];
    const order = metric === 'work' ? [work, waiting, response] : metric === 'response' ? [response, waiting, work] : [waiting, response, work];
    for (const part of order) lines.push(...part);
  }
  const lf = font(ctx, ts, { color: c.ink });
  const step = Math.min(ts * 1.45, (box.y + box.h - y + ts) / Math.max(1, lines.length));
  for (const [l, dim] of lines) {
    if (y > box.y + box.h - ts * 0.2) break;
    text(g, ctx, l, box.x, y, box.w, dim ? { ...lf, size: Math.max(7, Math.round(ts * 0.88)), color: c.inkDim } : lf);
    y += Math.max(ts * 1.15, step);
  }
}

// ---------- taps ----------

/** Which cell a point falls on, if any. */
export function hitCell(ctx: Parameters<typeof gridLayout>[0], x: number, y: number): number | undefined {
  const { plan, days, hours, geo } = gridLayout(ctx);
  if (plan.mode === 'tiny') return undefined;
  const col = Math.floor((x - geo.cells.x) / geo.cw), row = Math.floor((y - geo.cells.y) / geo.ch);
  if (col < 0 || row < 0 || col >= geo.cols || row >= geo.rows) return undefined;
  return cellAt(plan.tall, days, hours, row, col);
}


export async function tap(ctx: TapContext<WeekOptions, unknown, WeekView>): Promise<{ view: WeekView | null } | { pass: true }> {
  const week = weekOf(ctx.sources);
  if (!week) return { pass: true };
  const idx = hitCell(ctx, ctx.event.x, ctx.event.y);
  if (idx === undefined || idx === ctx.view?.cell) return ctx.view ? { view: null } : { pass: true };
  return { view: { cell: idx } };
}

export const week = defineWidget({
  id: 'week',
  name: L('Agents’ week', 'Semana de los agentes', 'Woche der Agenten', '智能体的一周', '代理的一週'),
  description: L(
    'When you are the bottleneck, by weekday and hour over the last weeks: a heat map of the agent time waiting for you (or your median response, or the time working), with the hours of no record marked, and what it says in words, once there is a week of record. A tap on a cell shows it in numbers.',
    'Cuándo eres tú el cuello de botella, por día de la semana y hora en las últimas semanas: un mapa de calor del tiempo de agente esperándote (o tu respuesta mediana, o el tiempo trabajando), con las horas sin registro marcadas, y lo que dice en palabras cuando hay una semana de registro. Al tocar una celda, sus cifras.',
    'Wann du der Engpass bist, nach Wochentag und Stunde über die letzten Wochen: eine Heatmap der Agentenzeit, die auf dich wartet (oder deiner mittleren Antwortzeit oder der Arbeitszeit), Stunden ohne Aufzeichnung markiert, und was sie in Worten sagt, sobald eine Woche aufgezeichnet ist. Ein Tipp auf eine Zelle zeigt ihre Zahlen.',
    '按星期和小时看过去几周你何时成为瓶颈：智能体等你的时间热力图（或你的响应时间中位数、工作时间），无记录的时段会标出；记录满一周后用文字给出结论。点按单元格查看数字。',
    '按星期和小時看過去幾週你何時成為瓶頸：代理等你的時間熱力圖（或你的回應時間中位數、工作時間），無紀錄的時段會標出；紀錄滿一週後用文字給出結論。點按儲存格查看數字。',
  ),
  icon: 'calendar-days',
  category: 'agents',
  tags: ['productivity', 'heatmap'],
  size: { min: { w: 160, h: 120 }, preferred: { w: 1280, h: 308 } },
  sources: [WEEK],
  options: weekOptions,
  // The cell of now moves on the hour, a cell's colour as the hour fills: a repaint a minute is plenty.
  redraw: 'minute',
  viewMs: 60_000,
  render,
  tap,
  empty: ({ sources }) => {
    const w = weekOf(sources);
    return !!w && !w.cells.some((x) => x.rec >= MIN_REC);
  },
  demo: ({ now }) => ({ sources: { [WEEK]: demoWeek(now, 5 * 7) } }),
});
