/**
 * Your AI coding agents, seen for productivity: a lane per session over the
 * last hours, who is waiting for you now, and today's figures that show the
 * real bottleneck: how much agent time is lost waiting for you. Made from
 * the agents plugin's sessions (`agents/sessions`), kept as a history in
 * RAM; it reads nothing of what the sessions say.
 */
import { definePlugin } from '@kiosko/sdk';
import { L, LANGUAGES } from './i18n.ts';
import { historySource } from './source.ts';
import { SESSIONS } from './types.ts';
import { VERSION } from './version.ts';
import { timeline } from './widget.ts';

export { historySource } from './source.ts';
export { timeline } from './widget.ts';

export default definePlugin({
  id: 'flow',
  name: L('Agents’ flow', 'Flujo de los agentes', 'Fluss der Agenten', '智能体工作流', '代理工作流'),
  version: VERSION,
  description: L(
    'Your AI coding agents seen for productivity: a lane per session over the last hours (working, blocked on you, finished and waiting for your next task, idle), who is waiting for you right now and since when, and today’s figures that show the real bottleneck: how much agent time is lost waiting for you, your response time, how many work at once and what it cost. Made from the AI agents plugin’s sessions; nothing of what they say is read.',
    'Tus agentes de programación con IA vistos para la productividad: un carril por sesión en las últimas horas (trabajando, bloqueada por ti, terminada esperando tu siguiente encargo, parada), quién te espera ahora y desde cuándo, y las cifras de hoy que muestran el cuello de botella real: cuánto tiempo de agente se pierde esperándote, tu tiempo de respuesta, cuántas trabajan a la vez y cuánto ha costado. A partir de las sesiones del plugin Agentes IA; no se lee nada de lo que dicen.',
    'Deine KI-Coding-Agenten aus Sicht der Produktivität: eine Spur pro Sitzung über die letzten Stunden (arbeitet, wartet auf dich, fertig und wartet auf den nächsten Auftrag, untätig), wer gerade auf dich wartet und seit wann, und die Zahlen von heute, die den echten Engpass zeigen: wie viel Agentenzeit mit Warten auf dich verloren geht, deine Antwortzeit, wie viele gleichzeitig arbeiten und was es gekostet hat. Aus den Sitzungen des Plugins KI-Agenten; nichts von dem, was sie sagen, wird gelesen.',
    '从生产力角度看你的 AI 编程智能体：过去几小时每个会话一条泳道（工作中、等你处理、完成并等待新任务、空闲），现在谁在等你、等了多久，以及显示真正瓶颈的今日数字：有多少智能体时间浪费在等你上、你的响应时间、同时有几个在工作、花了多少钱。数据来自“AI 智能体”插件的会话；不读取会话的任何内容。',
    '從生產力角度看你的 AI 程式設計代理：過去幾小時每個工作階段一條泳道（工作中、等你處理、完成並等待新任務、閒置），現在誰在等你、等了多久，以及顯示真正瓶頸的今日數字：有多少代理時間浪費在等你上、你的回應時間、同時有幾個在工作、花了多少錢。資料來自「AI 代理」外掛的工作階段；不讀取工作階段的任何內容。',
  ),
  author: 'Loksly',
  license: 'MIT',
  homepage: 'https://github.com/kiosko-lcd/kiosko-plugin-flow#readme',
  repository: 'https://github.com/kiosko-lcd/kiosko-plugin-flow',
  icon: 'chart-gantt',
  sdk: '^0.2.24',
  platforms: ['linux', 'darwin', 'win32'],
  languages: LANGUAGES,
  // The agents plugin's sessions, read through Kiosko (Kiosko 0.2.17 and later); a tap shows a session (0.2.24).
  requires: [SESSIONS, 'source-deps'],
  // git only on a tap, for the branch of the session tapped (`git branch --show-current`, read only).
  permissions: { exec: ['git'], sources: [SESSIONS] },
  resources: {
    memoryMb: 15,
    cpu: 'low',
    note: L(
      'A look at the sessions when they change and once a minute; the history is a few dozen kilobytes in RAM.',
      'Una mirada a las sesiones cuando cambian y una vez por minuto; la historia son unas decenas de kilobytes en RAM.',
      'Ein Blick auf die Sitzungen, wenn sie sich ändern, und einmal pro Minute; der Verlauf sind ein paar Dutzend Kilobyte im RAM.',
      '会话变化时以及每分钟查看一次；历史记录只占内存中几十 KB。',
      '工作階段變化時以及每分鐘查看一次；歷史紀錄只占記憶體中幾十 KB。',
    ),
  },
  widgets: [timeline],
  sources: [historySource],
  templates: [
    {
      id: 'flow',
      name: L('Agents’ flow', 'Flujo de los agentes', 'Fluss der Agenten', '智能体工作流', '代理工作流'),
      icon: 'chart-gantt',
      wide: [{ x: 0, y: 0, w: 1, h: 1, widgets: ['timeline'] }],
    },
  ],
});
