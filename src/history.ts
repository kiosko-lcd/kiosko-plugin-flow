/**
 * The history of the sessions: the agents plugin only says what each session
 * is doing now and since when; this keeps the stretches (state, from, to) of
 * every session seen in the last day or two, so a lane can be drawn and a
 * day added up. Pure functions: the source (source.ts) calls `observe` on
 * every look and keeps the result in its cache folder (store.ts).
 *
 * What is known and what is not, honestly:
 *
 * - A session's current stretch is known from its `since`, even before the
 *   first look (a session asking for permission for forty minutes when
 *   Kiosko starts shows forty minutes of amber).
 * - Between two looks a state that came and went is lost: the looks come
 *   when the agents plugin's data changes (a fraction of a second after the
 *   hook writes) and at least once a minute, so little is.
 * - With no look for longer than `gapMs` (Kiosko stopped, nothing needed
 *   the history), the stretch is a gap: nothing is drawn there and nothing
 *   is counted, except a state that `since` says went on through it.
 */
import { bandOf, spanStateOf, type History, type Lane, type SessionIn, type Span } from './types.ts';

export interface HistoryLimits {
  /** How long stretches are kept. */
  keepMs: number;
  /** No look for longer than this is a gap. */
  gapMs: number;
  /** Lanes kept at most (live ones first, then the latest ended). */
  maxLanes: number;
  /** Stretches kept at most per lane (the oldest go first). */
  maxSpans: number;
  /** Marks kept at most per lane. */
  maxMarks: number;
}

export const LIMITS: HistoryLimits = { keepMs: 48 * 3_600_000, gapMs: 3 * 60_000, maxLanes: 60, maxSpans: 400, maxMarks: 40 };

export const emptyHistory = (now: number): History => ({ v: 1, since: now, at: now, gaps: [], lanes: [] });

