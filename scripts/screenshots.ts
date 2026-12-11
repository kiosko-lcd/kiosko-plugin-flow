/**
 * The pictures of the README and the store (docs/*.png), painted by Kiosko's
 * own compositor with the sample data (a made-up morning of six sessions on
 * made-up projects, and five made-up weeks for the heat map) at the sizes
 * panels have: the 1920×462 bar, a 1280×308 one, a middle panel, an ESP32,
 * nobody waiting, no sessions yet, after a reboot, a session (or a cell)
 * tapped, and light and dark themes.
 *
 *   node --conditions=source scripts/screenshots.ts
 *   SHOTS=timeline-bar node --conditions=source scripts/screenshots.ts   # only those whose file starts so
 *   OUT=/tmp/x node --conditions=source scripts/screenshots.ts           # somewhere else than docs/
 *   HISTORY_FILE=<history.json> OUT=<private folder> …                   # a real history instead (keep those private)
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Registry, composePage, composeWidget, normalize } from '@kiosko/core';
import { themeById, type PluginDefinition } from '@kiosko/sdk';
import core from '@kiosko/plugin-core';
import plugin from '../src/index.ts';
import { demoHistory, demoWeek, type DemoCase } from '../src/demo.ts';
import { HISTORY, WEEK, type History } from '../src/types.ts';

const real = process.env.HISTORY_FILE ? (JSON.parse(readFileSync(process.env.HISTORY_FILE, 'utf8')) as History) : undefined;
const now = real ? real.at : Date.parse('2026-12-09T11:42:00');
const out = process.env.OUT ?? new URL('../docs/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });

/** The timeline's cases, and the week's: `young`, two days of record (no conclusions yet); any other, five weeks. */
type Case = DemoCase | 'young';
const historyFor = (which: Case) => (real ? real : demoHistory(now, which === 'young' ? 'morning' : which));
const weekFor = (which: Case) => demoWeek(now, which === 'young' ? 2 : 5 * 7);

/** The plugin with its widgets' sample data swapped for another case. */
function withCase(which: Case): PluginDefinition {
  return { ...plugin, widgets: (plugin.widgets ?? []).map((w) => ({ ...w, demo: () => ({ sources: w.id === 'week' ? { [WEEK]: weekFor(which) } : { [HISTORY]: historyFor(which) } }) })) };
}

const registries = new Map<Case, Registry>();
const registryFor = (which: Case) => {
  let r = registries.get(which);
  if (!r) {
    r = new Registry();
    r.add(core);
    r.add(withCase(which));
    registries.set(which, r);
  }
  return r;
};

const only = process.env.SHOTS;
// file, width, height, locale, case, theme, options, view (the week's files are of flow/week)
const shots: [string, number, number, string, Case, string, Record<string, unknown>?, Record<string, unknown>?][] = [
  ['week.png', 1280, 308, 'en', 'morning', 'midnight'],
  ['week-bar.png', 1920, 462, 'es', 'morning', 'midnight'],
  ['week-bar-paper.png', 1920, 462, 'en', 'morning', 'paper'],
  ['week-middle.png', 800, 480, 'es', 'morning', 'midnight'],
  ['week-response.png', 800, 480, 'zh-Hans', 'morning', 'graphite', { metric: 'response' }],
  ['week-work-hours.png', 1280, 308, 'de', 'morning', 'aurora', { metric: 'work', hours: 'work' }],
  ['week-small.png', 320, 240, 'es', 'morning', 'midnight'],
  ['week-esp32.png', 172, 320, 'es', 'morning', 'midnight'],
  ['week-ink.png', 1280, 308, 'de', 'morning', 'ink'],
  ['week-young.png', 1280, 308, 'es', 'young', 'midnight'],
  ['week-detail.png', 1920, 462, 'es', 'morning', 'midnight', {}, { cell: 33 }],
  ['timeline.png', 1280, 308, 'en', 'morning', 'midnight'],
  ['timeline-bar.png', 1920, 462, 'es', 'morning', 'midnight'],
  ['timeline-bar-paper.png', 1920, 462, 'es', 'morning', 'paper'],
  ['timeline-bar-en.png', 1920, 462, 'en', 'morning', 'graphite', { labels: 'project-model' }],
  ['timeline-middle.png', 800, 480, 'es', 'morning', 'midnight'],
  ['timeline-small.png', 320, 240, 'es', 'morning', 'midnight'],
  ['timeline-esp32.png', 172, 320, 'es', 'morning', 'midnight'],
  ['timeline-nobody.png', 1280, 308, 'es', 'nobody', 'midnight'],
  ['timeline-empty.png', 1280, 308, 'es', 'empty', 'midnight'],
  ['timeline-rebooted.png', 1280, 308, 'es', 'rebooted', 'paper'],
  ['timeline-ink.png', 1280, 308, 'de', 'morning', 'ink'],
  ['timeline-detail.png', 1280, 308, 'es', 'morning', 'midnight', {}, { lane: 'demo-shop', branch: 'main' }],
];
for (const [file, width, height, locale, which, themeId, options, view] of shots) {
  if (only && !file.startsWith(only)) continue;
  const theme = themeById(themeId);
  const cfg = normalize({ locale, theme: themeId });
  const type = file.startsWith('week') ? 'flow/week' : 'flow/timeline';
  const r = view
    ? tapped(cfg, registryFor(which), theme, width, height, view, type, options)
    : composeWidget({ cfg, registry: registryFor(which), theme, type, width, height, now, ...(options ? { options } : {}) });
  writeFileSync(join(out, file), r.canvas.toBuffer('image/png'));
  console.log(join(out, file));
}

/** The widget as a tap leaves it: a session in detail. */
function tapped(cfg: ReturnType<typeof normalize>, registry: Registry, theme: ReturnType<typeof themeById>, width: number, height: number, view: Record<string, unknown>, type: string, options: Record<string, unknown> = {}) {
  const inst = { id: 'w', type, options };
  const page = { id: 'p', name: 'p', grid: { cols: 1, rows: 1, gap: 0, padding: 0 }, gravity: 'none' as const, background: { color: theme.colors.bg }, tiles: [{ id: 't', x: 0, y: 0, w: 1, h: 1, widgets: [inst], rotateMs: 0, chrome: 'auto' as const }] };
  return composePage({ cfg, screen: { width, height, pixelShift: { enabled: false, amplitude: 0, periodMs: 1 } }, page: page as never, theme, registry, now, working: true, dataOf: () => undefined, sourcesOf: () => ({}), preview: true, demo: true, demoOptions: true, noShift: true, touch: true, viewOf: () => view } as never);
}
