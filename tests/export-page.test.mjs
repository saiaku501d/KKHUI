import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('експорт: сторінка з профілями, полями, фільтрами й файлом; посилання з «Долучитися» і «Про каталог»', () => {
  const page = file('src/pages/export.astro');
  assert.match(page, /const entities = exportEntities\(\);/);
  assert.match(page, /exportProfiles\.map/);
  assert.match(page, /data-skip-steam/);
  assert.match(page, /data-section-toggle/);
  assert.match(page, /data-changed-since/);
  assert.match(page, /name="format" value="csv"/);
  assert.match(page, /name="format" value="json"/);
  // The data goes into the page as JSON that cannot close its script tag.
  assert.match(page, /JSON\.stringify\(\{ entities, source: siteName \}\)\.replaceAll\('<', '\\\\u003c'\)/);
  assert.match(file('src/pages/edits/index.astro'), /href="\/export\/"/);
  assert.match(file('src/pages/about.astro'), /href="\/export\/"/);
  assert.match(file('src/pages/sitemap.xml.ts'), /\{ path: '\/export\/' \}/);
});

test('експорт: лише публічні дані', () => {
  const source = file('src/lib/catalog-export.ts');
  // Hidden links stay out, and so do the war statuses of people.
  assert.match(source, /links\.filter\(link => link\.public !== false\)/);
  assert.doesNotMatch(source, /\.war\b|warStatus/);
  // F95zone's rating goes without the thread's address: the rating source gives none.
  assert.match(source, /\.\.\.\(item\.url \? \{ url: item\.url \} : \{\}\)/);
  // Texts of descriptions from the stores belong to the developers: only their links.
  assert.doesNotMatch(source, /entry\.text/);
});

test('експорт: поля мають унікальні ключі, у кожного профілю є назва запису', async () => {
  const source = file('src/lib/catalog-export.ts');
  for (const list of ['gameFields', 'developerFields']) {
    const block = source.slice(source.indexOf(`export const ${list}`), source.indexOf('];', source.indexOf(`export const ${list}`)));
    const ids = [...block.matchAll(/\{ id: '([^']+)'/g)].map(match => match[1]);
    assert.ok(ids.length > 10, list);
    assert.equal(new Set(ids).size, ids.length, list);
    assert.match(block, /core: true/, list);
    assert.match(block, /minimal: true/, list);
  }
});
