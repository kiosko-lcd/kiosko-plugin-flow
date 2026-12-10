/**
 * Sample data for the gallery, the editor, the tests and docs/: a made-up
 * morning of six agent sessions on made-up projects, from 08:40 to now,
 * three of them waiting for you (a permission prompt, a question, a
 * finished task) and one stopped on a quota. Relative to `now`, so it looks
 * the same whenever it is painted.
 */
import { dayKey, dayStart } from './history.ts';
import type { History, Lane, Mark, SpanState } from './types.ts';
import { aggregate, emptyWeek, hourStart, nextHour, type Bucket, type WeekData } from './week.ts';

const MIN = 60_000;

type Step = [SpanState, number];

interface Plan {
  id: string;
  provider: string;
  project: string;
  model: string;
  /** Minutes before now that it started. */
  ago: number;
  steps: Step[];
  /** Ended this many minutes before now (its last step ends there). */
  ended?: number;
  marks?: [Mark['kind'], number][];
  tokens: number;
  cost: number;
  pr?: number;
  apiError?: string;
}

// Each plan's steps add up to `ago` (or `ago - ended`); the last one is still going unless it ended.
const PLANS: Plan[] = [
  {
    id: 'demo-shop',
    provider: 'claude',
    project: 'shop-web',
    model: 'claude-opus-4-5',
    ago: 182,
    steps: [['idle', 2], ['active', 34], ['waiting', 9], ['active', 41], ['permission', 3], ['active', 22], ['ready', 31], ['active', 28], ['permission', 12]],
    marks: [['compact', 70], ['pr', 40]],
    tokens: 6_840_000,
    cost: 9.42,
    pr: 214,
  },
  {
    id: 'demo-payments',
    provider: 'codex',
    project: 'payments-api',
    model: 'gpt-5-codex',
    ago: 128,
    steps: [['idle', 1], ['active', 26], ['ready', 6], ['active', 44], ['permission', 2], ['active', 49]],
    tokens: 3_120_000,
    cost: 4.05,
  },
  {
    id: 'demo-manual',
    provider: 'claude',
    project: 'user-manual',
    model: 'claude-sonnet-4-5',
    ago: 96,
    steps: [['idle', 1], ['active', 18], ['waiting', 14], ['active', 38], ['ready', 25]],
    tokens: 1_410_000,
    cost: 1.12,
  },
  {
    id: 'demo-mobile',
    provider: 'agy',
    project: 'mobile-app',
    model: 'gemini-3-pro',
    ago: 175,
    ended: 64,
    steps: [['idle', 3], ['active', 29], ['permission', 18], ['active', 37], ['ready', 24]],
    tokens: 2_050_000,
    cost: 2.31,
  },
  {
    id: 'demo-infra',
    provider: 'claude',
    project: 'infra',
    model: 'claude-opus-4-5',
    ago: 58,
    steps: [['idle', 2], ['active', 21], ['permission', 1], ['active', 30], ['waiting', 4]],
    marks: [['compact', 12]],
    tokens: 2_380_000,
    cost: 3.6,
  },
  {
    id: 'demo-migration',
    provider: 'claude',
    project: 'db-migration',
    model: 'claude-haiku-4-5',
    ago: 41,
    steps: [['idle', 1], ['active', 23], ['error', 17]],
    marks: [['error', 17]],
    tokens: 640_000,
    cost: 0.38,
    apiError: 'rate_limit',
  },
  {
    id: 'demo-early',
    provider: 'claude',
    project: 'shop-web',
    model: 'claude-sonnet-4-5',
    ago: 182,
    ended: 129,
    steps: [['active', 22], ['ready', 9], ['active', 15], ['ready', 7]],
    tokens: 820_000,
    cost: 0.71,
  },
];

export type DemoCase = 'morning' | 'nobody' | 'empty' | 'rebooted' | 'young';

/**
 * The sample history at `now`. `nobody`: no one waiting; `empty`: no
 * sessions yet, no weeks; `rebooted`: the record starts 50 minutes ago (the
 * weeks, on disk, are still there); `young`: the morning, and only two days
 * of weeks.
 */
