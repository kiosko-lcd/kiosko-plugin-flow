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
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isHistory } from './history.ts';
import type { History } from './types.ts';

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
