/**
 * `flow/history`: the history of the agents' sessions, made from the agents
 * plugin's `agents/sessions` (which only says what each one is doing now)
 * and kept in the plugin's cache folder. It asks nothing of its own: it
 * looks at the sessions whenever they change (Kiosko wakes it a moment
 * after) and once a minute.
 *
 * It runs while a widget of it can come on a panel, as every source does.
 * For a record without holes when no panel shows it, the user can turn on
 * **Watch for alerts without a widget** for it (Settings → Data sources):
 * then it, and the agents' sessions, run all the time (see the README for
 * what that costs).
 */
import { createFormatters, defineSource, t, type Alert, type Infer, type Workday } from '@kiosko/sdk';
import { demoHistory } from './demo.ts';
import { compact, emptyHistory, LIMITS, observe, sessionsIn, stateNow } from './history.ts';
import { each, fill, L, LOCALES, pick } from './i18n.ts';
import { fileOf, liveFileOf, loadHistory, loadWeek, saveHistory, saveWeek, saveWeekSync, weekFileOf } from './store.ts';
import { HISTORY, SESSIONS, WEEK, type History } from './types.ts';
import { aggregate, emptyWeek, fold, liveJson, weekJson, type WeekData, type WeekStore } from './week.ts';
import { demoWeek } from './demo.ts';

const HOUR = 3_600_000;

export const historyOptions = t.object({
  keepMs: t.duration({
    default: 48 * HOUR,
    min: 24 * HOUR,
    max: 7 * 24 * HOUR,
    label: L('Keep the history for', 'Guardar la historia durante', 'Verlauf aufbewahren für', '历史保留时长', '歷史保留時長'),
    help: L(
      'In RAM: a reboot forgets it. Two days let today be compared with yesterday.',
      'En RAM: al reiniciar el equipo se olvida. Con dos días, hoy se compara con ayer.',
      'Im RAM: Ein Neustart vergisst ihn. Mit zwei Tagen lässt sich heute mit gestern vergleichen.',
      '保存在内存中：重启电脑后清空。保留两天即可将今天与昨天比较。',
      '保存在記憶體中：重新開機後清空。保留兩天即可將今天與昨天比較。',
    ),
  }),
  waitAlertMs: t.duration({
    default: 0,
    label: L('Alert when one waits for you longer than', 'Avisar cuando una te espere más de', 'Hinweis, wenn eine länger wartet als', '等待你超过此时长时提醒', '等待你超過此時長時提醒'),
    help: L(
      'A permission prompt or a question, on every screen. 0: never.',
      'Un permiso o una pregunta, en todas las pantallas. 0: nunca.',
      'Eine Berechtigungsabfrage oder eine Frage, auf jedem Bildschirm. 0: nie.',
      '权限请求或提问，会显示在所有屏幕上。0：从不。',
      '權限請求或提問，會顯示在所有螢幕上。0：從不。',
    ),
  }),
});

export type HistoryOptions = Infer<typeof historyOptions>;

interface Kept {
  h?: History;
  loaded: boolean;
}

const kept = new Map<string, Kept>();

/** The week's summary of each data file: loaded once, written when an hour closes, its hour going on every few minutes. */
interface KeptWeek {
  w?: WeekStore;
  loaded: boolean;
  /** When the hour going on was last written, and as far as what. */
  liveAt: number;
  liveTo: number;
}

const weeks = new Map<string, KeptWeek>();

/** How often the hour going on is written down, at most: what a power cut or a kill can lose of it. */
export const LIVE_EVERY_MS = 10 * 60_000;

export function forgetHistory(): void {
  kept.clear();
  weeks.clear();
}

/** The hour going on, as far as it got, at once: when the process ends (Kiosko quits, or the isolated process goes to sleep). */
export function flushWeeks(): void {
  for (const [file, k] of weeks) {
    const live = k.w?.live;
    if (!file || !live || live.rec <= 0 || live.to <= k.liveTo) continue;
    try {
      saveWeekSync(liveFileOf(file), liveJson(live));
      k.liveTo = live.to;
    } catch {
      // A data folder that can't be written: nothing to do on the way out.
    }
  }
}

let exitHooked = false;
const hookExit = () => {
  if (exitHooked) return;
  exitHooked = true;
  process.once('exit', flushWeeks);
};

