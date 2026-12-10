/**
 * Where everything goes, and which sessions and figures make it: pure, so
 * `render` and `tap` agree on what is where, and the tests can check it
 * without painting.
 *
 * - **Wide** (a bar, 1920×462 or 1280×308): what claims you now on the
 *   left, a lane per session in the middle, today's figures on the right.
 * - **Middle** (a 480×320 or 800×480 panel): the lanes on top, the queue and
 *   two figures under them.
 * - **Small** (an ESP32's 172×320 or 320×240): the queue and one figure.
 */
import { matchFilter, type Box } from '@kiosko/sdk';
import { stateNow } from './history.ts';
import { bandOf, type Lane } from './types.ts';

export type Mode = 'wide' | 'middle' | 'small';

export interface Plan {
  mode: Mode;
  queue: Box;
  lanes?: Box;
  figures: Box;
  /** Gap between the parts. */
  gap: number;
}

export function planOf(box: Box): Plan {
  const gap = Math.round(Math.max(6, Math.min(28, box.w * 0.018)));
  if (box.w >= 720 && box.h >= 150 && box.w / box.h >= 1.9) {
    const qw = Math.round(Math.min(420, Math.max(190, box.w * 0.21)));
    const fw = Math.round(Math.min(440, Math.max(200, box.w * 0.23)));
    return {
      mode: 'wide',
      gap,
      queue: { x: box.x, y: box.y, w: qw, h: box.h },
      lanes: { x: box.x + qw + gap, y: box.y, w: box.w - qw - fw - 2 * gap, h: box.h },
      figures: { x: box.x + box.w - fw, y: box.y, w: fw, h: box.h },
    };
  }
  if (box.w >= 400 && box.h >= 220) {
    const lh = Math.round(box.h * 0.56);
    const bottom = box.h - lh - gap;
    const half = Math.round((box.w - gap) / 2);
    return {
      mode: 'middle',
      gap,
      lanes: { x: box.x, y: box.y, w: box.w, h: lh },
      queue: { x: box.x, y: box.y + lh + gap, w: half, h: bottom },
      figures: { x: box.x + half + gap, y: box.y + lh + gap, w: box.w - half - gap, h: bottom },
    };
  }
  // Small: the queue on top, one figure under it (beside it when it is wide and short).
  if (box.w > box.h * 1.6) {
    const fw = Math.round(box.w * 0.42);
    return { mode: 'small', gap, queue: { x: box.x, y: box.y, w: box.w - fw - gap, h: box.h }, figures: { x: box.x + box.w - fw, y: box.y, w: fw, h: box.h } };
  }
  const fh = Math.round(Math.min(box.h * 0.4, Math.max(60, box.w * 0.55)));
  return { mode: 'small', gap, queue: { x: box.x, y: box.y, w: box.w, h: box.h - fh - gap }, figures: { x: box.x, y: box.y + box.h - fh, w: box.w, h: fh } };
}

export interface LaneFilter {
  projects: readonly string[];
  agents: readonly string[];
}

export const passes = (lane: Lane, f: LaneFilter) => matchFilter([lane.project, lane.cwd ?? ''].filter(Boolean), f.projects as string[]) && matchFilter(lane.provider, f.agents as string[]);

/** A lane did something in [from, to]: it worked, or waited for you (idle all along is no news). */
const busyIn = (lane: Lane, from: number, now: number) => lane.spans.some((s) => (s.to ?? now) > from && bandOf(s.state) !== 'idle');

/**
 * The lanes to draw, at most `max`: the live ones first (those asking you
 * before those working), then the latest to end; drawn in the order they
 * started, so a lane doesn't jump when another comes or goes. `hidden` is
 * how many were left out.
 */
export function lanesShown(lanes: readonly Lane[], from: number, now: number, max: number): { shown: Lane[]; hidden: number } {
  const candidates = lanes.filter((l) => (l.alive || (l.endedAt ?? 0) > from) && (busyIn(l, from, now) || l.alive));
  const rank = (l: Lane) => {
    const open = stateNow(l);
    const band = open ? bandOf(open.state) : undefined;
    return (band === 'blocked' ? 4 : band === 'done' ? 3 : band === 'work' ? 2 : l.alive ? 1 : 0) * 1e15 + (l.alive ? now : (l.endedAt ?? 0));
  };
  const picked = [...candidates].sort((a, b) => rank(b) - rank(a)).slice(0, Math.max(0, max));
  const first = (l: Lane) => l.started ?? l.spans[0]?.from ?? 0;
  picked.sort((a, b) => first(a) - first(b) || a.id.localeCompare(b.id));
  return { shown: picked, hidden: candidates.length - picked.length };
}

export interface Waiting {
  lane: Lane;
  /** permission, waiting (a question) or ready (finished). */
  state: 'permission' | 'waiting' | 'ready';
  since: number;
}

/**
 * Who waits for you now: first the sessions blocked on you (a permission or a
 * question: they hold work back), then the finished ones, each the longest
 * first. Finished ones only when they count (see DoneCounts).
 */
export function queueOf(lanes: readonly Lane[], includeDone: boolean): Waiting[] {
  const out: Waiting[] = [];
  for (const lane of lanes) {
    const open = stateNow(lane);
    if (!open) continue;
    if (open.state === 'permission' || open.state === 'waiting' || (open.state === 'ready' && includeDone)) out.push({ lane, state: open.state, since: open.from });
  }
  const blocked = (w: Waiting): number => (w.state === 'ready' ? 1 : 0);
  return out.sort((a, b) => blocked(a) - blocked(b) || a.since - b.since || a.lane.id.localeCompare(b.lane.id));
}

/** The lanes' rows inside the lanes' box: the label column, the plot, the rows and the axis. */
export interface LanesGeometry {
  legend: Box;
  labels: Box;
  plot: Box;
  axis: Box;
  rowH: number;
  /** Rows that fit. */
  fit: number;
  text: number;
}

export function lanesGeometry(box: Box, count: number, showLabels: boolean): LanesGeometry {
  const text = Math.round(Math.max(9, Math.min(17, box.h * 0.05, box.w * 0.024)));
  const legendH = Math.round(text * 1.7);
  const axisH = Math.round(text * 1.6);
  const bodyH = Math.max(0, box.h - legendH - axisH);
  const minRow = Math.max(10, text * 1.15);
  const fit = Math.max(1, Math.floor(bodyH / minRow));
  const n = Math.max(1, Math.min(count, fit));
  const rowH = Math.min(Math.max(minRow, text * 2.6), bodyH / n);
  const labelW = showLabels ? Math.round(Math.min(220, Math.max(text * 5, box.w * 0.2))) : Math.round(text * 2.2);
  return {
    legend: { x: box.x, y: box.y, w: box.w, h: legendH },
    labels: { x: box.x, y: box.y + legendH, w: labelW, h: bodyH },
    plot: { x: box.x + labelW + Math.round(text * 0.6), y: box.y + legendH, w: Math.max(10, box.w - labelW - Math.round(text * 0.6) - Math.round(text * 1.2)), h: bodyH },
    axis: { x: box.x + labelW, y: box.y + legendH + bodyH, w: box.w - labelW, h: axisH },
    rowH,
    fit,
    text,
  };
}

/** A lane's model in a few letters: `claude-opus-4-5` → `opus 4.5`, `gpt-5-codex` stays. */
export function shortModel(model: string | undefined): string {
  if (!model) return '';
  return model
    .replace(/^claude-/, '')
    .replace(/-(\d+)-(\d+)(?:-\d{8})?$/, ' $1.$2')
    .replace(/-\d{8}$/, '');
}
