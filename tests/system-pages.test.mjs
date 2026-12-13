import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parse } from 'yaml';
import GithubSlugger from 'github-slugger';
import { systemPages } from '../src/lib/system-pages.ts';
import { developerSuggestionFields, suggestionFields } from '../worker/suggestions.js';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const page = name => {
  const text = file(`src/content/pages/${name}.md`);
  const [, front, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  return { data: parse(front), body };
};

test('системні сторінки: кожен Markdown-файл має адресу в карті сайту, назву й опис', () => {
  const files = readdirSync(new URL('../src/content/pages/', import.meta.url)).filter(name => name.endsWith('.md')).map(name => name.slice(0, -3));
  assert.deepEqual([...systemPages].sort(), files.sort());
  for (const name of files) {
    const { data } = page(name);
    assert.ok(data.title && data.description, name);
  }
  assert.match(file('src/content.config.ts'), /glob\(\{ pattern: '\*\.md', base: '\.\/src\/content\/pages' \}\)/);
});

test('посібник: підказка для кожного поля форми й розділ, на який вона веде', () => {
  const { data, body } = page('guide');
  assert.deepEqual(Object.keys(data.fieldHints).sort(), Object.keys(suggestionFields).sort(), 'підказки — для тих самих полів, що у формі');
  const slugger = new GithubSlugger();
  const anchors = new Set([...body.matchAll(/^#{2,3} (.+)$/gm)].map(([, heading]) => slugger.slug(heading)));
  assert.deepEqual(Object.keys(data.developerFieldHints).sort(), Object.keys(developerSuggestionFields).sort(), 'і для форми розробника');
  for (const [key, { hint, anchor }] of [...Object.entries(data.fieldHints), ...Object.entries(data.developerFieldHints)]) {
    assert.ok(hint.length > 10, key);
    assert.ok(anchors.has(anchor), `${key}: розділу #${anchor} немає в посібнику`);
  }
  assert.match(file('src/pages/developers/[slug]/suggest.astro'), /\(await getEntry\('pages', 'guide'\)\)\?\.data\.developerFieldHints/);
  assert.match(file('src/pages/games/[slug]/suggest.astro'), /\(await getEntry\('pages', 'guide'\)\)\?\.data\.fieldHints/);
});

test('сторінка «Що збирається автоматично» й посилання на системні сторінки', () => {
  const { body } = page('data-sources');
  for (const source of ['## Steam', '## itch.io', 'DLsite', 'F95zone', 'Telegram', '## Що вносять люди']) assert.ok(body.includes(source), source);
  assert.match(file('src/layouts/BaseLayout.astro'), /<a href="\/guide\/" aria-current=\{current\("\/guide"\)\}>Посібник з правок<\/a>/);
  assert.match(file('src/pages/about.astro'), /href="\/data-sources\/"/);
});
