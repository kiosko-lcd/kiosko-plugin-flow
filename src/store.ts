/**
 * The history on disk: one JSON file per source profile in the plugin's
 * cache folder (`ctx.cacheDir`). On Linux that is a RAM folder
 * ($XDG_RUNTIME_DIR), so a reboot forgets it, and that is fine: what is
 * worth keeping is today, and the lanes say where the record starts. It
 * outlives Kiosko's restarts and the isolated process going to sleep.
 *
 * Written on every look (when the sessions change, and once a minute), so a
 * restart loses at most the last minute: the time of the last look is what
 * says where a gap starts. A few kilobytes to a few dozen on a busy day
 * (at most a few hundred, see LIMITS in history.ts), in RAM: about a
 * millisecond each.
 *
 * And the week's hourly summary, the only thing this plugin keeps on disk
 * (see below).
 */
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isHistory } from './history.ts';
import type { History } from './types.ts';
import { emptyWeek, parseLive, parseWeek, type WeekStore } from './week.ts';

export const fileOf = (cacheDir: string, profile?: string) => join(cacheDir, profile ? `history-${profile.replace(/[^\w-]/g, '_')}.json` : 'history.json');

export async function loadHistory(file: string): Promise<History | undefined> {
  try {
    const h = JSON.parse(await readFile(file, 'utf8')) as unknown;
    return isHistory(h) ? h : undefined;
  } catch {
    return undefined;
  }
}

export async function saveHistory(file: string, json: string): Promise<void> {
  await mkdir(join(file, '..'), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, json);
  await rename(tmp, file);
}

/**
 * The week's hourly summary (week.ts): the only files on disk, in the
 * plugin's data folder (`ctx.dataDir`), so a reboot doesn't forget the
 * weeks. `week.json`, the hours closed, written when an hour closes (up to
 * about a hundred kilobytes for eight busy weeks); `week-live.json`, the hour going on as
 * far as it got (a few hundred bytes), every ten minutes and when the
 * process ends.
 */
export const weekFileOf = (dataDir: string, profile?: string) => join(dataDir, profile ? `week-${profile.replace(/[^\w-]/g, '_')}.json` : 'week.json');
export const liveFileOf = (weekFile: string) => weekFile.replace(/\.json$/, '-live.json');

/**
 * The summary on disk, with the hour that was going on taken up where it was
 * written. None (a first start) is undefined; a broken one is kept aside as
 * `.broken` (to look at) and the summary starts afresh.
 */
export async function loadWeek(file: string): Promise<WeekStore | undefined> {
  const read = (f: string) => readFile(f, 'utf8').catch(() => undefined);
  const [text, live] = await Promise.all([read(file), read(liveFileOf(file))]);
  let w = text === undefined ? undefined : parseWeek(text);
  if (text !== undefined && !w) await rename(file, `${file}.broken`).catch(() => undefined);
  const b = live === undefined ? undefined : parseLive(live);
  if (b) {
    w ??= emptyWeek();
    const had = w.buckets.get(b.t);
    if (b.t >= w.upTo && (!had || had.to < b.to)) w.buckets.set(b.t, b);
  }
  return w;
}

export async function saveWeek(file: string, json: string): Promise<void> {
  await mkdir(join(file, '..'), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, json);
  await rename(tmp, file);
}

/** The same, at once: for when the source or the process stops and there is no time to wait. */
export function saveWeekSync(file: string, json: string): void {
  mkdirSync(join(file, '..'), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, json);
  renameSync(tmp, file);
}
