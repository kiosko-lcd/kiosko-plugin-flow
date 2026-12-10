import type { WeekData } from './week.ts';

/**
 * What the flow plugin passes around: the few fields of the agents plugin's
 * sessions it reads (never what a session says or does: no `detail`, no
 * files), and the history it keeps of them.
 */

/** The agents plugin's session states, from most to least urgent. */
export type SessionState = 'permission' | 'waiting' | 'ready' | 'active' | 'idle';

/**
 * A session as the agents plugin gives it (`agents/sessions`, plugin agents
 * 0.4): only the fields read here. Everything else it carries is ignored.
 */
export interface SessionIn {
  session_id: string;
  provider: string;
  state: SessionState;
  project: string;
  cwd?: string;
  /** When it entered the current state, ms epoch. */
  since: number;
  started?: number;
  model?: string;
  tokens?: number;
  cost?: number;
  apiError?: string;
  compactAt?: number;
  pr?: { number: number };
}

/** The agents plugin's source. */
export const SESSIONS = 'agents/sessions';
/** This plugin's history. */
export const HISTORY = 'flow/history';

/**
 * What a stretch of a lane means for productivity:
 *
 * - `work`: the agent is working (`active`);
 * - `blocked`: it asked you something and stopped: a permission prompt or a question (`permission`, `waiting`);
 * - `done`: it finished its turn and waits for your next task (`ready`);
 * - `idle`: just started, or stopped on an API error, nothing asked.
 */
export type Band = 'work' | 'blocked' | 'done' | 'idle';

export const BANDS: readonly Band[] = ['work', 'blocked', 'done', 'idle'];

/** A session's state, or `error`: stopped on an API error (a quota, the network). */
export type SpanState = SessionState | 'error';

/** One stretch of one state. `to` undefined: still going. */
export interface Span {
  state: SpanState;
  from: number;
  to?: number;
}

/** Something worth a small mark on a lane. */
export interface Mark {
  kind: 'pr' | 'error' | 'compact';
  at: number;
}

/** One session's history. */
export interface Lane {
  id: string;
  provider: string;
  project: string;
  cwd?: string;
  model?: string;
  started?: number;
  spans: Span[];
  marks: Mark[];
  /** Still listed by the agents plugin. */
  alive: boolean;
  /** When it stopped being listed. */
  endedAt?: number;
  /** Its error now, by kind (`rate_limit`…), if any. */
  apiError?: string;
  /** Running totals as the source gives them now. */
  tokens?: number;
  cost?: number;
  /**
   * The totals at the start of each local day it was seen in (day key
   * `YYYY-MM-DD`): today's use is now minus today's base. A session first
   * seen after it started counts from then, not from its start.
   */
  base?: Record<string, { tokens?: number; cost?: number }>;
  /** Its PR's number, once it has one. */
  pr?: number;
  compactAt?: number;
}

/** The history: what `flow/history` gives and keeps in its cache folder. */
export interface History {
  v: 1;
  /** Since when there is a record (the first look after the cache folder was emptied: a reboot). */
  since: number;
  /** The last look. */
  at: number;
  /** Stretches with no look at all (Kiosko stopped, nothing needed the history): [from, to]. */
  gaps: [number, number][];
  lanes: Lane[];
  /** True for the sample data. */
  demo?: boolean;
  /**
   * The heat map's weeks (week.ts), added up by weekday and hour: given by
   * `flow/history` with the history, never kept in its file (the hourly
   * summary is kept apart, on disk).
   */
  week?: WeekData;
}

export const bandOf = (state: SpanState): Band =>
  state === 'active' ? 'work' : state === 'permission' || state === 'waiting' ? 'blocked' : state === 'ready' ? 'done' : 'idle';

/** The state a session's stretch is recorded as: an API error stops it, whatever the hook last said. */
export const spanStateOf = (s: Pick<SessionIn, 'state' | 'apiError'>): SpanState => (s.apiError && s.state !== 'permission' && s.state !== 'waiting' ? 'error' : s.state);
