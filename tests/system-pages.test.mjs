import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { systemPages } from '../src/lib/system-pages.ts';
import { developerFieldHints, fieldHints } from '../src/lib/field-hints.ts';
import { developerSuggestionFields, suggestionFields } from '../worker/suggestions.js';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('сторінки, що пояснюють каталог: кожна — сторінка Astro з адресою в карті сайту, назвою й описом', () => {
  for (const name of systemPages) {
    const page = file(`src/pages/${name}.astro`);
    assert.match(page, /<BaseLayout title="[^"]+" description="[^"]+">/, name);
    assert.match(page, /import '\.\.\/styles\/schematic\.css';/, `${name}: схеми, а не суцільний текст`);
  }
  assert.ok(!existsSync(new URL('../src/content/pages', import.meta.url)), 'Markdown-сторінок більше немає');
  assert.ok(!existsSync(new URL('../src/pages/[page].astro', import.meta.url)));
});

test('посібник: підказка для кожного поля форми й розділ, на який вона веде', () => {
  assert.deepEqual(Object.keys(fieldHints).sort(), Object.keys(suggestionFields).sort(), 'підказки — для тих самих полів, що у формі');
  assert.deepEqual(Object.keys(developerFieldHints).sort(), Object.keys(developerSuggestionFields).sort(), 'і для форми розробника');
  const guide = file('src/pages/guide.astro');
  const ids = new Set([...guide.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id));
  for (const [key, { hint, anchor }] of [...Object.entries(fieldHints), ...Object.entries(developerFieldHints)]) {
    assert.ok(hint.length > 10, key);
    assert.ok(ids.has(anchor), `${key}: розділу #${anchor} немає в посібнику`);
  }
  assert.match(file('src/pages/developers/[slug]/suggest.astro'), /const hints = developerFieldHints;/);
  assert.match(file('src/pages/games/[slug]/suggest.astro'), /const hints = fieldHints;/);
});

test('посібник — схемами: кроки, що можна запропонувати, правила плитками, поля картками', () => {
  const guide = file('src/pages/guide.astro');
  for (const scheme of ['<ol class="sx-flow">', '<div class="sx-cards kinds">', '<ul class="sx-tiles">', '<nav class="sx-toc"', '<div class="sx-rules">'])
    assert.ok(guide.includes(scheme), scheme);
  assert.match(guide, /href: '\/suggest-game\/'/);
});

test('сторінка «Що збирається автоматично»: джерела картками з тим, як надходять дані; посилання на сторінки', () => {
  const page = file('src/pages/data-sources.astro');
  for (const source of ["title: 'Steam'", "title: 'itch.io'", "title: 'DLsite'", "title: 'F95zone'", "title: 'Telegram'", "title: 'КУЛІ'", "title: 'GRAVK'"])
    assert.ok(page.includes(source), source);
  assert.match(page, /review: \{ label: 'через перевірку'/);
  assert.match(page, /direct: \{ label: 'напряму'/);
  assert.match(page, /<h2>Що вносять люди<\/h2>/);
  assert.match(file('src/layouts/BaseLayout.astro'), /<a href="\/guide\/" aria-current=\{current\("\/guide"\)\}>Посібник з правок<\/a>/);
  assert.match(file('src/pages/about.astro'), /href="\/data-sources\/"/);
});

test('«Як працюють застереження» — позначки, шкала балів, особливі випадки, зв\'язки; «Правовласникам» — формальний текст', () => {
  const page = file('src/pages/warnings.astro');
  for (const part of ['<div class="marks">', '<ul class="assessments">', '<ul class="sx-tiles rules">', '<dl class="sx-defs">', '<ul class="links-scheme">'])
    assert.ok(page.includes(part), part);
  assert.doesNotMatch(file('src/pages/rights-holders.astro'), /schematic\.css/);
});

test('українська назва гри — лише з крамниці чи офіційних соцмереж або за рішенням розробника з доказом; інакше — переклад назви', () => {
  assert.match(file('src/pages/guide.astro'), /<dt>Українська<\/dt><dd>Лише якщо вона є в крамниці чи офіційних соцмережах гри, або так вирішив розробник — тоді з його зверненням чи іншим доказом\. Інакше — у «Переклад назви»/);
  assert.match(fieldHints.title.hint, /^Лише з крамниці чи офіційних соцмереж гри, або за рішенням розробника — з його зверненням чи іншим доказом у коментарі\. Інакше — у «Переклад назви»\.$/);
  assert.equal(file('scripts/game-editor.mjs').match(/Лише з крамниці чи офіційних соцмереж гри, або за рішенням розробника \(є звернення чи інший доказ\)/g)?.length, 2, 'редактор гри: і правка, і нова гра');
  assert.match(file('docs/decisions.md'), /Українська назва гри \(`title`\) встановлюється лише тоді/);
});

test('синоніми гри: поле даних, редактор гри, пошук каталогу й експорту, рядок «Також» на сторінці гри', () => {
  assert.match(file('scripts/validate-data.mjs'), /synonyms: z\.array\(z\.string\(\)\.trim\(\)\.min\(1\)\.max\(200\)\)\.min\(1\)\.max\(20\)/);
  assert.match(file('scripts/edit-fields.mjs'), /synonyms:"Синоніми"/);
  const editor = file('scripts/game-editor.mjs');
  assert.equal(editor.match(/\$\{synonymsField\(/g)?.length, 2, 'і правка, і нова гра');
  assert.match(file('src/components/GameCatalog.astro'), /\.\.\.\(\(game as \{ synonyms\?: string\[\] \}\)\.synonyms \?\? \[\]\)/);
  assert.match(file('src/lib/catalog-export.ts'), /\{ id: 'synonyms', label: 'Синоніми'/);
  assert.match(file('src/pages/games/[slug]/index.astro'), /\{synonyms\.length > 0 && <p class="synonyms">Також: \{synonyms\.join\(', '\)\}<\/p>\}/);
  assert.match(file('src/pages/guide.astro'), /<dt>Синоніми<\/dt>/);
  // Nothing in them yet.
  const games = JSON.parse(file('src/data/games.json'));
  assert.equal(games.filter(game => game.synonyms).length, 0);
});
