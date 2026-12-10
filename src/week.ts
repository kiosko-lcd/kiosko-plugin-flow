/**
 * The week: an hourly summary of the history that outlives a reboot, for the
 * heat map of when you are the bottleneck (`flow/week`). The history itself
 * (history.ts) is detailed, in RAM, and two days long; this keeps, for each
 * local clock hour of the last eight weeks, a few numbers:
 *
 * - `rec`: how much of the hour there is a record of (seconds; gaps and the
 *   time before the record started are not);
 * - `work`, `blk`, `done`: agent time working, blocked on you (a permission,
 *   a question) and finished waiting for your next task, within that record;
 * - `doneW`: of `done`, what fell in your working hours (Settings);
 * - `rb`, `rd`: your answers that came in that hour, as how long each had
 *   waited: to a blocked session, and to a finished one (its working-hours
 *   part, only when there was one). A few at most, for the medians.
 *
 * An hour with no record is not there: the heat map draws it as *no
 * record*, never as zero.
 *
 * Kept in `ctx.dataDir` (on disk: the only thing this plugin puts there;
 * see store.ts), the hours closed written when an hour closes. The hour going
 * on is made from the history at every look, and written as far as it got
 * (`to`) every ten minutes and when the process ends; it is taken up from
 * there: a later look adds only what came after `to`, so nothing is counted
 * twice, whether the history in RAM survived (Kiosko restarted) or not (a
 * reboot). What a stop can lose of it is the last ten minutes at most (a
 * power cut; or Kiosko quitting, which kills its plugins' processes before
 * they can write), and that is a gap, not a zero.
 */
import { scheduleOn, type Workday } from '@kiosko/sdk';
import { dayKey, dayStart } from './history.ts';
import { bandOf, type History, type Lane, type Span } from './types.ts';

export const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

/** How long the summary is kept, and its bounds. */
export const WEEK_LIMITS = { weeks: 8, samples: 12, buckets: 8 * 168 + 24 };

/** One local clock hour. Durations in seconds; `t` and `to` epoch ms. */
export interface Bucket {
  /** The hour's start (local `HH:00`). */
  t: number;
  /** Covered up to here: `t + 1 h` once the hour closed. */
  to: number;
  rec: number;
  work: number;
  blk: number;
  done: number;
  doneW: number;
  rb: number[];
  rd: number[];
}

/** The summary: the hours kept, and up to where they are closed. */
export interface WeekStore {
  v: 1;
  /** The end of the last hour closed (0: none yet). */
  upTo: number;
  buckets: Map<number, Bucket>;
  /** The hour going on, as of the last look: not kept on disk until the source stops. */
  live?: Bucket;
}

export const emptyWeek = (): WeekStore => ({ v: 1, upTo: 0, buckets: new Map() });

/** The start of the local clock hour `t` falls in (a half-hour time zone's too). */
export function hourStart(t: number): number {
  const d = new Date(t);
  d.setMinutes(0, 0, 0);
  return d.getTime();
}

/** The next hour's start: an hour later, also across a change of the clocks. */
export function nextHour(h: number): number {
  const n = hourStart(h + HOUR);
  return n > h ? n : h + HOUR;
}

const overlap = (a: number, b: number, from: number, to: number) => Math.max(0, Math.min(b, to) - Math.max(a, from));

/** The stretches of [a, b] with a record: after the record started, out of its gaps. */
export function recorded(h: Pick<History, 'since' | 'gaps'>, a: number, b: number): [number, number][] {
  let parts: [number, number][] = [[Math.max(a, h.since), b]];
  for (const [ga, gb] of h.gaps) {
    if (gb <= a || ga >= b) continue;
    parts = parts.flatMap(([x, y]): [number, number][] => {
      if (gb <= x || ga >= y) return [[x, y]];
      const out: [number, number][] = [];
      if (ga > x) out.push([x, ga]);
      if (gb < y) out.push([gb, y]);
      return out;
    });
  }
  return parts.filter(([x, y]) => y > x);
}

