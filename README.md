# kiosko-plugin-flow

Your AI coding agents, seen for productivity. The [agents plugin](https://github.com/kiosko-lcd/kiosko-plugin-agents) shows who needs you now; this one shows **where the time goes**: a lane per session over the last hours, each stretch by what it meant for you (**working**, **blocked on you**, **finished and waiting for your next task**, **idle**), who is waiting for you right now and since when, and today's figures that show the real bottleneck: **how much agent time is lost waiting for you**, your response time, how many sessions work at once and what it cost.

It reads the agents plugin's sessions through Kiosko and keeps their history in RAM. **Nothing of what a session says or does** (its messages, its commands, its files) is read, kept or shown.

A plugin for [Kiosko](https://github.com/kiosko-lcd/kiosko), the widget mosaic for small USB LCD panels.

![The flow on a 1920×462 bar](docs/timeline-bar.png)

## Install

In Kiosko, **Plugins → Install from npm** → `kiosko-plugin-flow`. Or from a terminal:

```sh
npm install --prefix ~/.config/kiosko/plugins kiosko-plugin-flow
```

(macOS: `~/Library/Application Support/Kiosko/plugins`, Windows: `%APPDATA%\Kiosko\plugins`.)

It needs **Kiosko 0.2.24** or later and the **AI agents** plugin (`kiosko-plugin-agents`), set up as its README says (the hook, or the agents' own files): the editor offers to install it. Then add **Agents' flow** to a page, or **New page → Agents' flow**.

## What it shows

### Agents' flow — `flow/timeline`

On a wide tile (a 1920×462 bar, 1280×308), three parts:

- **Left, what claims you now**: the sessions waiting for you, **those blocked on you first** (a permission or a question holds work back), then the finished ones, each group the longest wait first, the first one big, with its project, what it asks (*permission*, *question*, or *finished*) and for how long. Empty: *Nobody is waiting for you*.
- **Middle, the lanes**: a row per session of the last hours (1 to 8, 3 by default), the line of **now** on the right. Its stretches:

  | | |
  |---|---|
  | thin green bar | **Working** |
  | full amber bar | **Blocked on you**: a permission prompt or a question |
  | hatched amber bar | **Finished, awaiting a task**: it ended its turn and waits for your next one |
  | grey hairline | **Idle**: just started, or stopped on an API error (a quota, the network) |
  | faint hatch over every lane | **No record**: before the record starts, and while nothing looked (see below) |

  Small marks: a diamond when it opened a **PR**, a red cross for an **API error**, a tick for a **compaction** of its context. A lane is labelled with its project (and its model, if you like, or nothing). With more sessions than fit, the most relevant (those asking you, then those working, then the latest to end) and **+N more**; drawn in the order they started, so a lane doesn't jump.
- **Right, the figures** of today (or of the hours shown):
  - **Time waiting for you**, the headline: agent time blocked on you plus agent time finished and waiting for a task, the two apart, and **what part of the agents' time** that is, with a bar of the three;
  - **Agent time working** (two sessions for an hour are two hours) and how many sessions;
  - **Your response time**: the median from a session asking you to it going on, and of how many answers;
  - **Sessions at once**: on average while any works, and the peak;
  - **Cost today** and tokens, at API list prices, when the agents plugin knows them (Claude Code's transcripts; not what a subscription costs).

  Yesterday's figure next to today's only when the record covers yesterday up to this time: after a reboot there is none, and none is made up.

On a middle panel (800×480, 480×320) the lanes on top, the queue and two figures under them; on a small one (an ESP32's 172×320, 320×240) the queue and the headline figure.

**Colour never alone**: working is a thin bar, blocked a full one, finished a hatched one, idle a hairline, so the lanes read on an e-ink panel (*Ink* theme) and for colour-blind eyes (green and amber are close for some). Amber is what waits for you, as in the agents, cats and office widgets.

On a touch screen **a tap on a lane** (or on a row of the queue) shows that session: its project, how long it has been in its state, its branch (from `git`, asked then), agent and model, when it started, its cost and tokens, its PR, its error. Another tap goes back. **Urgent** while a session is blocked on you (it doesn't take its tile unless you turn *Keep the tile while urgent* on).

| | |
|---|---|
| ![Bar, paper theme](docs/timeline-bar-paper.png) | ![A session tapped](docs/timeline-detail.png) |
| ![Middle panel](docs/timeline-middle.png) | ![After a reboot](docs/timeline-rebooted.png) |
| ![ESP32](docs/timeline-esp32.png) ![320×240](docs/timeline-small.png) | ![Ink](docs/timeline-ink.png) |

Options:

| | |
|---|---|
| Hours shown | 1–8 (3). |
| Figures of | Today, or the hours shown. |
| A finished session waits for you | **In my working hours** (the working week of Settings; the default), always, or never. Blocked ones always count: a session sitting finished at night is not time lost, a permission prompt is. |
| Lane labels | Project, project and model, or none (numbers only, for a panel others see). |
| Show cost | On by default. |
| Figures | Which, in which order, as many as fit. |
| Projects, Agents | Filters: `shop-*`, `!infra`, `claude, codex`. |
| Lanes at most | 0: as many as fit. |

## The history

The agents plugin only says what each session is doing **now** and since when. This plugin's source, `flow/history`, keeps the stretches:

- It **looks** at the sessions whenever they change (Kiosko wakes it a moment after) and once a minute, and writes a stretch when a state changes, at the time the session says it changed.
- A session's **current stretch is known from its `since`**, even from before the first look: a session that has been waiting for a permission for forty minutes when Kiosko starts shows forty minutes of amber.
- **No look for over 3 minutes** (Kiosko stopped, nothing needed the history) is a **gap**: nothing is drawn or counted there, except a state that `since` says went on through it.
- It keeps **48 hours** (an option, 1–7 days), at most 60 sessions and 400 stretches each, merged and trimmed as it goes: a few to a few dozen kilobytes in a normal day (a synthetic day of eight sessions changing state every four minutes, around the clock, is 160 kB).
- It is kept in the plugin's **cache folder**, which on Linux is in RAM (`$XDG_RUNTIME_DIR`): it lives through Kiosko's restarts and the plugin's process going to sleep, and **a reboot forgets it**, which is fine: the lanes say *no record* before it starts and the figures *since 10:52*. Nothing goes to disk, nothing leaves the machine.

### When nobody looks

Like every Kiosko source, the history runs **while a widget of it can come on a panel**: on the page shown, in a rotation, on a page a tap reaches. On a page that never comes up, or with no widget at all, it stops, and that time is a gap.

For **a record without holes**, turn on **Watch for alerts without a widget** for *Agents' history* (Settings → Data sources). Then it, and the agents plugin's sessions it reads, run all the time. What that costs, measured (see *Tested*): the history's own work is a fraction of a millisecond to a few milliseconds a look (once a minute and on each change: seconds of CPU a day), but it keeps the plugin's own process awake (about 165 MB resident, mostly Node's own, for a plugin that is not Kiosko's) and the agents' sessions running. That is why it is **off by default**, as Kiosko's rule is not to spend on what is not seen; turn it on if you want yesterday compared with today. The same switch turns on the alert below.

### An alert, if you like

*Alert when one waits for you longer than* (0, off, by default): a warning on every screen when a session has been blocked on you (a permission prompt, a question) longer than that, with its project and how long.

## What it does on your machine

- **Reads** the agents plugin's sessions through Kiosko (`permissions.sources: agents/sessions`): of each, its id, agent, project and folder, state and since when, model, tokens, cost, PR number, API error kind and last compaction. Never its `detail`, files or anything it says.
- **Writes** one file, `history.json`, in its cache folder (RAM).
- **Runs `git branch --show-current`** in a session's folder, read only, when you tap that session, to show its branch (kept ten minutes). Nothing else, never otherwise.
- **Network**: none.

## Tested

- The tests: the history (backfill from `since`, transitions, gaps, sessions that end and come back, API errors, marks, today's totals across midnight, compaction and bounds, the clock going back), each figure with its edge cases (nothing at all, open stretches, unanswered asks, finished sessions in and out of working hours, a record started late), the history file across a restart, a broken one, a folder that can't be written; every size and language painting inside its box, the queue's rows never overlapping, taps.
- `kiosko plugins check` and `kiosko plugins audit`: clean. `kiosko plugins check --resources`: 8.9 MB settled with its sample data, 2.8 ms a paint (1920×462 and 1280×308), a core 0.3 % busy; it declares 15 MB.
- **End to end** in a Kiosko 0.2.29 sandbox with the author's real sessions, read only (`scripts/e2e-sandbox.sh`): see below.

### End to end

`scripts/e2e-sandbox.sh`: this plugin and the agents plugin linked into a Kiosko sandbox, the agents plugin reading the hook's and Claude Code's folders by absolute path with `reap` off (it writes nothing there), a virtual 1920×462 bar, in four phases on the same sandbox folder: the bar shown for 11 minutes; no widget with the background switch on, 4; neither, 4; the bar again, 1.

On 10 December 2026 from 17:57 (CET), with two real Claude Code sessions (one working, one finished and waiting for a task for an hour and a half):

- **The lanes and the queue** right from the first look: the finished session's hatched lane drawn back to when it finished (16:31, from its `since`), *no record* before 17:57, the session that was working green, the queue with the finished one and its wait growing minute by minute; the figures *Today · since 17:57*.
- **Restarts** of Kiosko between phases (under a minute) are not gaps; the four minutes with neither widget nor switch are, drawn as *no record*, while the working session's lane goes on through them, as its `since` says.
- **The history file**: under 1 kB for those two sessions.
- **CPU**, Kiosko and the plugin's process together: **1.97 %** of one core with the 1920×462 bar shown (painting and encoding it every minute and on each change, most of it Kiosko's), **0.53 %** with no widget and the background switch on (the agents plugin's sessions and this history, running for a record without holes), **0 %** with neither.
- **Memory**: the plugin's isolated process 150–185 MB resident (a Node process of its own; its cap is 286 MB), Kiosko from sources 200–400 MB.

Not tried live: a permission prompt or a question (none came up during the run; the tests and the sample data cover them), a reboot (the tests cover a missing history), the alert, and a tap on a real touch screen (the tests tap).

## Credits and licences

Claude Code, Codex, Gemini CLI, Antigravity and the rest are their makers'; this plugin only reads what the agents plugin gives Kiosko. See NOTICE.

## Development

```sh
npm test                                          # the tests
npm run check                                     # types
node --conditions=source scripts/screenshots.ts   # docs/*.png from the sample data (made-up projects)
scripts/e2e-sandbox.sh <kiosko checkout> <port> [agents plugin checkout] [minutes]   # live, in a Kiosko sandbox, with your sessions
```

## License

MIT (see LICENSE and NOTICE).
