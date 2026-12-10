/**
 * What the heat map's cells add up to, and the two or three things worth
 * saying of them in words ("Waits for you most: Tuesday 9–11"). Pure, so
 * the tests check them without painting. Nothing is said until there is a
 * week of record: two days say nothing about Tuesdays.
 */
import { median } from './stats.ts';
import type { Cell, WeekData } from './week.ts';

export type Metric = 'waiting' | 'response' | 'work';

/** Less than this of record in a cell: no record (a minute says nothing of an hour). */
export const MIN_REC = 60;
/** Days of record before any conclusion. */
export const MIN_DAYS = 7;
/** A cell counts for a conclusion with at least half an hour of record. */
const SURE_REC = 30 * 60;

/** Seconds of agent time waiting for you in a cell: blocked, plus finished in your working hours if they count. */
export const waitOf = (c: Cell, finished: boolean) => c.blk + (finished ? c.doneW : 0);
/** Your answers in a cell, as how long each waited (seconds). */
export const answersOf = (c: Cell, finished: boolean) => (finished ? [...c.rb, ...c.rd] : c.rb);

/**
 * A cell's value for the metric: agent minutes waiting (or working) per hour
 * of record, or your median answer in minutes. Undefined: no record (or, for
 * the answers, none answered there).
 */
export function valueOf(c: Cell, metric: Metric, finished: boolean): number | undefined {
  if (c.rec < MIN_REC) return undefined;
  if (metric === 'response') {
    const xs = answersOf(c, finished);
    return xs.length ? median(xs) / 60 : undefined;
  }
  return ((metric === 'waiting' ? waitOf(c, finished) : c.work) / c.rec) * 60;
}

/** The top of the scale: a round number at or above the biggest value of the cells with enough record. */
export function scaleMax(values: (number | undefined)[], recs: number[]): number {
  let max = 0;
  values.forEach((v, i) => {
    if (v !== undefined && recs[i]! >= 15 * 60) max = Math.max(max, v);
  });
  if (max <= 0) values.forEach((v) => v !== undefined && (max = Math.max(max, v)));
  return nice(max);
}

/** 7.3 → 8, 13 → 15, 0.4 → 1: the next of 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8 × 10^k. */
export function nice(x: number): number {
  if (!(x > 0)) return 1;
  const k = 10 ** Math.floor(Math.log10(x));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * k >= x - 1e-9) return Math.max(1, m * k);
  return 10 * k;
}

/** Which of `bins` steps a value falls in: 0 for none at all, 1…bins over (0, max]. */
export function binOf(v: number, max: number, bins: number): number {
  if (v <= 0) return 0;
  return Math.max(1, Math.min(bins, Math.ceil((v / max) * bins - 1e-9)));
}

export type Part = 'morning' | 'afternoon' | 'evening';
const partOf = (hour: number): Part => (hour >= 6 && hour < 14 ? 'morning' : hour >= 14 && hour < 21 ? 'afternoon' : 'evening');

export type Insight =
  /** Where it waits for you most: a weekday and a run of hours [from, to), and how much (min per hour). */
  | { kind: 'peak'; day: number; from: number; to: number; perHour: number }
  /** You answer fastest in one part of the day, slowest in another (minutes, medians). */
  | { kind: 'fastest'; fast: Part; fastMin: number; slow: Part; slowMin: number }
  /** One weekday waits far more than the rest (min per hour). */
  | { kind: 'day'; day: number; perHour: number; others: number }
  /** Hardly anything waits for you (min per hour on average). */
  | { kind: 'calm'; perHour: number }
  /** Not yet: days of record so far, of the ones needed. */
  | { kind: 'more'; days: number; need: number };

/** Up to `max` things to say, the most useful first. */
export function insightsOf(w: WeekData | undefined, finished: boolean, max = 3): Insight[] {
  if (!w || w.days < MIN_DAYS) return [{ kind: 'more', days: w?.days ?? 0, need: MIN_DAYS }];
  const out: Insight[] = [];
  const rate = (c: Cell) => (waitOf(c, finished) / c.rec) * 60;
  const sure = (c: Cell) => c.rec >= SURE_REC;
  // 1. The peak: the cell waiting most, and the hours next to it on the same day that come close.
  let best = -1;
  w.cells.forEach((c, i) => {
    if (sure(c) && (best < 0 || rate(c) > rate(w.cells[best]!))) best = i;
  });
  if (best >= 0 && rate(w.cells[best]!) >= 2) {
    const day = Math.floor(best / 24), peak = rate(w.cells[best]!);
    const close = (h: number) => h >= 0 && h < 24 && sure(w.cells[day * 24 + h]!) && rate(w.cells[day * 24 + h]!) >= peak * 0.6;
    let from = best % 24, to = from + 1;
    while (close(from - 1)) from--;
    while (close(to)) to++;
    let wait = 0, rec = 0;
    for (let h = from; h < to; h++) {
      wait += waitOf(w.cells[day * 24 + h]!, finished);
      rec += w.cells[day * 24 + h]!.rec;
    }
    out.push({ kind: 'peak', day, from, to, perHour: (wait / rec) * 60 });
  }
  // 2. Your answers by part of the day: only with enough of them in at least two parts, and a clear difference.
  const parts = new Map<Part, number[]>();
  w.cells.forEach((c, i) => {
    const xs = answersOf(c, finished);
    if (xs.length) parts.set(partOf(i % 24), [...(parts.get(partOf(i % 24)) ?? []), ...xs]);
  });
  const medians = [...parts].filter(([, xs]) => xs.length >= 5).map(([p, xs]) => ({ p, m: median(xs) / 60 }));
  if (medians.length >= 2) {
    medians.sort((a, b) => a.m - b.m);
    const fast = medians[0]!, slow = medians.at(-1)!;
    if (fast.m <= slow.m * 0.7 && slow.m - fast.m >= 0.5) out.push({ kind: 'fastest', fast: fast.p, fastMin: fast.m, slow: slow.p, slowMin: slow.m });
  }
  // 3. A weekday that stands out.
  const days = Array.from({ length: 7 }, (_, d) => {
    let wait = 0, rec = 0;
    for (let h = 0; h < 24; h++) {
      wait += waitOf(w.cells[d * 24 + h]!, finished);
      rec += w.cells[d * 24 + h]!.rec;
    }
    return { d, rec, perHour: rec ? (wait / rec) * 60 : 0 };
  }).filter((x) => x.rec >= 2 * 3600);
  if (days.length >= 3) {
    const top = days.reduce((a, b) => (b.perHour > a.perHour ? b : a));
    const others = median(days.filter((x) => x !== top).map((x) => x.perHour));
    if (top.perHour >= 2 && top.perHour >= others * 1.5) out.push({ kind: 'day', day: top.d, perHour: top.perHour, others });
  }
  // Nothing stands out and little waits: say so.
  if (!out.some((x) => x.kind === 'peak' || x.kind === 'day')) {
    let wait = 0, rec = 0;
    for (const c of w.cells) {
      wait += waitOf(c, finished);
      rec += c.rec;
    }
    if (rec && (wait / rec) * 60 < 2) out.push({ kind: 'calm', perHour: (wait / rec) * 60 });
  }
  return out.slice(0, max);
}
