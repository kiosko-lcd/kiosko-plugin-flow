/**
 * The figures: what the lanes add up to over a stretch of time (today, or
 * the hours shown). Agent time working; agent time waiting for you, blocked
 * (a permission, a question) and finished waiting for your next task, apart;
 * what part of the agents' time that is; your response time (the median from
 * a session asking until it goes on); how many work at once; and what today
 * cost, when the agents plugin knows.
 */
import { scheduleOn, type Workday } from '@kiosko/sdk';
import { dayKey, dayStart } from './history.ts';
import { bandOf, type Lane, type Span } from './types.ts';

/** When a finished session waiting for your next task counts as waiting for you. */
export type DoneCounts = 'work-hours' | 'always' | 'never';

export interface Stats {
  from: number;
  to: number;
  /** Agent time working (two sessions for an hour: two hours). */
  workMs: number;
  /** Agent time blocked on you: permission prompts and questions. */
  blockedMs: number;
  /** Agent time finished and waiting for your next task, as counted (see DoneCounts). */
  doneMs: number;
  /** blockedMs + doneMs. */
  waitingMs: number;
  /** waitingMs / (workMs + waitingMs), 0–1; undefined with neither. */
  share?: number;
  /** Median time from a session asking you to it going on; undefined with no answer yet. */
  responseMs?: number;
  /** How many answers the median is of. */
  responses: number;
  /** Sessions working at once, on average while any works; undefined while none worked. */
  parallel?: number;
  /** The most working at once. */
  peak: number;
  /** Sessions that worked. */
  sessions: number;
  /** Tokens and dollars used in the stretch's day (only for today), when the agents plugin gives them. */
  tokens?: number;
  cost?: number;
  /** Where the record starts within the stretch (after a reboot, later than `from`). */
  coveredFrom: number;
  /** Time within the stretch with no record (gaps, and before the record started). */
  unrecordedMs: number;
}

const overlap = (a: number, b: number, from: number, to: number) => Math.max(0, Math.min(b, to) - Math.max(a, from));

/** The working hours of every day between from and to, as [start, end] stretches. */
export function workingStretches(workday: Workday, from: number, to: number): [number, number][] {
  const out: [number, number][] = [];
  for (let day = dayStart(from); day < to; day = dayStart(day + 36 * 3_600_000)) {
    const s = scheduleOn(workday, day + 12 * 3_600_000);
    if (!s.working || s.endMin <= s.startMin) continue;
    const a = Math.max(from, day + s.startMin * 60_000);
    const b = Math.min(to, day + s.endMin * 60_000);
    if (b > a) out.push([a, b]);
  }
  return out;
}

/** How much of [a, b] falls in the stretches. */
const within = (stretches: [number, number][], a: number, b: number) => stretches.reduce((sum, [x, y]) => sum + overlap(a, b, x, y), 0);

export interface StatsOptions {
  doneCounts: DoneCounts;
  workday?: Workday;
}

/** The end of a stretch: the open one ends now. */
const endOf = (s: Span, now: number) => s.to ?? now;

export function computeStats(lanes: readonly Lane[], gaps: readonly [number, number][], since: number, from: number, to: number, now: number, o: StatsOptions): Stats {
  const hours = o.doneCounts === 'work-hours' && o.workday ? workingStretches(o.workday, from, to) : undefined;
  const doneOf = (a: number, b: number) => (o.doneCounts === 'never' ? 0 : hours ? within(hours, Math.max(a, from), Math.min(b, to)) : overlap(a, b, from, to));
  let workMs = 0, blockedMs = 0, doneMs = 0;
  const answers: number[] = [];
  const edges: [number, number][] = [];
  let sessions = 0;
  for (const lane of lanes) {
    let worked = false;
    lane.spans.forEach((s, i) => {
      const a = s.from, b = endOf(s, now);
      const band = bandOf(s.state);
      if (band === 'work') {
        const d = overlap(a, b, from, to);
        if (d > 0) {
          workMs += d;
          worked = true;
          edges.push([Math.max(a, from), 1], [Math.min(b, to), -1]);
        }
      } else if (band === 'blocked') blockedMs += overlap(a, b, from, to);
      else if (band === 'done') doneMs += doneOf(a, b);
      // An answer: a stretch asking you, followed straight away by work, ending within the stretch.
      const next = lane.spans[i + 1];
      const asked = band === 'blocked' || (band === 'done' && o.doneCounts !== 'never');
      if (asked && s.to !== undefined && next && next.from === s.to && bandOf(next.state) === 'work' && s.to > from && s.to <= to) {
        answers.push(band === 'done' && hours ? within(workingStretches(o.workday!, a, s.to), a, s.to) : s.to - a);
      }
    });
    if (worked) sessions++;
  }
  // Sessions at once: a sweep over the working stretches.
  edges.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let level = 0, peak = 0, busy = 0, last = 0;
  for (const [t, d] of edges) {
    if (level > 0) busy += t - last;
    level += d;
    last = t;
    peak = Math.max(peak, level);
  }
  const waitingMs = blockedMs + doneMs;
  const stats: Stats = {
    from,
    to,
    workMs,
    blockedMs,
    doneMs,
    waitingMs,
    responses: answers.length,
    peak,
    sessions,
    coveredFrom: Math.max(from, since),
    unrecordedMs: Math.max(0, Math.min(to, since) - from) + gaps.reduce((sum, [a, b]) => sum + overlap(a, b, Math.max(from, since), to), 0),
  };
  if (workMs + waitingMs > 0) stats.share = waitingMs / (workMs + waitingMs);
  if (answers.length) stats.responseMs = median(answers);
  if (busy > 0) stats.parallel = workMs / busy;
  // Today's use, from each session's totals at its first look today.
  if (dayStart(from) === dayStart(now)) {
    const key = dayKey(now);
    let tokens = 0, cost = 0, anyTokens = false, anyCost = false;
    for (const lane of lanes) {
      const base = lane.base?.[key];
      if (!base) continue;
      if (lane.tokens !== undefined && base.tokens !== undefined) {
        tokens += Math.max(0, lane.tokens - base.tokens);
        anyTokens = true;
      }
      if (lane.cost !== undefined && base.cost !== undefined) {
        cost += Math.max(0, lane.cost - base.cost);
        anyCost = true;
      }
    }
    if (anyTokens) stats.tokens = tokens;
    if (anyCost) stats.cost = cost;
  }
  return stats;
}

export function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
