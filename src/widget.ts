/**
 * `flow/timeline`: your agents, seen for productivity. On the left, who is
 * waiting for you now, the longest first; in the middle, a lane per session
 * over the last hours, each stretch by what it meant for you (working,
 * blocked on you, finished and waiting for your next task, idle); on the
 * right, today's figures: how much agent time went waiting for you, your
 * response time, how many worked at once, what it cost.
 *
 * Colour never alone: working is a thin bar, blocked on you a full one,
 * finished a hatched one, idle a hairline, so the lanes read on an e-ink
 * panel and for colour-blind eyes (amber and green are close for them).
 * Amber is what waits for you, as in the agents, cats and office widgets.
 */
import { execFile } from 'node:child_process';
import { defineWidget, drawEmpty, t, type Box, type Graphics, type Infer, type RenderContext, type TapContext } from '@kiosko/sdk';
import { demoHistory } from './demo.ts';
import { dayStart } from './history.ts';
import { fill, L, nf } from './i18n.ts';
import { lanesGeometry, lanesShown, passes, planOf, queueOf, shortModel, type LaneFilter, type LanesGeometry, type Waiting } from './layout.ts';
import { computeStats, type DoneCounts, type Stats } from './stats.ts';
import { ASK, BAND_LABEL, BAND_SHORT, COUNT, T } from './texts.ts';
import { bandOf, BANDS, HISTORY, type Band, type History, type Lane } from './types.ts';

const HOUR = 3_600_000;

export const FIGURES = ['waiting', 'work', 'response', 'parallel', 'cost'] as const;
export type Figure = (typeof FIGURES)[number];

const FIGURE_LABELS: Record<Figure, ReturnType<typeof L>> = {
  waiting: L('Time waiting for you', 'Tiempo esperándote', 'Zeit, die auf dich wartet', '等你的时间', '等你的時間'),
  work: L('Agent time working', 'Tiempo de agente trabajando', 'Arbeitszeit der Agenten', '智能体工作时间', '代理工作時間'),
  response: L('Your response time', 'Tu tiempo de respuesta', 'Deine Antwortzeit', '你的响应时间', '你的回應時間'),
  parallel: L('Sessions at once', 'Sesiones a la vez', 'Sitzungen gleichzeitig', '同时进行的会话', '同時進行的工作階段'),
  cost: L('Cost and tokens', 'Coste y tokens', 'Kosten und Tokens', '费用和 token', '費用和 token'),
};

export const timelineOptions = t.object({
  hours: t.integer({
    default: 3,
    min: 1,
    max: 8,
    unit: 'h',
    label: L('Hours shown', 'Horas que se ven', 'Angezeigte Stunden', '显示的小时数', '顯示的小時數'),
  }),
  period: t.enum(['today', 'window'], {
    label: L('Figures of', 'Cifras de', 'Zahlen für', '统计范围', '統計範圍'),
    labels: { today: L('Today', 'Hoy', 'Heute', '今天', '今天'), window: L('The hours shown', 'Las horas que se ven', 'Die angezeigten Stunden', '显示的时段', '顯示的時段') },
  }),
  doneCounts: t.enum(['work-hours', 'always', 'never'], {
    label: L('A finished session waits for you', 'Una sesión terminada te espera', 'Eine fertige Sitzung wartet auf dich', '已完成的会话算作等你', '已完成的工作階段算作等你'),
    help: L(
      'Blocked ones (a permission prompt, a question) always count. A finished one waiting for your next task: during your working hours (Settings), always, or never.',
      'Las bloqueadas (un permiso, una pregunta) siempre cuentan. Una terminada que espera tu siguiente encargo: en tu horario (Ajustes), siempre o nunca.',
      'Blockierte (eine Berechtigungsabfrage, eine Frage) zählen immer. Eine fertige, die auf deinen nächsten Auftrag wartet: in deiner Arbeitszeit (Einstellungen), immer oder nie.',
      '被阻塞的会话（权限请求、提问）始终计入。已完成、等你下达新任务的会话：在你的工作时间内（设置）、始终或从不计入。',
      '被阻塞的工作階段（權限請求、提問）一律計入。已完成、等你下達新任務的工作階段：在你的工作時間內（設定）、一律或從不計入。',
    ),
    labels: {
      'work-hours': L('In my working hours', 'En mi horario', 'In meiner Arbeitszeit', '在我的工作时间内', '在我的工作時間內'),
      always: L('Always', 'Siempre', 'Immer', '始终', '一律'),
      never: L('Never', 'Nunca', 'Nie', '从不', '從不'),
    },
  }),
  labels: t.enum(['project', 'project-model', 'none'], {
    label: L('Lane labels', 'Etiquetas de los carriles', 'Spurbeschriftung', '泳道标签', '泳道標籤'),
    help: L('None: numbers only, for a panel others see.', 'Nada: solo números, para un panel que ven otros.', 'Keine: nur Nummern, für ein Panel, das andere sehen.', '无：只显示编号，适合他人可见的面板。', '無：只顯示編號，適合他人可見的面板。'),
    labels: {
      project: L('Project', 'Proyecto', 'Projekt', '项目', '專案'),
      'project-model': L('Project and model', 'Proyecto y modelo', 'Projekt und Modell', '项目和模型', '專案和模型'),
      none: L('None', 'Nada', 'Keine', '无', '無'),
    },
  }),
  showCost: t.boolean({ default: true, label: L('Show cost', 'Mostrar el coste', 'Kosten zeigen', '显示费用', '顯示費用'), help: L('Dollars at API list prices, as the agents plugin counts them; not what a subscription costs.', 'Dólares a precio de lista de la API, como los cuenta el plugin de agentes; no lo que cuesta una suscripción.', 'Dollar zu API-Listenpreisen, wie das Agenten-Plugin sie zählt; nicht, was ein Abo kostet.', '按 API 标价计算的美元，由智能体插件统计；不是订阅费用。', '按 API 牌價計算的美元，由代理外掛統計；不是訂閱費用。') }),
  figures: t.list(t.enum(FIGURES, { labels: FIGURE_LABELS }), {
    default: [...FIGURES],
    max: FIGURES.length,
    label: L('Figures', 'Cifras', 'Zahlen', '统计数字', '統計數字'),
    help: L('Which, in this order, as many as fit. Empty: all.', 'Cuáles, en este orden, tantas como quepan. Vacío: todas.', 'Welche, in dieser Reihenfolge, so viele wie passen. Leer: alle.', '显示哪些、按此顺序，放得下多少显示多少。留空：全部。', '顯示哪些、依此順序，放得下多少顯示多少。留空：全部。'),
  }),
  projects: t.filter({ label: L('Projects', 'Proyectos', 'Projekte', '项目', '專案'), help: L('Their names or folders. Empty: all.', 'Sus nombres o carpetas. Vacío: todos.', 'Namen oder Ordner. Leer: alle.', '名称或文件夹。留空：全部。', '名稱或資料夾。留空：全部。') }),
  agents: t.filter({ label: L('Agents', 'Agentes', 'Agenten', '智能体', '代理'), help: L('claude, codex, agy, gemini… Empty: all.', 'claude, codex, agy, gemini… Vacío: todos.', 'claude, codex, agy, gemini … Leer: alle.', 'claude、codex、agy、gemini…… 留空：全部。', 'claude、codex、agy、gemini…… 留空：全部。') }),
  maxLanes: t.integer({ default: 0, min: 0, max: 30, label: L('Lanes at most', 'Carriles como mucho', 'Höchstens Spuren', '最多泳道数', '最多泳道數'), help: L('0: as many as fit; the rest, as +N.', '0: tantos como quepan; el resto, como +N.', '0: so viele wie passen; der Rest als +N.', '0：放得下多少显示多少；其余显示为 +N。', '0：放得下多少顯示多少；其餘顯示為 +N。') }),
});

