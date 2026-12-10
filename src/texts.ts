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

/** The heat map of the week (week-widget.ts). */
export const W = {
  waiting: L('Agent time waiting for you, per hour', 'Tiempo de agente esperándote, por hora', 'Agentenzeit, die auf dich wartet, pro Stunde', '每小时等你的智能体时间', '每小時等你的代理時間'),
  response: L('Your median response', 'Tu respuesta mediana', 'Deine mittlere Antwortzeit', '你的响应时间中位数', '你的回應時間中位數'),
  work: L('Agent time working, per hour', 'Tiempo de agente trabajando, por hora', 'Arbeitszeit der Agenten pro Stunde', '每小时智能体工作时间', '每小時代理工作時間'),
  perHour: L('{v} min/h', '{v} min/h', '{v} Min./h', '{v} 分钟/时', '{v} 分鐘/時'),
  sinceDay: L('since {d}', 'desde el {d}', 'seit {d}', '自 {d} 起', '自 {d} 起'),
  hoursRange: L('{a}–{b} h', '{a}–{b} h', '{a}–{b} Uhr', '{a}–{b} 时', '{a}–{b} 時'),
  noAnswers: L('no answers', 'sin respuestas', 'keine Antworten', '无回应', '無回應'),
  noRecordYet: L('No record yet: the map fills in hour by hour', 'Aún sin registro: el mapa se llena hora a hora', 'Noch keine Aufzeichnung: Die Karte füllt sich Stunde um Stunde', '尚无记录：热力图会逐小时填充', '尚無紀錄：熱力圖會逐小時填充'),
  tooSmall: L('Too small for the week', 'Demasiado pequeño para la semana', 'Zu klein für die Woche', '太小，无法显示一周', '太小，無法顯示一週'),
  // What the cells say, in words.
  peak: L('Waits for you most: {when} · {v}', 'Lo que más te espera: {when} · {v}', 'Am meisten wartet auf dich: {when} · {v}', '最常等你的时候：{when} · {v}', '最常等你的時候：{when} · {v}'),
  fastest: L('You answer fastest {fast}: {a} ({b} {slow})', 'Respondes antes {fast}: {a} ({b} {slow})', 'Du antwortest {fast} am schnellsten: {a} ({b} {slow})', '你{fast}回应最快：{a}（{slow} {b}）', '你{fast}回應最快：{a}（{slow} {b}）'),
  day: L('The day that waits most: {day} · {v} (others {o})', 'El día que más te esperan: {day} · {v} (resto, {o})', 'Am meisten wartet es {day}: {v} (sonst {o})', '等你最多的一天：{day} · {v}（其他 {o}）', '等你最多的一天：{day} · {v}（其他 {o}）'),
  calm: L('Little waits for you: {v} on average', 'Poco te espera: {v} de media', 'Wenig wartet auf dich: {v} im Schnitt', '很少等你：平均 {v}', '很少等你：平均 {v}'),
  more: L('Conclusions after a week of record: {n} of {need} days', 'Conclusiones tras una semana de registro: {n} de {need} días', 'Schlüsse nach einer Woche Aufzeichnung: {n} von {need} Tagen', '记录满一周后给出结论：已有 {n}/{need} 天', '紀錄滿一週後給出結論：已有 {n}/{need} 天'),
  // The detail of a cell.
  record: L('Record: {d} in {w} of {n} weeks', 'Registro: {d} en {w} de {n} semanas', 'Aufzeichnung: {d} in {w} von {n} Wochen', '记录：{n} 周中的 {w} 周，共 {d}', '紀錄：{n} 週中的 {w} 週，共 {d}'),
  split: L('blocked {b} · finished {f}', 'bloqueada {b} · terminada {f}', 'blockiert {b} · fertig {f}', '阻塞 {b} · 完成 {f}', '阻塞 {b} · 完成 {f}'),
  tapCell: L('Tap a cell for its detail', 'Toca una celda para ver su detalle', 'Tippe auf eine Zelle für Details', '点按单元格查看详情', '點按儲存格查看詳情'),
} satisfies Record<string, Localized>;

export const PART: Record<'morning' | 'afternoon' | 'evening', Localized> = {
  morning: L('in the morning', 'por la mañana', 'vormittags', '上午', '上午'),
  afternoon: L('in the afternoon', 'por la tarde', 'nachmittags', '下午', '下午'),
  evening: L('in the evening', 'por la noche', 'abends', '晚上', '晚上'),
};

export const WEEKS: Record<string, PluralForms> = {
  en: { one: 'last week', other: 'last {n} weeks' },
  es: { one: 'última semana', other: 'últimas {n} semanas' },
  de: { one: 'letzte Woche', other: 'letzte {n} Wochen' },
  'zh-Hans': { other: '最近 {n} 周' },
  'zh-Hant': { other: '最近 {n} 週' },
};
