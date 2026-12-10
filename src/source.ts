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
import { defineSource, t, type Alert, type Infer } from '@kiosko/sdk';
import { demoHistory } from './demo.ts';
import { compact, emptyHistory, LIMITS, observe, sessionsIn, stateNow } from './history.ts';
import { each, fill, L, LOCALES, pick } from './i18n.ts';
import { fileOf, loadHistory, saveHistory } from './store.ts';
import { HISTORY, SESSIONS, type History } from './types.ts';
import { createFormatters } from '@kiosko/sdk';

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

export function forgetHistory(): void {
  kept.clear();
}

/** One look: the history loaded the first time, moved on with the sessions, written when it changed. */
export async function readHistory(opts: { cacheDir: string; profile?: string; now: number; sessions: unknown; keepMs: number; gapMs?: number }): Promise<History> {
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
  return structuredClone(h);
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
      ...(ctx.profile ? { profile: ctx.profile } : {}),
      now: ctx.now,
      sessions: ctx.sources?.[SESSIONS],
      keepMs: ctx.options.keepMs,
      gapMs: Math.max(LIMITS.gapMs, 3 * ctx.intervalMs),
    }),
  alerts: ({ data, options, now }) => historyAlerts(data, options, now),
  demo: ({ now }): History => demoHistory(now),
});

export { HISTORY, LOCALES };
