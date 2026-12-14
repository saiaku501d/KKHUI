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

test('експорт: фільтри каталогу ігор відкриваються в експорті як є, разом із пошуком', () => {
  const catalog = file('src/components/GameCatalog.astro');
  const names = JSON.parse(catalog.match(/const filterNames = (\[[^\]]+\]) as const;/)[1].replaceAll("'", '"'));
  const source = file('src/lib/catalog-export.ts');
  const groups = [...source.slice(source.indexOf('const gameFilters')).matchAll(/\{ id: '([^']+)', label/g)].map(match => match[1]);
  // Genres have no values in the data yet; every other filter of the catalog is one of the export.
  for (const name of names.filter(name => name !== 'genre')) assert.ok(groups.includes(name), name);
  assert.match(catalog, /<a id="catalog-export" class="export-link" href="\/export\/">/);
  assert.match(catalog, /exportUrl\.searchParams\.set\('q', search\.value\.trim\(\)\)/);
  const page = file('src/pages/export.astro');
  assert.match(page, /params\.getAll\(box\.dataset\.group!\)\.includes\(box\.value\)/);
  assert.match(page, /query\(\)\.value = params\.get\('q'\) \?\? ''/);
  assert.match(file('src/layouts/BaseLayout.astro'), /href="\/export\/"[^>]*>Експорт даних</);
});

test('фільтр і поле «Кривавий GameDev»: у каталозі ігор і в експорті', () => {
  const catalog = file('src/components/GameCatalog.astro');
  assert.match(catalog, /data-curator=\{card\.curator\}/);
  assert.match(catalog, /<fieldset data-filter-group="curator">/);
  const source = file('src/lib/catalog-export.ts');
  assert.match(source, /curator: \[review\?\.rating \?\? 'none'\]/);
  assert.match(source, /\{ id: 'curatorReview'/);
  // One reading of the curator's snapshot for the statements, the filter and the export.
  assert.match(file('src/lib/catalog-warnings.ts'), /import \{ curatorReviews \} from '\.\/steam-curator';/);
});
