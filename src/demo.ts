/**
 * Sample data for the gallery, the editor, the tests and docs/: a made-up
 * morning of six agent sessions on made-up projects, from 08:40 to now,
 * three of them waiting for you (a permission prompt, a question, a
 * finished task) and one stopped on a quota. Relative to `now`, so it looks
 * the same whenever it is painted.
 */
import { dayKey, dayStart } from './history.ts';
import type { History, Lane, Mark, SpanState } from './types.ts';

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

export type DemoCase = 'morning' | 'nobody' | 'empty' | 'rebooted';

/** The sample history at `now`. `nobody`: no one waiting; `empty`: no sessions yet; `rebooted`: the record starts 50 minutes ago. */
export function demoHistory(now: number, which: DemoCase = 'morning'): History {
  const since = which === 'rebooted' ? now - 50 * MIN : Math.min(now - 190 * MIN, dayStart(now));
  const h: History = { v: 1, since, at: now, gaps: [], lanes: [], demo: true };
  if (which === 'empty') return h;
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