const within = (parts: [number, number][], a: number, b: number) => parts.reduce((s, [x, y]) => s + overlap(a, b, x, y), 0);

/** The working hours of every day between from and to. */
function workingHours(w: Workday, from: number, to: number): [number, number][] {
  const out: [number, number][] = [];
  for (let day = dayStart(from); day < to; day = dayStart(day + 36 * HOUR)) {
    const s = scheduleOn(w, day + 12 * HOUR);
    if (!s.working || s.endMin <= s.startMin) continue;
    const a = Math.max(from, day + s.startMin * 60_000), b = Math.min(to, day + s.endMin * 60_000);
    if (b > a) out.push([a, b]);
  }
  return out;
}

const endOf = (lane: Lane, s: Span, at: number) => s.to ?? (lane.alive ? at : (lane.endedAt ?? at));

/** What the history says of [a, b], only where it has a record: a bucket of its own (`to` = b). */
export function measure(h: History, a: number, b: number, workday?: Workday): Bucket {
  const out: Bucket = { t: hourStart(a), to: b, rec: 0, work: 0, blk: 0, done: 0, doneW: 0, rb: [], rd: [] };
  if (b <= a) return out;
  const rec = recorded(h, a, b);
  const total = rec.reduce((s, [x, y]) => s + y - x, 0);
  if (!total) return out;
  out.rec = total / 1000;
  const hours = workday ? workingHours(workday, a, b).flatMap(([x, y]) => recorded(h, x, y)) : [];
  for (const lane of h.lanes) {
    lane.spans.forEach((s, i) => {
      const from = s.from, to = endOf(lane, s, h.at);
      const band = bandOf(s.state);
      if (to > a && from < b) {
        const d = within(rec, from, to) / 1000;
        if (band === 'work') out.work += d;
        else if (band === 'blocked') out.blk += d;
        else if (band === 'done') {
          out.done += d;
          out.doneW += within(hours, from, to) / 1000;
        }
      }
      // An answer: a stretch asking you, followed straight away by work, answered in (a, b].
      const next = lane.spans[i + 1];
      if (s.to === undefined || s.to <= a || s.to > b || !next || next.from !== s.to || bandOf(next.state) !== 'work') return;
      if (band === 'blocked') out.rb.push(Math.round((s.to - s.from) / 1000));
      else if (band === 'done' && workday) {
        const w = within(workingHours(workday, s.from, s.to), s.from, s.to);
        if (w > 0) out.rd.push(Math.round(w / 1000));
      }
    });
  }
  return out;
}

const cap = (xs: number[]) => (xs.length > WEEK_LIMITS.samples ? xs.slice(-WEEK_LIMITS.samples) : xs);

/** Two parts of one hour, one after the other: their sum, up to the later's `to`. */
export function add(base: Bucket | undefined, more: Bucket): Bucket {
  if (!base) return { ...more, rb: cap(more.rb), rd: cap(more.rd) };
  return {
    t: base.t,
    to: Math.max(base.to, more.to),
    rec: base.rec + more.rec,
    work: base.work + more.work,
    blk: base.blk + more.blk,
    done: base.done + more.done,
    doneW: base.doneW + more.doneW,
    rb: cap([...base.rb, ...more.rb]),
    rd: cap([...base.rd, ...more.rd]),
  };
}

/** The hour starting at `t`, from what is kept of it (written before a stop) plus what the history adds after that, up to `end`. */
function hourOf(store: WeekStore, h: History, t: number, end: number, workday?: Workday): Bucket {
  const base = store.buckets.get(t);
  const from = Math.max(t, base?.to ?? t);
  if (from >= end) return base ?? { t, to: end, rec: 0, work: 0, blk: 0, done: 0, doneW: 0, rb: [], rd: [] };
  return { ...add(base, measure(h, from, end, workday)), t };
}

