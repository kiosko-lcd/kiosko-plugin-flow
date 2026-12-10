import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import plugin from './index.ts';
import { VERSION } from './version.ts';

const json = (file: string) => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));

test('one version everywhere: package.json, the manifest and the plugin', () => {
  const pkg = json('package.json');
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(plugin.version, pkg.version);
  assert.equal(json('kiosko-manifest.json').version, pkg.version);
  assert.equal(VERSION, pkg.version);
  assert.equal(pkg.kiosko.id, plugin.id);
  assert.equal(pkg.kiosko.sdk, plugin.sdk);
  assert.deepEqual(pkg.kiosko.languages, plugin.languages);
  assert.deepEqual(pkg.kiosko.requires, plugin.requires);
});

test('it reads the agents plugin’s sessions through Kiosko and runs git only for a branch; nothing else', () => {
  assert.deepEqual(plugin.permissions, { exec: ['git'], sources: ['agents/sessions'] });
  assert.deepEqual(plugin.requires, ['agents/sessions', 'source-deps']);
  const [history] = plugin.sources ?? [];
  assert.deepEqual(history!.sources, ['agents/sessions']);
  assert.equal(history!.background, true, 'a record without holes, when the user turns it on');
  for (const w of plugin.widgets ?? []) assert.deepEqual(w.sources, ['flow/history']);
});

test('the template is made of the plugin’s own widget', () => {
  const [tpl] = plugin.templates ?? [];
  for (const tile of tpl!.wide) for (const w of tile.widgets) assert.equal(typeof w === 'string' ? w : w[0], 'timeline');
});

test('the sample data names no one: made-up projects, no paths, no domains', () => {
  const demo = JSON.stringify([...(plugin.widgets ?? []).map((w) => w.demo?.({ options: {} as never, now: 0, locale: 'en' })), ...(plugin.sources ?? []).map((s) => s.demo?.({ now: 0, locale: 'en' } as never))]);
  assert.doesNotMatch(demo, /\/home\/|\/Users\/|[A-Z]:\\\\/);
  assert.deepEqual([...demo.matchAll(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi)].map((m) => m[0]), []);
  assert.doesNotMatch(demo, /"cwd"|"detail"/);
});