export type TimelineOptions = Infer<typeof timelineOptions>;
/** A tap's view: the session shown in detail, and its branch when git said it. */
export type View = { lane: string; branch?: string } | null | undefined;
type Ctx = RenderContext<TimelineOptions, unknown>;

export const historyOf = (sources: Record<string, unknown> | undefined) => sources?.[HISTORY] as History | undefined;

const filterOf = (o: TimelineOptions): LaneFilter => ({ projects: o.projects ?? [], agents: o.agents ?? [] });
const lanesOf = (h: History | undefined, o: TimelineOptions) => (h?.lanes ?? []).filter((l) => passes(l, filterOf(o)));
const includeDone = (o: TimelineOptions) => o.doneCounts !== 'never';

/** The figures' stretch: today, or the hours shown. */
const periodOf = (o: TimelineOptions, now: number): [number, number] => (o.period === 'window' ? [now - o.hours * HOUR, now] : [dayStart(now), now]);

export function statsOf(h: History, o: TimelineOptions, now: number, workday: Ctx['workday'] | undefined, from?: number, to?: number): Stats {
  const [a, b] = from !== undefined && to !== undefined ? [from, to] : periodOf(o, now);
  return computeStats(lanesOf(h, o), h.gaps, h.since, a, b, now, { doneCounts: o.doneCounts as DoneCounts, ...(workday ? { workday } : {}) });
}

/** Yesterday up to this time, when the record covers all of it. */
function yesterdayOf(h: History, o: TimelineOptions, now: number, workday: Ctx['workday']): Stats | undefined {
  if (o.period !== 'today') return undefined;
  const from = dayStart(dayStart(now) - 1);
  if (h.since > from) return undefined;
  return statsOf(h, o, now, workday, from, from + (now - dayStart(now)));
}

const figuresOf = (o: TimelineOptions): Figure[] => {
  const list = (o.figures?.length ? o.figures : FIGURES).filter((f, i, a) => a.indexOf(f) === i) as Figure[];
  return o.showCost ? list : list.filter((f) => f !== 'cost');
};

/** A lane's label, as the options say. */
export function laneLabel(lane: Lane, i: number, o: TimelineOptions, t: Ctx['t']): string {
  if (o.labels === 'none') return fill(t(T.sessionN), { n: String(i + 1) });
  const name = lane.project || lane.provider;
  const model = shortModel(lane.model);
  return o.labels === 'project-model' && model ? `${name} · ${model}` : name;
}

// ---------- drawing ----------

const font = (ctx: Ctx, size: number, o: { bold?: boolean; mono?: boolean; color?: string; align?: 'left' | 'right' | 'center'; smallCaps?: boolean; tracking?: number } = {}) => ({
  size: Math.max(7, Math.round(size)),
  family: o.mono ? (o.bold ? ctx.theme.fonts.monoBold : ctx.theme.fonts.mono) : o.bold ? ctx.theme.fonts.sansBold : ctx.theme.fonts.sans,
  color: o.color ?? ctx.theme.colors.ink,
  ink: true,
  ...(o.align ? { align: o.align } : {}),
  ...(o.smallCaps ? { smallCaps: true } : {}),
  ...(o.tracking ? { tracking: o.tracking } : {}),
});