/** Local midnight of the day `t` falls in. */
export function dayStart(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** `YYYY-MM-DD` of the local day `t` falls in. */
export function dayKey(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const num = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);
const STATES = new Set(['permission', 'waiting', 'ready', 'active', 'idle']);

/** The sessions in the agents plugin's data, only the fields read here; anything that isn't a session is left out. */
export function sessionsIn(data: unknown): SessionIn[] | undefined {
  const list = (data as { sessions?: unknown } | undefined)?.sessions;
  if (!Array.isArray(list)) return undefined;
  const out: SessionIn[] = [];
  for (const x of list as Record<string, unknown>[]) {
    if (!x || typeof x !== 'object' || typeof x.session_id !== 'string' || !STATES.has(x.state as string) || typeof x.since !== 'number') continue;
    if (x.startsAt !== undefined) continue; // a meeting tile, not a session
    const s: SessionIn = { session_id: x.session_id, provider: typeof x.provider === 'string' ? x.provider : 'agent', state: x.state as SessionIn['state'], project: typeof x.project === 'string' ? x.project : '', since: x.since };
    if (typeof x.cwd === 'string') s.cwd = x.cwd;
    if (typeof x.model === 'string') s.model = x.model;
    if (typeof x.apiError === 'string' && x.apiError) s.apiError = x.apiError;
    const started = num(x.started), tokens = num(x.tokens), cost = num(x.cost), compactAt = num(x.compactAt);
    if (started !== undefined) s.started = started;
    if (tokens !== undefined) s.tokens = tokens;
    if (cost !== undefined) s.cost = cost;
    if (compactAt !== undefined) s.compactAt = compactAt;
    const pr = x.pr as { number?: unknown } | undefined;
    if (pr && typeof pr.number === 'number') s.pr = { number: pr.number };
    out.push(s);
  }
  return out;
}

/**
 * One more look at the sessions: the history moved on to `now`. `sessions`
 * undefined (the agents plugin has nothing yet, or is failing) changes
 * nothing, so the time until it comes back becomes a gap if it is long.
 * Changes `h` in place and returns it.
 */
export function observe(h: History, sessions: SessionIn[] | undefined, now: number, limits: HistoryLimits = LIMITS): History {
  if (!sessions) return h;
  if (now < h.at) now = h.at; // the clock went back: hold it
  const gap = now - h.at > limits.gapMs;
  const lastLook = h.at;
  if (gap) h.gaps.push([lastLook, now]);
  const byId = new Map(h.lanes.map((l) => [l.id, l]));
  const seen = new Set<string>();
  const today = dayKey(now);
  const midnight = dayStart(now);

  for (const s of sessions) {
    if (seen.has(s.session_id)) continue;
    seen.add(s.session_id);
    const state = spanStateOf(s);
    // `since` is when the hook's state began; an API error has no time of its own: it is seen now.
    const since = state === 'error' ? now : Math.min(s.since, now);
    let lane = byId.get(s.session_id);
    const fresh = !lane;
    if (!lane) {
      lane = { id: s.session_id, provider: s.provider, project: s.project, spans: [{ state, from: Math.max(since, now - limits.keepMs) }], marks: [], alive: true };
      h.lanes.push(lane);
      byId.set(lane.id, lane);
    } else {
      const open = lane.spans.at(-1);
      if (!lane.alive) {
        // Back after it was gone (resumed): a new stretch from when it came back.
        lane.alive = true;
        delete lane.endedAt;
        lane.spans.push({ state, from: Math.max(since, open?.to ?? since) });
      } else if (!open || open.to !== undefined) {
        lane.spans.push({ state, from: Math.max(since, open?.to ?? since) });
      } else if (gap) {
        // The same state, and `since` says it began before the gap: it went on through it.
        if (open.state !== state || since > lastLook) {
          open.to = lastLook;
          lane.spans.push({ state, from: Math.max(since, lastLook) });
        }
      } else if (open.state !== state) {
        const t = since > open.from && since <= now ? since : now;
        open.to = t;
        lane.spans.push({ state, from: t });
      }
    }
    // What it is, as of now.
    lane.provider = s.provider;
    lane.project = s.project;
    if (s.cwd) lane.cwd = s.cwd;
    if (s.model) lane.model = s.model;
    if (s.started !== undefined) lane.started = s.started;
    // Marks: a PR opened, an API error, a compaction.
    if (s.pr && lane.pr !== s.pr.number) {
      if (!fresh) lane.marks.push({ kind: 'pr', at: now });
      lane.pr = s.pr.number;
    }
    if (s.apiError && !lane.apiError && !fresh) lane.marks.push({ kind: 'error', at: now });
    if (s.apiError) lane.apiError = s.apiError;
    else delete lane.apiError;
    if (s.compactAt !== undefined && s.compactAt !== lane.compactAt) {
      if (s.compactAt > now - limits.keepMs && s.compactAt <= now) lane.marks.push({ kind: 'compact', at: s.compactAt });
      lane.compactAt = s.compactAt;
    }
    // Today's use starts from the totals at the first look today: zero for a session that started today.
    lane.base ??= {};
    if (!lane.base[today]) {
      lane.base[today] =
        !fresh && lane.tokens !== undefined
          ? { tokens: lane.tokens, ...(lane.cost !== undefined ? { cost: lane.cost } : {}) }
          : (s.started ?? s.since) >= midnight
            ? { tokens: 0, cost: 0 }
            : { ...(s.tokens !== undefined ? { tokens: s.tokens } : {}), ...(s.cost !== undefined ? { cost: s.cost } : {}) };
    }
    if (s.tokens !== undefined) lane.tokens = s.tokens;
    if (s.cost !== undefined) lane.cost = s.cost;
  }

  // The ones no longer listed ended: at the last look if a gap hides when.
  for (const lane of h.lanes) {
    if (!lane.alive || seen.has(lane.id)) continue;
    const end = gap ? lastLook : now;
    const open = lane.spans.at(-1);
    if (open && open.to === undefined) open.to = Math.max(open.from, end);
    lane.alive = false;
    lane.endedAt = end;
  }
  h.at = now;
  return compact(h, now, limits);
}

/** Old stretches, marks, gaps and lanes dropped; neighbouring stretches of one state merged; within the limits. */
export function compact(h: History, now: number, limits: HistoryLimits = LIMITS): History {
  const cut = now - limits.keepMs;
  h.gaps = h.gaps.filter(([, to]) => to > cut).slice(-200);
  const keepDays = new Set([dayKey(now), dayKey(dayStart(now) - 1)]);
  for (const lane of h.lanes) {
    const spans: Span[] = [];
    for (const s of lane.spans) {
      if (s.to !== undefined && s.to <= cut) continue;
      if (s.from < cut) s.from = cut;
      if (s.to !== undefined && s.to < s.from) s.to = s.from;
      const prev = spans.at(-1);
      if (prev && prev.state === s.state && prev.to === s.from) {
        if (s.to === undefined) delete prev.to;
        else prev.to = s.to;
        continue;
      }
      if (s.to === s.from && s !== lane.spans.at(-1)) continue; // nothing long
      spans.push(s);
    }
    lane.spans = spans.slice(-limits.maxSpans);
    lane.marks = lane.marks.filter((m) => m.at > cut).slice(-limits.maxMarks);
    if (lane.base) for (const k of Object.keys(lane.base)) if (!keepDays.has(k)) delete lane.base[k];
  }
  h.lanes = h.lanes.filter((l) => l.alive || l.spans.length);
  if (h.lanes.length > limits.maxLanes) {
    const last = (l: Lane) => (l.alive ? Infinity : (l.endedAt ?? l.spans.at(-1)?.to ?? 0));
    const kept = new Set([...h.lanes].sort((a, b) => last(b) - last(a)).slice(0, limits.maxLanes));
    h.lanes = h.lanes.filter((l) => kept.has(l));
  }
  return h;
}

/** The state of a lane now (its open stretch), or undefined when it ended. */
export function stateNow(lane: Lane) {
  const open = lane.spans.at(-1);
  return lane.alive && open && open.to === undefined ? open : undefined;
}

/** Is it a history this version can read? */
export function isHistory(x: unknown): x is History {
  const h = x as History | undefined;
  return !!h && h.v === 1 && typeof h.since === 'number' && typeof h.at === 'number' && Array.isArray(h.gaps) && Array.isArray(h.lanes) && h.lanes.every((l) => l && typeof l.id === 'string' && Array.isArray(l.spans) && Array.isArray(l.marks));
}

export { bandOf };
