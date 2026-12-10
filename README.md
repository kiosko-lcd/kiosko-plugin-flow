# kiosko-plugin-flow

Your AI coding agents, seen for productivity. The [agents plugin](https://github.com/kiosko-lcd/kiosko-plugin-agents) shows who needs you now; this one shows **where the time goes**: a lane per session over the last hours, each stretch by what it meant for you (**working**, **blocked on you**, **finished and waiting for your next task**, **idle**), who is waiting for you right now and since when, and today's figures that show the real bottleneck: **how much agent time is lost waiting for you**, your response time, how many sessions work at once and what it cost. And, over the weeks, **when you are the bottleneck**: a heat map by weekday and hour of the agent time waiting for you.

It reads the agents plugin's sessions through Kiosko and keeps their history in RAM, and an hourly summary of the last weeks on disk. **Nothing of what a session says or does** (its messages, its commands, its files) is read, kept or shown.

A plugin for [Kiosko](https://github.com/kiosko-lcd/kiosko), the widget mosaic for small USB LCD panels.

![The flow on a 1920×462 bar](docs/timeline-bar.png)

## Install

In Kiosko, **Plugins → Install from npm** → `kiosko-plugin-flow`. Or from a terminal:

```sh
npm install --prefix ~/.config/kiosko/plugins kiosko-plugin-flow
```

(macOS: `~/Library/Application Support/Kiosko/plugins`, Windows: `%APPDATA%\Kiosko\plugins`.)

It needs **Kiosko 0.2.24** or later and the **AI agents** plugin (`kiosko-plugin-agents`), set up as its README says (the hook, or the agents' own files): the editor offers to install it. Then add **Agents' flow** or **Agents' week** to a page, or **New page → Agents' flow** (or **Agents' week**).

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

### Agents' week — `flow/week`

When, by weekday and hour, your agents sit waiting for you: *"on Tuesdays first thing and after lunch my agents stand still, waiting for me"*. A grid of the seven days by 24 hours (or only your working days and hours, from Settings) over the last weeks (4 by default, 1 to 8: an option of the source *Agents' weeks* in Settings → Data sources), each cell:

- **Time waiting for you** (the default): agent minutes blocked on you (a permission, a question) per hour of record there, plus those finished and waiting for your next task in your working hours (*Finished sessions count*, on by default: a session sitting finished at night is not time lost). Two sessions waiting for half an hour are 60 min/h: it is agent time.
- **Your median response**: how long the answers you gave in that hour had waited (blocked ones, and finished ones in your working hours if they count).
- **Agent time working**, per hour of record.

![The week on a 1920×462 bar](docs/week-bar.png)

How to read it:

- **One hue, in five steps**, the theme's amber (green for time working), each step further from the card than the one before, on dark and light themes alike, so it reads by lightness alone (colour blindness, a grey panel); the scale beside it says what each step is (`≤ 8 min/h` … `40 min/h`, a round top over the busiest cell with at least a quarter of an hour of record). **Zero** is the card's own edge colour; **no record** is hatched, never zero: the hours the computer was off, Kiosko stopped or nothing looked. On an e-ink panel (*Ink*) the steps are squares that grow, no record a slash.
- **Now** is outlined.
- **What it says, in a line each**, once there is **a week of record** (seven days with an hour of record or more; before that it says how many days it has): where it waits for you most (*Waits for you most: Tuesday 9–11 h · 33 min/h*, the busiest cell and the hours next to it that come close), when you answer faster (*You answer fastest in the afternoon: 3 min (8 min in the morning)*, with five answers or more in each part of the day and a clear difference), the weekday that stands out, or that little waits for you. Nothing is said from two days.
- **A tap on a cell** shows it in numbers: its hour, how much record there is of it and in how many of the weeks, time waiting for you (blocked and finished apart), your median answer and of how many, time working. Another tap goes back.

On a bar (1920×462, 1280×308) the scale and the conclusions are beside the grid; on a middle panel (800×480, 480×320) under it, in one line each; on a small one (320×240) the grid alone, and on a tall one (an ESP32's 172×320) with the hours down and the days across. Below 150×100 it says it is too small.

| | |
|---|---|
| ![Paper theme](docs/week-bar-paper.png) | ![A cell tapped](docs/week-detail.png) |
| ![Middle panel](docs/week-middle.png) | ![Your median response](docs/week-response.png) |
| ![Working hours only, time working](docs/week-work-hours.png) | ![Ink](docs/week-ink.png) |
| ![Two days of record: no conclusions yet](docs/week-young.png) | ![320×240](docs/week-small.png) ![ESP32](docs/week-esp32.png) |

Options: **Shows** (time waiting for you, your median response, time working), **Finished sessions count** (on), **Hours** (all day, every day; or my working hours). It adds up every session: the timeline's project and agent filters don't apply to it (the summary is made once, for all).

## The history

The agents plugin only says what each session is doing **now** and since when. This plugin's source, `flow/history`, keeps the stretches:

- It **looks** at the sessions whenever they change (Kiosko wakes it a moment after) and once a minute, and writes a stretch when a state changes, at the time the session says it changed.
- A session's **current stretch is known from its `since`**, even from before the first look: a session that has been waiting for a permission for forty minutes when Kiosko starts shows forty minutes of amber.
- **No look for over 3 minutes** (Kiosko stopped, nothing needed the history) is a **gap**: nothing is drawn or counted there, except a state that `since` says went on through it.
- It keeps **48 hours** (an option, 1–7 days), at most 60 sessions and 400 stretches each, merged and trimmed as it goes: a few to a few dozen kilobytes in a normal day (a synthetic day of eight sessions changing state every four minutes, around the clock, is 160 kB).
- It is kept in the plugin's **cache folder**, which on Linux is in RAM (`$XDG_RUNTIME_DIR`): it lives through Kiosko's restarts and the plugin's process going to sleep, and **a reboot forgets it**, which is fine: the lanes say *no record* before it starts and the figures *since 10:52*. The history doesn't go to disk (only the weeks' hourly summary does, below), and nothing leaves the machine.

### The weeks, on disk

The history is two days long and in RAM; the heat map needs weeks and must outlive a reboot. So the history source also keeps an **hourly summary**, the only thing this plugin writes to disk, in its data folder (`ctx.dataDir`: `~/.config/kiosko/data/flow/` on Linux):

- for each local clock hour of the last **eight weeks**: how much of it there is a record of, and within that the agent time working, blocked on you, finished (and of that, in your working hours), and up to twelve of your answers, as how long each had waited. Hours with no record are not written: they are *no record*, not zero;
- `week.json`, the hours closed, written **when an hour closes** (up to about a hundred kilobytes for eight busy weeks around the clock; a few dozen in a normal week);
- `week-live.json`, **the hour going on** as far as it got (a few hundred bytes), written every ten minutes and when the plugin's process ends. After a restart or a reboot the hour is taken up from there, and only what comes after is added, so nothing is counted twice. What a stop can lose is the last ten minutes of the hour at most (a power cut, or Kiosko quitting, which ends its plugins' processes before they can write), and that time is *no record*;
- hours by the local clock: on the night the clocks go back, 2:00 comes twice and both go into the 2:00 cell; when they go forward there is no 2:00 that night. Time zones of half hours have their own hours;
- a broken `week.json` is set aside as `week.json.broken` and the weeks start afresh.

Adding up the hour going on is part of each look of the history (well under a millisecond with a busy history). The heat map reads a source of its own, `flow/week` (*Agents' weeks*), which adds the hours up by weekday and hour after each look (some 15 kB of cells) in **whole minutes**: so its data, and the heat map with it, change at most about once a minute, not at every change of a session (with several agents at work, that is every few seconds: the first end-to-end run, with the heat map reading the history itself, spent some 2 % of a core repainting a 1920×462 bar that hadn't changed).

### When nobody looks

Like every Kiosko source, the history runs **while a widget of it can come on a panel**: on the page shown, in a rotation, on a page a tap reaches. On a page that never comes up, or with no widget at all, it stops, and that time is a gap.

For **a record without holes**, turn on **Watch for alerts without a widget** for *Agents' history* (Settings → Data sources). Then it, and the agents plugin's sessions it reads, run all the time. What that costs, measured (see *Tested*): the history's own work is a fraction of a millisecond to a few milliseconds a look (once a minute and on each change: seconds of CPU a day), but it keeps the plugin's own process awake (about 165 MB resident, mostly Node's own, for a plugin that is not Kiosko's) and the agents' sessions running. That is why it is **off by default**, as Kiosko's rule is not to spend on what is not seen; turn it on if you want yesterday compared with today. The same switch turns on the alert below.

### An alert, if you like

*Alert when one waits for you longer than* (0, off, by default): a warning on every screen when a session has been blocked on you (a permission prompt, a question) longer than that, with its project and how long.

## What it does on your machine

- **Reads** the agents plugin's sessions through Kiosko (`permissions.sources: agents/sessions`): of each, its id, agent, project and folder, state and since when, model, tokens, cost, PR number, API error kind and last compaction. Never its `detail`, files or anything it says.
- **Writes** `history.json` in its cache folder (RAM), and `week.json` and `week-live.json`, the weeks' hourly summary, in its data folder (disk; see *The weeks, on disk*).
- **Runs `git branch --show-current`** in a session's folder, read only, when you tap that session, to show its branch (kept ten minutes). Nothing else, never otherwise.
- **Network**: none.

## Tested

- The tests of the week: an hour added up (working, blocked, finished in and out of working hours, answers), only what has a record, hours closed once and the hour going on apart, across midnight and from Sunday to Monday, the clocks going back and forward (in Madrid's time zone), a half-hour time zone, a restart mid-hour with the history in RAM and a reboot mid-hour without it (nothing counted twice, the time down no record), a broken file and bad rows, the bounds (eight weeks, answers per hour, the file's size), the source writing on the hour and every ten minutes; the heat map at every size, language, metric and theme inside its box, its scale (each step further from the card in every theme), each cell's value, the conclusions (none before a week; the peak, the faster part of the day, the day apart, calm; too few answers say nothing), working hours only, taps.
- The tests: the history (backfill from `since`, transitions, gaps, sessions that end and come back, API errors, marks, today's totals across midnight, compaction and bounds, the clock going back), each figure with its edge cases (nothing at all, open stretches, unanswered asks, finished sessions in and out of working hours, a record started late), the history file across a restart, a broken one, a folder that can't be written; every size and language painting inside its box, the queue's rows never overlapping, taps.
- `kiosko plugins check` and `kiosko plugins audit`: clean. `kiosko plugins check --resources` (Kiosko 0.2.29, 1800 simulated seconds, its sample data): 30.9 MB settled for both widgets (the timeline 20.3, the week 9.3), a paint of the timeline 2.7 ms and of the week 4.1 ms (medians), a core 0.8 % busy; it declares 40 MB.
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

**0.2.0, the week.** The same script, with a second virtual 1920×462 bar for the heat map and a fifth phase, *reboot*: the history in RAM deleted before Kiosko starts, as a reboot would leave it. On 10 December 2026 from 20:05 (CET), with the author's real sessions, read only:

- **The summary on disk** (`week-live.json`, under 100 bytes for the hour going on) written at the first look and every ten minutes; after each restart the hour taken up from it and only what came after added; after the *reboot* the hour kept the record from before it and added the minutes after, the time down *no record*. The minutes of a phase after its last write were lost when Kiosko was stopped (it ends its plugins' processes at once): the ten minutes at most that the README says.
- **The heat map**: *no record* everywhere but this Thursday at 20:00, the cell of now outlined, the scale and *Conclusions after a week of record: 0 of 7 days*.
- **CPU**, Kiosko and the plugin's process together, with both bars: **3.36 %** of one core (painting and encoding two 1920×462 bars, most of it Kiosko's); **0.87 %** with no widget and the background switch on; **0.22 %** with neither. A first run, with the heat map reading the history itself, took **7.42 %**: the heat map was painted 201 times in 11 minutes, as often as the sessions changed (several agents at work), for a picture that hardly changed. With its own source in whole minutes, 54 times.
- **Memory**: the plugin's process 150–185 MB resident, as before.

Not tried live: an hour closing within the run (the tests cover it, and the first run closed 19:00: `week.json` with that hour, its record from the minutes it had), a real reboot, weeks of real data (only the sample data shows conclusions), a tap on a real touch screen.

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