/**
 * The summary moved on to the history's last look: every hour that closed
 * since the last time added up and kept, the hour going on made again.
 * True when an hour closed (time to write it down).
 */
export function fold(store: WeekStore, h: History, workday?: Workday): boolean {
  const now = h.at;
  const cur = hourStart(now);
  const oldest = cur - WEEK_LIMITS.weeks * WEEK;
  // From the last hour closed; hours before the record started have nothing to add (what was kept of them stays).
  let t = hourStart(Math.max(store.upTo || 0, hourStart(h.since), oldest));
  let closed = false;
  for (; t < cur; t = nextHour(t)) {
    const b = hourOf(store, h, t, nextHour(t), workday);
    if (b.rec > 0) store.buckets.set(t, round(b));
    else store.buckets.delete(t);
    store.upTo = nextHour(t);
    closed = true;
  }
  store.live = hourOf(store, h, cur, now, workday);
  if (closed) prune(store, now);
  return closed;
}

/** Older than eight weeks, and beyond the bounds, out. */
export function prune(store: WeekStore, now: number): void {
  const oldest = hourStart(now) - WEEK_LIMITS.weeks * WEEK;
  for (const t of store.buckets.keys()) if (t < oldest) store.buckets.delete(t);
  if (store.buckets.size > WEEK_LIMITS.buckets) {
    const keep = [...store.buckets.keys()].sort((a, b) => b - a).slice(0, WEEK_LIMITS.buckets);
    const set = new Set(keep);
    for (const t of store.buckets.keys()) if (!set.has(t)) store.buckets.delete(t);
  }
}

const r1 = (x: number) => Math.round(x);
const round = (b: Bucket): Bucket => ({ ...b, rec: r1(b.rec), work: r1(b.work), blk: r1(b.blk), done: r1(b.done), doneW: r1(b.doneW) });

// ---------- on disk ----------

type Row = [number, number, number, number, number, number, number, number[], number[]];

/** The summary as written: compact rows of the hours kept (the hour going on goes apart, see liveJson). */
export function weekJson(store: WeekStore): string {
  const rows: Row[] = [];
  const all = new Map(store.buckets);
  for (const b of [...all.values()].sort((x, y) => x.t - y.t)) rows.push(rowOf(b));
  return JSON.stringify({ v: 1, upTo: store.upTo, hours: rows });
}

/** The hour going on, as far as it got: one row. */
export const liveJson = (b: Bucket): string => JSON.stringify({ v: 1, hour: rowOf(round(b)) });

const rowOf = (b: Bucket): Row => [b.t, b.to, b.rec, b.work, b.blk, b.done, b.doneW, b.rb, b.rd];

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const isNums = (x: unknown): x is number[] => Array.isArray(x) && x.every(isNum);

/** The summary read back; anything that isn't one (a broken file, another version) is undefined. Bad rows are left out. */
export function parseWeek(text: string): WeekStore | undefined {
  let x: { v?: unknown; upTo?: unknown; hours?: unknown };
  try {
    x = JSON.parse(text) as typeof x;
  } catch {
    return undefined;
  }
  if (!x || x.v !== 1 || !isNum(x.upTo) || !Array.isArray(x.hours)) return undefined;
  const store = emptyWeek();
  store.upTo = x.upTo;
  for (const row of x.hours as unknown[]) {
    const b = bucketOf(row);
    if (b) store.buckets.set(b.t, b);
  }
  if (store.buckets.size > WEEK_LIMITS.buckets) prune(store, Math.max(...store.buckets.keys()));
  return store;
}

/** A row read back, if it is one. */
function bucketOf(row: unknown): Bucket | undefined {
  if (!Array.isArray(row) || row.length !== 9) return undefined;
  const [t, to, rec, work, blk, done, doneW, rb, rd] = row as unknown[];
  if (![t, to, rec, work, blk, done, doneW].every(isNum) || !isNums(rb) || !isNums(rd)) return undefined;
  if ((to as number) < (t as number) || (to as number) - (t as number) > 2 * HOUR || (rec as number) > 7200) return undefined;
  return { t: t as number, to: to as number, rec: rec as number, work: work as number, blk: blk as number, done: done as number, doneW: doneW as number, rb: cap(rb), rd: cap(rd) };
}