/** One look: the history loaded the first time, moved on with the sessions, written when it changed; the week's summary moved on with it. */
export async function readHistory(opts: { cacheDir: string; dataDir?: string; profile?: string; now: number; sessions: unknown; keepMs: number; gapMs?: number; workday?: Workday }): Promise<History> {
  const file = fileOf(opts.cacheDir, opts.profile);
  let k = kept.get(file);
  if (!k) kept.set(file, (k = { loaded: false }));
  if (!k.loaded) {
    k.h = await loadHistory(file);
    k.loaded = true;
  }
  const limits = { ...LIMITS, keepMs: opts.keepMs, gapMs: opts.gapMs ?? LIMITS.gapMs };
  const h = (k.h ??= emptyHistory(opts.now));
  observe(h, sessionsIn(opts.sessions), opts.now, limits);
  compact(h, opts.now, limits);
  try {
    await saveHistory(file, JSON.stringify(h));
  } catch {
    // A cache folder that can't be written: the history still lives in memory.
  }
  // A copy: the next look changes the kept one in place.
  const out = structuredClone(h);
  await weekOf(h, opts);
  return out;
}

/**
 * The heat map's cells, from the summary the history keeps (it runs first:
 * `flow/week` reads `flow/history`). Rounded to whole minutes, so the data
 * changes, and the heat map is painted again, at most about once a minute,
 * not at every look of the history.
 */
export async function readWeek(opts: { dataDir?: string; profile?: string; now: number; weeks: number }): Promise<WeekData> {
  const file = opts.dataDir ? weekFileOf(opts.dataDir, opts.profile) : '';
  let w = weeks.get(file)?.w;
  // Not made yet in this process (the history hasn't looked): what is on disk, read only.
  if (!w && file) w = await loadWeek(file);
  return roundWeek(aggregate(w ?? emptyWeek(), opts.now, opts.weeks));
}

const toMin = (s: number) => Math.round(s / 60) * 60;
function roundWeek(d: WeekData): WeekData {
  return { ...d, cells: d.cells.map((c) => ({ ...c, rec: toMin(c.rec), work: toMin(c.work), blk: toMin(c.blk), done: toMin(c.done), doneW: toMin(c.doneW) })) };
}

/** The week's summary moved on to this look: the hours closed written when one closed, the hour going on every ten minutes. */
async function weekOf(h: History, opts: { dataDir?: string; profile?: string; workday?: Workday }): Promise<WeekStore> {
  const file = opts.dataDir ? weekFileOf(opts.dataDir, opts.profile) : '';
  let k = weeks.get(file);
  if (!k) weeks.set(file, (k = { loaded: false, liveAt: 0, liveTo: 0 }));
  if (!k.loaded) {
    k.w = file ? await loadWeek(file) : undefined;
    k.loaded = true;
  }
  const w = (k.w ??= emptyWeek());
  const closed = fold(w, h, opts.workday);
  if (!file) return w;
  hookExit();
  try {
    if (closed) await saveWeek(file, weekJson(w));
    const live = w.live;
    if (live && live.rec > 0 && live.to > k.liveTo && (closed || h.at - k.liveAt >= LIVE_EVERY_MS)) {
      await saveWeek(liveFileOf(file), liveJson(live));
      k.liveAt = h.at;
      k.liveTo = live.to;
    }
  } catch {
    // A data folder that can't be written: the summary lives on in memory.
  }
  return w;
}

const STATE_ASKS = {
  permission: L('permission', 'permiso', 'Berechtigung', '权限', '權限'),
  waiting: L('question', 'pregunta', 'Frage', '提问', '提問'),
};
const WAITS = L('{project} is waiting for you', '{project} te espera', '{project} wartet auf dich', '{project} 在等你', '{project} 在等你');

/** A warning for each session blocked on you longer than `waitAlertMs`. */
export function historyAlerts(h: History | undefined, o: HistoryOptions, now: number): Alert[] {
  if (!h || h.demo || !o.waitAlertMs) return [];
  const out: Alert[] = [];
  for (const lane of h.lanes) {
    const open = stateNow(lane);
    if (!open || (open.state !== 'permission' && open.state !== 'waiting')) continue;
    if (now - open.from < o.waitAlertMs) continue;
    const ask = STATE_ASKS[open.state];
    out.push({
      id: `wait-${lane.id.replace(/[^a-z0-9]/gi, '').slice(0, 40)}-${open.from}`,
      level: 'warn',
      icon: 'bell',
      source: L('Agents', 'Agentes', 'Agenten', '智能体', '代理'),
      title: each((lang) => fill(pick(WAITS, lang), { project: lane.project || lane.provider })),
      text: each((lang, locale) => `${pick(ask, lang)} · ${createFormatters({ locale, now }).duration(now - open.from)}`),
    });
  }
  return out;
}