export function demoHistory(now: number, which: DemoCase = 'morning'): History {
  const since = which === 'rebooted' ? now - 50 * MIN : Math.min(now - 190 * MIN, dayStart(now));
  const h: History = { v: 1, since, at: now, gaps: [], lanes: [], demo: true };
  if (which === 'empty') return h;
  h.week = demoWeek(now, which === 'young' ? 2 : 5 * 7);
  const today = dayKey(now);
  for (const p of PLANS) {
    let t = now - p.ago * MIN;
    const lane: Lane = { id: p.id, provider: p.provider, project: p.project, model: p.model, started: t, spans: [], marks: [], alive: p.ended === undefined, tokens: p.tokens, cost: p.cost, base: { [today]: { tokens: 0, cost: 0 } } };
    const steps = which === 'nobody' && p.ended === undefined ? [...p.steps.slice(0, -1), ['active', p.steps.at(-1)![1]] as Step] : p.steps;
    steps.forEach(([state, min], i) => {
      const last = i === steps.length - 1;
      const to = t + min * MIN;
      lane.spans.push(last && lane.alive ? { state, from: t } : { state, from: t, to });
      t = to;
    });
    if (!lane.alive) lane.endedAt = t;
    for (const [kind, ago] of p.marks ?? []) lane.marks.push({ kind, at: now - ago * MIN });
    if (p.pr) lane.pr = p.pr;
    if (p.apiError && which !== 'nobody') lane.apiError = p.apiError;
    h.lanes.push(lane);
  }
  if (which === 'rebooted') {
    for (const lane of h.lanes) {
      lane.spans = lane.spans.filter((s) => (s.to ?? now) > since || s.to === undefined);
      for (const s of lane.spans) if (s.from < since && s.to !== undefined) s.from = since;
    }
    h.lanes = h.lanes.filter((l) => l.spans.length);
  }
  if (which === 'nobody') {
    for (const lane of h.lanes) delete lane.apiError;
  }
  return h;
}

/** A small deterministic noise (mulberry32), so the sample weeks look the same every time. */
function noise(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Made-up weeks for the heat map: `days` days back from `now`, the computer
 * on from 07:00 to midnight (the nights, no record), agents at work on
 * weekdays from 8 to 19; on Tuesdays from 9 to 11 they wait for you most
 * (a planning meeting, say), and after lunch a little; you answer slowly in
 * the morning and fast in the afternoon. Saturdays a little, Sundays nothing.
 */
export function demoWeek(now: number, days: number, weeks = 4): WeekData {
  const rnd = noise(42);
  const store = emptyWeek();
  const start = hourStart(dayStart(now) - (days - 1) * 24 * 3_600_000);
  const cur = hourStart(now);
  for (let t = start; t <= cur; t = nextHour(t)) {
    const d = new Date(t);
    const hour = d.getHours(), dow = (d.getDay() + 6) % 7; // 0 Monday
    if (hour < 7) continue; // the computer is off: no record
    const rec = t === cur ? Math.round((now - t) / 1000) : 3600;
    const k = rec / 3600;
    const j = (x: number) => Math.max(0, Math.round(x * (0.7 + rnd() * 0.6) * k * 60));
    const b: Bucket = { t, to: t === cur ? now : nextHour(t), rec, work: 0, blk: 0, done: 0, doneW: 0, rb: [], rd: [] };
    const weekday = dow < 5;
    if (weekday && hour >= 8 && hour < 19) {
      const lunch = hour === 13;
      b.work = j(lunch ? 15 : 55);
      b.blk = j(dow === 1 && hour >= 9 && hour < 11 ? 22 : hour === 14 || hour === 15 ? 9 : 3);
      b.done = j(dow === 1 && hour >= 9 && hour < 11 ? 12 : lunch ? 25 : 6);
      b.doneW = hour >= 9 && hour < 17 ? b.done : 0; // the default working hours
      const answers = Math.round(1 + rnd() * 3);
      for (let i = 0; i < answers; i++) {
        const typical = hour < 14 ? 7 : hour < 19 ? 2.5 : 4; // minutes
        b.rb.push(Math.round(typical * 60 * (0.5 + rnd())));
        if (rnd() < 0.5) b.rd.push(Math.round(typical * 60 * 1.4 * (0.5 + rnd())));
      }
    } else if (weekday && hour >= 20 && hour < 23 && rnd() < 0.3) {
      b.work = j(25);
      b.done = j(30);
      b.rb.push(Math.round(5 * 60 * (0.5 + rnd())));
    } else if (dow === 5 && hour >= 10 && hour < 13 && rnd() < 0.6) {
      b.work = j(20);
      b.blk = j(2);
      b.done = j(25);
    }
    store.buckets.set(t, b);
  }
  store.upTo = cur;
  return aggregate(store, now, weeks);
}