/** The hour going on read back (`week-live.json`), if it is one. */
export function parseLive(text: string): Bucket | undefined {
  try {
    const x = JSON.parse(text) as { v?: unknown; hour?: unknown };
    return x && x.v === 1 ? bucketOf(x.hour) : undefined;
  } catch {
    return undefined;
  }
}

// ---------- what the widget gets ----------

/** One cell of the heat map: a weekday's hour, over the weeks shown. Seconds. */
export interface Cell {
  rec: number;
  work: number;
  blk: number;
  done: number;
  doneW: number;
  rb: number[];
  rd: number[];
  /** Weeks with some record of it. */
  weeks: number;
}

/** What `flow/history` gives the heat map: 7 × 24 cells, Monday 00 first. */
export interface WeekData {
  /** Weeks added up. */
  weeks: number;
  /** From when (the oldest hour that could be in it). */
  from: number;
  /** The oldest hour with a record in it, if any. */
  first?: number;
  /** Days with at least an hour of record: the conclusions wait for a week of them. */
  days: number;
  cells: Cell[];
}

/** 0 = Monday … 6 = Sunday, × 24 + the hour: the cell local time `t` falls in. */
export const cellOf = (t: number): number => {
  const d = new Date(t);
  return ((d.getDay() + 6) % 7) * 24 + d.getHours();
};

const emptyCell = (): Cell => ({ rec: 0, work: 0, blk: 0, done: 0, doneW: 0, rb: [], rd: [], weeks: 0 });

/** Monday 00:00 of the week `t` falls in: what tells weeks apart. */
const weekOf = (t: number) => {
  const d = new Date(dayStart(t));
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
};

/** The last `weeks` weeks, the hour going on included, added up by weekday and hour. */
export function aggregate(store: WeekStore, now: number, weeks: number): WeekData {
  const n = Math.max(1, Math.min(WEEK_LIMITS.weeks, Math.round(weeks)));
  const from = nextHour(hourStart(now) - n * WEEK);
  const cells = Array.from({ length: 168 }, emptyCell);
  const seen = Array.from({ length: 168 }, () => new Set<number>());
  const perDay = new Map<string, number>();
  let first: number | undefined;
  const all = [...store.buckets.values()];
  if (store.live && !store.buckets.has(store.live.t)) all.push(store.live);
  else if (store.live) all[all.findIndex((b) => b.t === store.live!.t)] = store.live;
  for (const b of all) {
    if (b.t < from || b.t > now || b.rec <= 0) continue;
    const c = cells[cellOf(b.t)]!;
    c.rec += b.rec;
    c.work += b.work;
    c.blk += b.blk;
    c.done += b.done;
    c.doneW += b.doneW;
    c.rb.push(...b.rb);
    c.rd.push(...b.rd);
    seen[cellOf(b.t)]!.add(weekOf(b.t));
    perDay.set(dayKey(b.t), (perDay.get(dayKey(b.t)) ?? 0) + b.rec);
    if (first === undefined || b.t < first) first = b.t;
  }
  cells.forEach((c, i) => {
    c.weeks = seen[i]!.size;
    c.rec = Math.round(c.rec);
    c.work = Math.round(c.work);
    c.blk = Math.round(c.blk);
    c.done = Math.round(c.done);
    c.doneW = Math.round(c.doneW);
    // Enough for a median, no more: the latest.
    if (c.rb.length > 48) c.rb = c.rb.slice(-48);
    if (c.rd.length > 48) c.rd = c.rd.slice(-48);
  });
  const days = [...perDay.values()].filter((s) => s >= 3600).length;
  return { weeks: n, from, ...(first !== undefined ? { first } : {}), days, cells };
}
