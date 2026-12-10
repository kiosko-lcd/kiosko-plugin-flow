import type { Localized, PluralForms } from '@kiosko/sdk';
import { L } from './i18n.ts';
import type { Band } from './types.ts';

export const BAND_LABEL: Record<Band, Localized> = {
  work: L('Working', 'Trabajando', 'Arbeitet', '工作中', '工作中'),
  blocked: L('Blocked on you', 'Bloqueada por ti', 'Wartet auf dich', '等你处理', '等你處理'),
  done: L('Done, awaiting a task', 'Terminada, sin encargo', 'Fertig, ohne Auftrag', '完成，待新任务', '完成，待新任務'),
  idle: L('Idle', 'Parada', 'Untätig', '空闲', '閒置'),
};

/** Shorter, for the legend of a narrow tile. */
export const BAND_SHORT: Record<Band, Localized> = {
  work: L('Working', 'Trabaja', 'Arbeitet', '工作', '工作'),
  blocked: L('Blocked', 'Bloqueada', 'Blockiert', '阻塞', '阻塞'),
  done: L('Done', 'Terminada', 'Fertig', '完成', '完成'),
  idle: L('Idle', 'Parada', 'Untätig', '空闲', '閒置'),
};

export const ASK: Record<'permission' | 'waiting' | 'ready', Localized> = {
  permission: L('permission', 'permiso', 'Berechtigung', '权限', '權限'),
  waiting: L('question', 'pregunta', 'Frage', '提问', '提問'),
  ready: L('finished', 'terminó', 'fertig', '已完成', '已完成'),
};

export const T = {
  waitingForYou: L('Waiting for you', 'Te esperan', 'Warten auf dich', '在等你', '在等你'),
  nobody: L('Nobody is waiting for you', 'Nadie te espera', 'Niemand wartet auf dich', '没有人在等你', '沒有人在等你'),
  noSessions: L('No agent sessions in these hours', 'Sin sesiones de agentes en estas horas', 'Keine Agenten-Sitzungen in diesen Stunden', '这几个小时没有智能体会话', '這幾個小時沒有代理工作階段'),
  now: L('now', 'ahora', 'jetzt', '现在', '現在'),
  noRecord: L('no record', 'sin registro', 'keine Aufzeichnung', '无记录', '無紀錄'),
  today: L('Today', 'Hoy', 'Heute', '今天', '今天'),
  lastHours: L('Last {n} h', 'Últimas {n} h', 'Letzte {n} h', '最近 {n} 小时', '最近 {n} 小時'),
  sinceTime: L('since {t}', 'desde {t}', 'seit {t}', '自 {t} 起', '自 {t} 起'),
  yesterday: L('yesterday {v}', 'ayer {v}', 'gestern {v}', '昨天 {v}', '昨天 {v}'),
  // The figures.
  waiting: L('Waiting for you', 'Esperándote', 'Wartet auf dich', '等你的时间', '等你的時間'),
  waitingSplit: L('blocked {b} · done {d}', 'bloq. {b} · term. {d}', 'blockiert {b} · fertig {d}', '阻塞 {b} · 完成 {d}', '阻塞 {b} · 完成 {d}'),
  waitingBlocked: L('blocked on prompts and questions', 'en permisos y preguntas', 'bei Abfragen und Fragen', '因权限和提问阻塞', '因權限和提問阻塞'),
  share: L('{p} of agent time', '{p} del tiempo de agente', '{p} der Agentenzeit', '占智能体时间 {p}', '占代理時間 {p}'),
  work: L('Agents working', 'Agentes trabajando', 'Agenten arbeiten', '智能体工作', '代理工作'),
  response: L('Your response', 'Tu respuesta', 'Deine Antwortzeit', '你的响应', '你的回應'),
  responseNone: L('no answers yet', 'aún sin respuestas', 'noch keine Antworten', '尚无回应', '尚無回應'),
  parallel: L('At once', 'A la vez', 'Gleichzeitig', '同时', '同時'),
  parallelSub: L('peak {n}', 'máximo {n}', 'Spitze {n}', '峰值 {n}', '峰值 {n}'),
  cost: L('Cost today', 'Coste de hoy', 'Kosten heute', '今日费用', '今日費用'),
  costWindow: L('Tokens', 'Tokens', 'Tokens', 'Token', 'Token'),
  tokens: L('{n} tokens', '{n} tokens', '{n} Tokens', '{n} token', '{n} token'),
  atList: L('at API list prices', 'a precio de API', 'zu API-Listenpreisen', '按 API 标价', '按 API 牌價'),
  none: L('—', '—', '—', '—', '—'),
  // The detail of a session.
  started: L('started {t}', 'empezó {t}', 'begann {t}', '{t} 开始', '{t} 開始'),
  endedAt: L('ended {t}', 'terminó {t}', 'endete {t}', '{t} 结束', '{t} 結束'),
  stateFor: L('{state} for {d}', '{state} desde hace {d}', '{state} seit {d}', '{state} {d}', '{state} {d}'),
  branch: L('branch {b}', 'rama {b}', 'Branch {b}', '分支 {b}', '分支 {b}'),
  tapLane: L('Tap a lane', 'Toca un carril', 'Tippe auf eine Spur', '点按一条泳道', '點按一條泳道'),
  marks: L('PR · error · compaction', 'PR · error · compactación', 'PR · Fehler · Verdichtung', 'PR · 错误 · 压缩', 'PR · 錯誤 · 壓縮'),
  sessionN: L('Session {n}', 'Sesión {n}', 'Sitzung {n}', '会话 {n}', '工作階段 {n}'),
} satisfies Record<string, Localized>;

export const COUNT: Record<string, Record<string, PluralForms>> = {
  answers: { en: { one: 'median of {n} answer', other: 'median of {n} answers' }, es: { one: 'mediana de {n} respuesta', other: 'mediana de {n} respuestas' }, de: { one: 'Median aus {n} Antwort', other: 'Median aus {n} Antworten' }, 'zh-Hans': { other: '{n} 次回应的中位数' }, 'zh-Hant': { other: '{n} 次回應的中位數' } },
  sessions: { en: { one: '{n} session', other: '{n} sessions' }, es: { one: '{n} sesión', other: '{n} sesiones' }, de: { one: '{n} Sitzung', other: '{n} Sitzungen' }, 'zh-Hans': { other: '{n} 个会话' }, 'zh-Hant': { other: '{n} 個工作階段' } },
  more: { en: { one: '+{n} more', other: '+{n} more' }, es: { one: '+{n} más', other: '+{n} más' }, de: { one: '+{n} weitere', other: '+{n} weitere' }, 'zh-Hans': { other: '另 {n} 个' }, 'zh-Hant': { other: '另 {n} 個' } },
};