export const historySource = defineSource({
  id: 'history',
  name: L('Agents’ history', 'Historia de los agentes', 'Verlauf der Agenten', '智能体历史', '代理歷史'),
  description: L(
    'What each AI agent session did over the last hours (working, waiting for you, finished, idle), from the agents plugin’s sessions, kept in RAM. Nothing of what the sessions say.',
    'Qué hizo cada sesión de agente IA en las últimas horas (trabajar, esperarte, terminar, nada), a partir de las sesiones del plugin de agentes, guardado en RAM. Nada de lo que dicen las sesiones.',
    'Was jede KI-Agenten-Sitzung in den letzten Stunden tat (arbeiten, auf dich warten, fertig, untätig), aus den Sitzungen des Agenten-Plugins, im RAM gehalten. Nichts von dem, was die Sitzungen sagen.',
    '每个 AI 智能体会话在过去几小时做了什么（工作、等你、完成、空闲），取自智能体插件的会话，保存在内存中。不含会话的任何内容。',
    '每個 AI 代理工作階段在過去幾小時做了什麼（工作、等你、完成、閒置），取自代理外掛的工作階段，保存在記憶體中。不含工作階段的任何內容。',
  ),
  sources: [SESSIONS],
  options: historyOptions,
  intervalMs: 60_000,
  minIntervalMs: 30_000,
  timeoutMs: 20_000,
  background: true,
  read: (ctx) =>
    readHistory({
      cacheDir: ctx.cacheDir,
      ...(ctx.dataDir ? { dataDir: ctx.dataDir } : {}),
      ...(ctx.profile ? { profile: ctx.profile } : {}),
      now: ctx.now,
      sessions: ctx.sources?.[SESSIONS],
      keepMs: ctx.options.keepMs,
      gapMs: Math.max(LIMITS.gapMs, 3 * ctx.intervalMs),
      workday: ctx.workday,
    }),
  alerts: ({ data, options, now }) => historyAlerts(data, options, now),
  demo: ({ now }): History => demoHistory(now),
});

export { HISTORY, LOCALES };

export const weekOptions = t.object({
  weeks: t.integer({
    default: 4,
    min: 1,
    max: 8,
    label: L('Weeks in the heat map', 'Semanas del mapa de calor', 'Wochen in der Heatmap', '热力图的周数', '熱力圖的週數'),
    help: L(
      'Added up by weekday and hour. An hourly summary of the last eight weeks is kept on disk, so a reboot doesn’t forget it.',
      'Sumadas por día de la semana y hora. Se guarda en disco un resumen por hora de las últimas ocho semanas, así que reiniciar no lo borra.',
      'Nach Wochentag und Stunde zusammengezählt. Eine stündliche Zusammenfassung der letzten acht Wochen wird auf der Festplatte gehalten, ein Neustart vergisst sie nicht.',
      '按星期和小时累计。最近八周的每小时摘要保存在磁盘上，重启不会丢失。',
      '按星期和小時累計。最近八週的每小時摘要保存在磁碟上，重新開機不會遺失。',
    ),
  }),
});

export type WeekSourceOptions = Infer<typeof weekOptions>;

export const weekSource = defineSource({
  id: 'week',
  name: L('Agents’ weeks', 'Semanas de los agentes', 'Wochen der Agenten', '智能体的各周', '代理的各週'),
  description: L(
    'The hourly summary of the agents’ history, added up by weekday and hour over the last weeks, for the heat map. Kept on disk, eight weeks at most.',
    'El resumen por hora de la historia de los agentes, sumado por día de la semana y hora en las últimas semanas, para el mapa de calor. Guardado en disco, ocho semanas como mucho.',
    'Die stündliche Zusammenfassung des Agentenverlaufs, nach Wochentag und Stunde über die letzten Wochen zusammengezählt, für die Heatmap. Auf der Festplatte, höchstens acht Wochen.',
    '智能体历史的每小时摘要，按星期和小时累计最近几周，用于热力图。保存在磁盘上，最多八周。',
    '代理歷史的每小時摘要，按星期和小時累計最近幾週，用於熱力圖。保存在磁碟上，最多八週。',
  ),
  // The history makes the summary at each look; this only adds it up, after it (and when it changes).
  sources: [HISTORY],
  options: weekOptions,
  intervalMs: 60_000,
  minIntervalMs: 30_000,
  timeoutMs: 20_000,
  read: (ctx) => readWeek({ ...(ctx.dataDir ? { dataDir: ctx.dataDir } : {}), ...(ctx.profile ? { profile: ctx.profile } : {}), now: (ctx.sources?.[HISTORY] as History | undefined)?.at ?? ctx.now, weeks: ctx.options.weeks }),
  demo: ({ now }): WeekData => demoWeek(now, 5 * 7),
});

export { WEEK };