function text(g: Graphics, ctx: Ctx, s: string, x: number, y: number, w: number, f: ReturnType<typeof font>): number {
  if (w < 4 || !s) return 0;
  const fitted = ctx.kit.truncate(g, s, w, f);
  if (!fitted) return 0;
  const tx = f.align === 'right' ? x + w : f.align === 'center' ? x + w / 2 : x;
  return ctx.kit.drawTracked(g, fitted, tx, y, f);
}

/** Diagonal stripes in `color` over a rectangle, on a wash of it: "finished, waiting for your next task". */
function hatch(g: Graphics, x: number, y: number, w: number, h: number, color: string, wash: string) {
  if (w <= 0 || h <= 0) return;
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.fillStyle = wash;
  g.fillRect(x, y, w, h);
  g.strokeStyle = color;
  g.lineWidth = Math.max(1, Math.min(2, h / 8));
  const step = Math.max(4, Math.min(8, h / 2.2));
  g.beginPath();
  for (let i = x - h; i < x + w; i += step) {
    g.moveTo(i, y + h);
    g.lineTo(i + h, y);
  }
  g.stroke();
  g.restore();
}

/** `color` at `a` opacity, for `#RRGGBB` theme colours. */
function alpha(color: string, a: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) return color;
  const n = parseInt(m[1]!, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** The mark of a band, in a box of height h: what the lanes, the legend and the queue share. */
function bandMark(g: Graphics, ctx: Ctx, band: Band, x: number, yMid: number, w: number, h: number) {
  const c = ctx.theme.colors;
  if (w <= 0) return;
  if (band === 'work') {
    const bh = Math.max(2, Math.round(h * 0.42));
    g.fillStyle = c.ok;
    g.fillRect(x, Math.round(yMid - bh / 2), w, bh);
  } else if (band === 'blocked') {
    const bh = Math.max(3, Math.round(h * 0.86));
    g.fillStyle = c.warn;
    g.fillRect(x, Math.round(yMid - bh / 2), w, bh);
  } else if (band === 'done') {
    const bh = Math.max(3, Math.round(h * 0.86));
    hatch(g, x, Math.round(yMid - bh / 2), w, bh, c.warn, alpha(c.warn, 0.22));
  } else {
    g.fillStyle = c.inkFaint;
    g.fillRect(x, Math.round(yMid) - 0.5, w, 1);
  }
}

// ---------- the lanes ----------

interface LanesDrawn {
  geo: LanesGeometry;
  shown: Lane[];
  hidden: number;
}

/** The lanes' layout for a box: shared by render and tap. */
export function lanesLayout(box: Box, h: History | undefined, o: TimelineOptions, now: number): LanesDrawn {
  const from = now - o.hours * HOUR;
  const lanes = lanesOf(h, o);
  const geoAll = lanesGeometry(box, lanes.length, o.labels !== 'none' || true);
  const cap = o.maxLanes > 0 ? Math.min(o.maxLanes, geoAll.fit) : geoAll.fit;
  const { shown, hidden } = lanesShown(lanes, from, now, cap);
  const geo = lanesGeometry(box, shown.length, true);
  return { geo, shown, hidden };
}

const rowY = (geo: LanesGeometry, i: number) => geo.plot.y + i * geo.rowH;

function drawLanes(g: Graphics, ctx: Ctx, box: Box, h: History, view: View) {
  const { theme, now, t, fmt } = ctx;
  const c = theme.colors;
  const o = ctx.options;
  const { geo, shown, hidden } = lanesLayout(box, h, o, now);
  const from = now - o.hours * HOUR;
  const span = now - from;
  const xOf = (time: number) => geo.plot.x + ((Math.max(from, Math.min(now, time)) - from) / span) * geo.plot.w;
  const ts = geo.text;

  // Legend: the four bands, and the marks.
  drawLegend(g, ctx, geo.legend, ts);

  // Hour lines and labels.
  const step = o.hours <= 2 ? HOUR / 2 : o.hours <= 5 ? HOUR : 2 * HOUR;
  const first = Math.ceil(from / step) * step;
  for (let tk = first; tk < now - step * 0.15; tk += step) {
    const d = new Date(tk);
    const x = Math.round(xOf(tk)) + 0.5;
    g.fillStyle = c.surfaceEdge;
    g.fillRect(x, geo.plot.y, 1, geo.plot.h);
    const label = d.getMinutes() ? fmt.time(tk) : fmt.time(tk, { ampm: true });
    const f = font(ctx, ts * 0.85, { color: c.inkDim, align: 'center', mono: true });
    const w = ctx.kit.measureTracked(g, label, f);
    if (x - w / 2 >= geo.axis.x && x + w / 2 <= xOf(now) - ts * 2.2) ctx.kit.drawTracked(g, label, x, geo.axis.y + ts * 1.15, f);
  }

  // No record: before the record starts and in its gaps.
  const holes: [number, number][] = [...(h.since > from ? [[from, h.since] as [number, number]] : []), ...h.gaps.filter(([a, b]) => b > from && a < now)];
  for (const [a, b] of holes) {
    const x0 = xOf(a), x1 = xOf(b);
    if (x1 - x0 < 1) continue;
    hatch(g, x0, geo.plot.y, x1 - x0, geo.plot.h, alpha(c.inkFaint, 0.32), 'rgba(0,0,0,0)');
  }
  const firstHole = holes.find(([a, b]) => xOf(b) - xOf(a) > ts * 6);
  if (firstHole) text(g, ctx, t(T.noRecord), xOf(firstHole[0]) + 3, geo.plot.y + ts, xOf(firstHole[1]) - xOf(firstHole[0]) - 6, font(ctx, ts * 0.8, { color: c.inkDim }));

  if (!shown.length) {
    drawEmpty(g, { ...ctx, box: { x: geo.plot.x, y: geo.plot.y + geo.plot.h / 2 - ts, w: geo.plot.w, h: ts * 3 } }, t(T.noSessions));
  }

  shown.forEach((lane, i) => {
    const y = rowY(geo, i);
    const mid = y + geo.rowH / 2;
    const selected = view?.lane === lane.id;
    if (selected) {
      g.fillStyle = alpha(c.ink, 0.08);
      g.fillRect(geo.labels.x, y, geo.plot.x + geo.plot.w - geo.labels.x, geo.rowH);
    }
    // Label: the project, dim once the session ended.
    const lf = font(ctx, Math.min(ts, geo.rowH * 0.62), { color: lane.alive ? c.ink : c.inkDim, bold: selected });
    text(g, ctx, laneLabel(lane, i, o, t), geo.labels.x, mid + lf.size * 0.36, geo.labels.w, lf);
    // Stretches, with a 2 px gap of the surface between neighbours.
    const markH = Math.min(geo.rowH * 0.9, 26);
    for (const s of lane.spans) {
      const end = s.to ?? (lane.alive ? now : (lane.endedAt ?? now));
      if (end <= from) continue;
      let x0 = xOf(s.from), x1 = xOf(end);
      if (x1 - x0 > 3) {
        x0 += 1;
        x1 -= 1;
      }
      bandMark(g, ctx, bandOf(s.state), x0, mid, Math.max(1, x1 - x0), markH);
    }
    // Marks: PR (a diamond above), error (a cross), compaction (a tick below).
    const r = Math.max(2.5, Math.min(5, geo.rowH * 0.16));
    for (const m of lane.marks) {
      if (m.at < from || m.at > now) continue;
      const x = xOf(m.at);
      if (m.kind === 'pr') {
        g.fillStyle = c.ink;
        g.beginPath();
        g.moveTo(x, mid - markH / 2 - r * 2);
        g.lineTo(x + r, mid - markH / 2 - r);
        g.lineTo(x, mid - markH / 2);
        g.lineTo(x - r, mid - markH / 2 - r);
        g.closePath();
        g.fill();
      } else if (m.kind === 'error') {
        g.strokeStyle = c.alert;
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(x - r, mid - r);
        g.lineTo(x + r, mid + r);
        g.moveTo(x + r, mid - r);
        g.lineTo(x - r, mid + r);
        g.stroke();
      } else {
        g.fillStyle = c.inkDim;
        g.fillRect(Math.round(x) - 1, mid + markH / 2 - r * 0.5, 2, r * 1.6);
      }
    }
  });

  // Now: a line at the right edge.
  const xn = Math.round(xOf(now));
  g.fillStyle = c.ink;
  g.fillRect(xn - 1, geo.plot.y - ts * 0.2, 2, geo.plot.h + ts * 0.4);
  const nf_ = font(ctx, ts * 0.85, { color: c.ink, bold: true, align: 'right' });
  ctx.kit.drawTracked(g, t(T.now), Math.min(box.x + box.w, xn + ts * 1.2), geo.axis.y + ts * 1.15, nf_);

  if (hidden > 0) text(g, ctx, ctx.plural(hidden, COUNT.more!), geo.labels.x, geo.axis.y + ts * 1.15, geo.labels.w, font(ctx, ts * 0.85, { color: c.inkDim }));
}

function drawLegend(g: Graphics, ctx: Ctx, box: Box, ts: number) {
  const c = ctx.theme.colors;
  const size = ts * 0.85;
  const sw = Math.round(size * 1.5);
  const items = BANDS.map((b) => ({ b, long: ctx.t(BAND_LABEL[b]), short: ctx.t(BAND_SHORT[b]) }));
  const f = font(ctx, size, { color: c.inkDim });
  const widthOf = (key: 'long' | 'short') => items.reduce((w, it) => w + sw + size * 0.5 + ctx.kit.measureTracked(g, it[key], f) + size * 1.4, 0);
  const key: 'long' | 'short' = widthOf('long') <= box.w ? 'long' : 'short';
  let x = box.x;
  const y = box.y + box.h * 0.5;
  for (const it of items) {
    const label = it[key];
    const lw = ctx.kit.measureTracked(g, label, f);
    if (x + sw + size * 0.5 + lw > box.x + box.w) break;
    bandMark(g, ctx, it.b, x, y - size * 0.3, sw, size * 1.1);
    ctx.kit.drawTracked(g, label, x + sw + size * 0.5, y + size * 0.1, f);
    x += sw + size * 0.5 + lw + size * 1.4;
  }
}

// ---------- the queue ----------

interface QueueRows {
  title: Box;
  rows: Box[];
  hidden: number;
  items: Waiting[];
  rowH: number;
}

export function queueLayout(box: Box, h: History | undefined, o: TimelineOptions): QueueRows {
  const items = queueOf(lanesOf(h, o), includeDone(o));
  const ts = Math.max(9, Math.min(16, box.h * 0.08, box.w * 0.07));
  const titleH = Math.round(ts * 1.9);
  const body = { x: box.x, y: box.y + titleH, w: box.w, h: Math.max(0, box.h - titleH) };
  const first = Math.min(body.h, Math.max(ts * 3.6, Math.min(body.h * 0.42, ts * 5.4)));
  const other = Math.max(ts * 2.1, Math.min(ts * 3, (body.h - first) / Math.max(1, items.length - 1)));
  const rows: Box[] = [];
  let y = body.y;
  for (let i = 0; i < items.length; i++) {
    const rh = i === 0 ? first : other;
    const left = items.length - i - 1;
    const moreH = left > 0 ? ts * 1.6 : 0;
    if (y + rh > body.y + body.h - (i === items.length - 1 ? 0 : moreH) + 0.5 && i > 0) break;
    rows.push({ x: body.x, y, w: body.w, h: Math.min(rh, body.y + body.h - y) });
    y += rh;
  }
  return { title: { x: box.x, y: box.y, w: box.w, h: titleH }, rows, hidden: items.length - rows.length, items, rowH: other };
}

function drawQueue(g: Graphics, ctx: Ctx, box: Box, h: History, view: View) {
  const { theme, t, now, fmt } = ctx;
  const c = theme.colors;
  const o = ctx.options;
  const q = queueLayout(box, h, o);
  const ts = q.title.h / 1.9;
  // Title: "Waiting for you · 3".
  const tf = font(ctx, ts * 0.9, { color: c.inkDim, smallCaps: true, tracking: ts * 0.12, bold: true });
  const title = q.items.length ? `${t(T.waitingForYou)} · ${q.items.length}` : t(T.waitingForYou);
  text(g, ctx, title, box.x, box.y + ts * 1.1, box.w, tf);
  if (!q.items.length) {
    drawEmpty(g, { ...ctx, box: { x: box.x, y: q.title.y + q.title.h + ts * 0.4, w: box.w, h: Math.min(box.h - q.title.h, ts * 4) } }, t(T.nobody));
    return;
  }
  q.rows.forEach((r, i) => {
    const it = q.items[i]!;
    const lead = i === 0;
    const band: Band = it.state === 'ready' ? 'done' : 'blocked';
    const pad = Math.max(3, r.h * 0.1);
    const spine = Math.max(4, Math.round(ts * (lead ? 0.6 : 0.45)));
    if (lead) {
      g.fillStyle = alpha(c.warn, 0.14);
      g.fillRect(r.x, r.y + 1, r.w, r.h - 2);
    }
    if (view?.lane === it.lane.id) {
      g.fillStyle = alpha(c.ink, 0.08);
      g.fillRect(r.x, r.y + 1, r.w, r.h - 2);
    }
    if (band === 'blocked') {
      g.fillStyle = c.warn;
      g.fillRect(r.x, r.y + pad, spine, r.h - 2 * pad);
    } else hatch(g, r.x, r.y + pad, spine, r.h - 2 * pad, c.warn, alpha(c.warn, 0.22));
    const x = r.x + spine + Math.max(6, ts * 0.6);
    const w = r.w - (x - r.x) - Math.max(4, ts * 0.4);
    const age = fmt.duration(now - it.since);
    const idx = (h.lanes.indexOf(it.lane) + 1) || i + 1;
    const name = o.labels === 'none' ? fill(t(T.sessionN), { n: String(idx) }) : it.lane.project || it.lane.provider;
    if (lead && r.h >= ts * 3.2) {
      // The longest wait, big: who and what on one line, how long under it.
      const nameF = font(ctx, Math.min(ts * 1.05, r.h * 0.24), { bold: true });
      const top = r.y + pad + nameF.size;
      const nw = text(g, ctx, name, x, top, w, nameF);
      text(g, ctx, ` · ${t(ASK[it.state])}`, x + nw, top, w - nw, font(ctx, nameF.size * 0.85, { color: c.inkDim }));
      const room = r.y + r.h - pad - (top + nameF.size * 0.45);
      const big = Math.max(10, ctx.kit.fitSize(g, age, w, { ...font(ctx, 10, { mono: true, bold: true }), size: Math.min(room * 0.98, ts * 2.8) }, 10));
      text(g, ctx, age, x, r.y + r.h - pad - big * 0.08, w, font(ctx, big, { mono: true, bold: true }));
    } else {
      const size = Math.min(ts, r.h * 0.42);
      const af = font(ctx, size, { mono: true, bold: lead, align: 'right' });
      const aw = Math.min(w * 0.45, ctx.kit.measureTracked(g, age, af));
      const base = r.y + r.h / 2 + size * 0.36;
      text(g, ctx, age, x + w - aw, base, aw, af);
      const nameF = font(ctx, size, { bold: lead });
      const nw = text(g, ctx, name, x, base, w - aw - size, nameF);
      text(g, ctx, ` · ${t(ASK[it.state])}`, x + nw, base, w - aw - size - nw, font(ctx, size * 0.85, { color: c.inkDim }));
    }
  });
  if (q.hidden > 0) {
    const last = q.rows.at(-1)!;
    text(g, ctx, ctx.plural(q.hidden, COUNT.more!), box.x + ts, last.y + last.h + ts * 1.2, box.w - ts, font(ctx, ts * 0.85, { color: c.inkDim }));
  }
}

// ---------- the figures ----------

interface FigureText {
  label: string;
  value: string;
  sub: string;
  /** A stacked bar of agent time: working, blocked, done. */
  bar?: { work: number; blocked: number; done: number };
}

export function figureTexts(f: Figure, s: Stats, y: Stats | undefined, ctx: Pick<Ctx, 't' | 'fmt' | 'plural' | 'locale'>): FigureText | undefined {
  const { t, fmt } = ctx;
  const d = (ms: number) => (ms < 60_000 ? (ms > 0 ? '<1 min' : '0 min') : fmt.duration(ms));
  const pct = (x: number) => `${nf(ctx.locale).format(Math.round(x * 100))} %`;
  switch (f) {
    case 'waiting': {
      const parts = [s.share !== undefined ? fill(t(T.share), { p: pct(s.share) }) : '', y ? fill(t(T.yesterday), { v: d(y.waitingMs) }) : ''].filter(Boolean);
      return {
        label: t(T.waiting),
        value: d(s.waitingMs),
        sub: [s.doneMs > 0 || s.blockedMs > 0 ? fill(t(T.waitingSplit), { b: d(s.blockedMs), d: d(s.doneMs) }) : '', ...parts].filter(Boolean).join(' · '),
        bar: { work: s.workMs, blocked: s.blockedMs, done: s.doneMs },
      };
    }
    case 'work':
      return { label: t(T.work), value: d(s.workMs), sub: [ctx.plural(s.sessions, COUNT.sessions!), y ? fill(t(T.yesterday), { v: d(y.workMs) }) : ''].filter(Boolean).join(' · ') };
    case 'response':
      return { label: t(T.response), value: s.responseMs !== undefined ? d(s.responseMs) : t(T.none), sub: s.responses ? ctx.plural(s.responses, COUNT.answers!) : t(T.responseNone) };
    case 'parallel':
      return { label: t(T.parallel), value: s.parallel !== undefined ? `×${nf(ctx.locale, 1).format(s.parallel)}` : t(T.none), sub: s.peak ? fill(t(T.parallelSub), { n: String(s.peak) }) : '' };
    case 'cost': {
      if (s.cost === undefined && s.tokens === undefined) return undefined;
      const tokens = s.tokens !== undefined ? fill(t(T.tokens), { n: compact(s.tokens, ctx.locale) }) : '';
      return s.cost !== undefined
        ? { label: t(T.cost), value: `$${nf(ctx.locale, 2).format(s.cost)}`, sub: [tokens, t(T.atList)].filter(Boolean).join(' · ') }
        : { label: t(T.costWindow), value: compact(s.tokens!, ctx.locale), sub: '' };
    }
  }
}

/** 3 120 000 → "3.1 M". */
export function compact(n: number, locale: string): string {
  if (n >= 1e9) return `${nf(locale, 1).format(n / 1e9)} G`;
  if (n >= 1e6) return `${nf(locale, 1).format(n / 1e6)} M`;
  if (n >= 1e4) return `${nf(locale).format(n / 1e3)} k`;
  return nf(locale).format(n);
}

/** Where each figure goes: the first (the headline) across the top, the rest under it in two columns when there is room. */
export function figureBoxes(area: Box, count: number, ts: number, max: number): Box[] {
  if (count <= 0 || area.h <= 0) return [];
  const twoCols = area.w >= 340 && max > 2;
  if (!twoCols) {
    const n = Math.max(1, Math.min(max, count, Math.floor(area.h / Math.max(44, ts * 4.4))));
    return Array.from({ length: n }, (_, i) => ({ x: area.x, y: area.y + (i * area.h) / n, w: area.w, h: area.h / n }));
  }
  const cell = Math.max(48, ts * 4.4);
  const heroH = Math.min(area.h, Math.max(area.h * 0.4, ts * 6));
  const rows = Math.max(0, Math.min(Math.ceil((Math.min(max, count) - 1) / 2), Math.floor((area.h - heroH) / cell)));
  const out: Box[] = [{ x: area.x, y: area.y, w: area.w, h: rows ? heroH : area.h }];
  const ch = rows ? (area.h - heroH) / rows : 0;
  const gap = Math.round(ts);
  const cw = (area.w - gap) / 2;
  for (let i = 0; i < Math.min(rows * 2, Math.min(max, count) - 1); i++) out.push({ x: area.x + (i % 2) * (cw + gap), y: area.y + heroH + Math.floor(i / 2) * ch, w: cw, h: ch });
  return out;
}

function drawFigure(g: Graphics, ctx: Ctx, b: Box, fig: FigureText, hero: boolean, ts: number, note: string) {
  const c = ctx.theme.colors;
  const labelS = Math.min(ts * 0.9, b.h * 0.17);
  const subS = Math.min(ts * 0.82, b.h * 0.15);
  const barH = fig.bar ? Math.max(4, Math.min(10, b.h * 0.07)) : 0;
  const room = b.h - labelS * 1.45 - (fig.sub ? subS * 1.55 : 0) - (barH ? barH * 2 : 0) - b.h * 0.08;
  const vf = font(ctx, 10, { mono: true, bold: true });
  const want = Math.max(10, Math.min(room / 0.95, hero ? ts * 3.6 : ts * 2.4));
  const valueS = Math.max(9, ctx.kit.fitSize(g, fig.value, b.w - (fig.bar ? want * 0.5 : 0), { ...vf, size: want }, 9));
  let y = b.y + labelS * 1.05;
  text(g, ctx, note ? `${fig.label} · ${note}` : fig.label, b.x, y, b.w, font(ctx, labelS, { color: c.inkDim }));
  y += labelS * 0.4 + valueS * 0.86;
  const vw = text(g, ctx, fig.value, b.x, y, b.w, font(ctx, valueS, { mono: true, bold: true }));
  if (fig.bar) {
    // A small amber mark beside the headline figure: the colour of what waits for you in the lanes.
    g.fillStyle = c.warn;
    g.fillRect(Math.round(b.x + vw + valueS * 0.25), Math.round(y - valueS * 0.6), Math.max(3, Math.round(valueS * 0.12)), Math.round(valueS * 0.55));
    y += barH * 1.1;
    const total = fig.bar.work + fig.bar.blocked + fig.bar.done;
    if (total > 0) {
      let x = b.x;
      const parts: [Band, number][] = [['work', fig.bar.work], ['blocked', fig.bar.blocked], ['done', fig.bar.done]];
      for (const [band, v] of parts) {
        const w = (v / total) * b.w;
        if (w >= 1) bandMark(g, ctx, band, x, y + barH / 2, Math.max(1, w - 2), barH / 0.86);
        x += w;
      }
    }
    y += barH;
  }
  if (fig.sub) text(g, ctx, fig.sub, b.x, y + subS * 1.4, b.w, font(ctx, subS, { color: c.inkDim }));
}

function drawFigures(g: Graphics, ctx: Ctx, box: Box, h: History, max: number) {
  const { theme, t, now, fmt } = ctx;
  const c = theme.colors;
  const o = ctx.options;
  const s = statsOf(h, o, now, ctx.workday);
  const y = yesterdayOf(h, o, now, ctx.workday);
  const ts = Math.max(9, Math.min(16, box.w * 0.06, box.h * 0.07));
  // Header: Today (since 10:52 after a reboot), or Last 3 h.
  const head = o.period === 'window' ? fill(t(T.lastHours), { n: String(o.hours) }) : t(T.today);
  const partial = s.coveredFrom > s.from + 60_000 ? fill(t(T.sinceTime), { t: fmt.time(s.coveredFrom) }) : '';
  const headH = max > 1 ? ts * 2 : 0;
  if (max > 1) text(g, ctx, partial ? `${head} · ${partial}` : head, box.x, box.y + ts * 1.1, box.w, font(ctx, ts * 0.9, { color: c.inkDim, smallCaps: true, bold: true, tracking: ts * 0.12 }));
  const list = figuresOf(o)
    .map((f) => figureTexts(f, s, y, ctx))
    .filter((x): x is FigureText => !!x);
  const boxes = figureBoxes({ x: box.x, y: box.y + headH, w: box.w, h: box.h - headH }, list.length, ts, max);
  boxes.forEach((b, i) => drawFigure(g, ctx, b, list[i]!, i === 0, ts, max === 1 ? partial : ''));
}

// ---------- the detail of a session (a tap) ----------

function drawDetail(g: Graphics, ctx: Ctx, box: Box, h: History, view: NonNullable<View>) {
  const { theme, t, now, fmt } = ctx;
  const c = theme.colors;
  const o = ctx.options;
  const lane = h.lanes.find((l) => l.id === view.lane);
  g.fillStyle = c.surface;
  g.fillRect(box.x, box.y, box.w, box.h);
  if (!lane) return;
  const ts = Math.max(9, Math.min(17, box.w * 0.065, box.h * 0.08));
  const i = h.lanes.indexOf(lane);
  const open = lane.alive ? lane.spans.at(-1) : undefined;
  const band = open && open.to === undefined ? bandOf(open.state) : undefined;
  let y = box.y + ts * 1.3;
  const title = o.labels === 'none' ? fill(t(T.sessionN), { n: String(i + 1) }) : lane.project || lane.provider;
  text(g, ctx, title, box.x, y, box.w, font(ctx, ts * 1.25, { bold: true }));
  y += ts * 1.6;
  const lines: string[] = [];
  if (band) lines.push(fill(t(T.stateFor), { state: t(BAND_LABEL[band]), d: fmt.duration(now - open!.from) }));
  else if (lane.endedAt) lines.push(fill(t(T.endedAt), { t: fmt.time(lane.endedAt) }));
  if (o.labels !== 'none' && view.branch) lines.push(fill(t(T.branch), { b: view.branch }));
  lines.push([lane.provider, lane.model ?? ''].filter(Boolean).join(' · '));
  if (lane.started) lines.push(fill(t(T.started), { t: fmt.time(lane.started) }));
  if (o.showCost && lane.cost !== undefined) lines.push(`$${nf(ctx.locale, 2).format(lane.cost)}${lane.tokens !== undefined ? ` · ${fill(t(T.tokens), { n: compact(lane.tokens, ctx.locale) })}` : ''}`);
  else if (lane.tokens !== undefined) lines.push(fill(t(T.tokens), { n: compact(lane.tokens, ctx.locale) }));
  if (lane.pr && o.labels !== 'none') lines.push(`PR #${lane.pr}`);
  if (lane.apiError) lines.push(`API: ${lane.apiError}`);
  const lf = font(ctx, ts, { color: c.ink });
  for (const l of lines) {
    if (y > box.y + box.h - ts * 0.2) break;
    text(g, ctx, l, box.x, y, box.w, lf);
    y += ts * 1.45;
  }
  if (band) bandMark(g, ctx, band, box.x, box.y + box.h - ts * 0.6, box.w, ts * 0.8);
}

// ---------- the widget ----------

export function render(g: Graphics, ctx: Ctx) {
  const h = historyOf(ctx.sources);
  if (!h) return;
  const plan = planOf(ctx.box);
  const view = (ctx.view as View) ?? undefined;
  const detail = view && h.lanes.some((l) => l.id === view.lane) ? view : undefined;
  if (plan.lanes) drawLanes(g, ctx, plan.lanes, h, detail);
  if (plan.mode === 'small' && detail) {
    drawDetail(g, ctx, ctx.box, h, detail);
    return;
  }
  drawQueue(g, ctx, plan.queue, h, detail);
  if (detail) drawDetail(g, ctx, plan.figures, h, detail);
  else drawFigures(g, ctx, plan.figures, h, plan.mode === 'wide' ? 5 : plan.mode === 'middle' ? 2 : 1);
  if (plan.mode === 'wide' && plan.lanes) {
    // Hairlines between the three parts.
    g.fillStyle = ctx.theme.colors.surfaceEdge;
    g.fillRect(Math.round(plan.lanes.x - plan.gap / 2), plan.queue.y, 1, plan.queue.h);
    g.fillRect(Math.round(plan.figures.x - plan.gap / 2), plan.queue.y, 1, plan.queue.h);
  }
}

/** Which session a point falls on: a lane's row, or a row of the queue. */
export function hit(box: Box, h: History, o: TimelineOptions, now: number, x: number, y: number): string | undefined {
  const plan = planOf(box);
  const inside = (b: Box) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
  if (plan.lanes && inside(plan.lanes)) {
    const { geo, shown } = lanesLayout(plan.lanes, h, o, now);
    if (y >= geo.plot.y && y < geo.plot.y + geo.plot.h) {
      const i = Math.floor((y - geo.plot.y) / geo.rowH);
      return shown[i]?.id;
    }
    return undefined;
  }
  if (inside(plan.queue)) {
    const q = queueLayout(plan.queue, h, o);
    const i = q.rows.findIndex((r) => y >= r.y && y < r.y + r.h);
    return i >= 0 ? q.items[i]?.lane.id : undefined;
  }
  return undefined;
}

const branches = new Map<string, { branch: string; at: number }>();
/** The branch of a folder, from git, asked only on a tap and kept ten minutes. */
export function branchOf(cwd: string, now: number, signal?: AbortSignal): Promise<string> {
  const hit = branches.get(cwd);
  if (hit && now - hit.at < 10 * 60_000) return Promise.resolve(hit.branch);
  return new Promise((resolve) => {
    execFile('git', ['branch', '--show-current'], { cwd, timeout: 2000, windowsHide: true, ...(signal ? { signal } : {}) }, (err, out) => {
      const branch = err ? '' : String(out).trim().slice(0, 80);
      branches.set(cwd, { branch, at: now });
      if (branches.size > 50) branches.delete(branches.keys().next().value!);
      resolve(branch);
    });
  });
}

export async function tap(ctx: TapContext<TimelineOptions, unknown, View>): Promise<{ view: View | null } | { pass: true }> {
  const h = historyOf(ctx.sources);
  if (!h) return { pass: true };
  const id = hit(ctx.box, h, ctx.options, ctx.now, ctx.event.x, ctx.event.y);
  if (!id || id === ctx.view?.lane) return ctx.view ? { view: null } : { pass: true };
  const lane = h.lanes.find((l) => l.id === id);
  const branch = lane?.cwd && ctx.options.labels !== 'none' && !h.demo ? await branchOf(lane.cwd, ctx.now, ctx.signal) : lane?.id.startsWith('demo-') ? 'main' : '';
  return { view: branch ? { lane: id, branch } : { lane: id } };
}

export const timeline = defineWidget({
  id: 'timeline',
  name: L('Agents’ flow', 'Flujo de los agentes', 'Fluss der Agenten', '智能体工作流', '代理工作流'),
  description: L(
    'Your AI agents seen for productivity: a lane per session over the last hours (working, blocked on you, finished awaiting a task, idle), who waits for you now and since when, and today’s figures: time waiting for you, your response time, sessions at once, cost.',
    'Tus agentes IA vistos para la productividad: un carril por sesión en las últimas horas (trabajando, bloqueada por ti, terminada sin encargo, parada), quién te espera ahora y desde cuándo, y las cifras de hoy: tiempo esperándote, tu tiempo de respuesta, sesiones a la vez, coste.',
    'Deine KI-Agenten aus Sicht der Produktivität: eine Spur pro Sitzung über die letzten Stunden (arbeitet, wartet auf dich, fertig ohne Auftrag, untätig), wer jetzt auf dich wartet und seit wann, und die Zahlen von heute: Zeit, die auf dich wartet, deine Antwortzeit, gleichzeitige Sitzungen, Kosten.',
    '从生产力角度看你的 AI 智能体：过去几小时每个会话一条泳道（工作中、等你处理、完成待新任务、空闲），现在谁在等你、等了多久，以及今天的数字：等你的时间、你的响应时间、同时进行的会话、费用。',
    '從生產力角度看你的 AI 代理：過去幾小時每個工作階段一條泳道（工作中、等你處理、完成待新任務、閒置），現在誰在等你、等了多久，以及今天的數字：等你的時間、你的回應時間、同時進行的工作階段、費用。',
  ),
  icon: 'chart-gantt',
  category: 'agents',
  tags: ['productivity', 'timeline'],
  size: { min: { w: 160, h: 120 }, preferred: { w: 1280, h: 308 } },
  sources: [HISTORY],
  options: timelineOptions,
  redraw: 'minute',
  viewMs: 60_000,
  render,
  tap,
  takeOver: false,
  urgent: ({ sources, options }) => queueOf(lanesOf(historyOf(sources), options), false).length > 0,
  empty: ({ sources }) => {
    const h = historyOf(sources);
    return !!h && !h.lanes.length;
  },
  demo: ({ now }) => ({ sources: { [HISTORY]: demoHistory(now) } }),
});

export { hatch, bandMark };
