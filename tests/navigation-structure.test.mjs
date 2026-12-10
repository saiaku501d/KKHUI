import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const file = path => readFileSync(join(root, path), 'utf8');

test('shared PageSidebar is used on both profile pages', () => {
  for (const path of ['src/pages/games/[slug].astro', 'src/pages/developers/[slug].astro']) {
    const source = file(path);
    assert.match(source, /<PageSidebar\b/);
    assert.match(source, /<PageToolbar\b/);
  }
});
test('game page uses developer cards rather than duplicating developer resources', () => {
  const source = file('src/pages/games/[slug].astro');
  assert.match(source, /<DeveloperCard\b/);
  assert.match(source, /<GameContributorCards\b/);
  assert.doesNotMatch(source, /item\.developer\.links/);
});
test('developer directory: search and sort above, type and country filters in a side panel, people without a page below', () => {
  const source = file('src/pages/developers/index.astro');
  assert.match(source, /id="developer-search"/);
  assert.match(source, /id="developer-sort"/);
  assert.match(source, /<aside id="developer-facets" class="facets"/);
  assert.match(source, /data-filter-group="type"/);
  assert.match(source, /data-filter-group="country"/);
  assert.doesNotMatch(source, /id="developer-type"/);
  assert.match(source, /<DeveloperCard\b/);
  // The people block comes after the grid of developers.
  assert.ok(source.indexOf('id="developer-results"') < source.indexOf('id="developer-other-people"'));
  assert.match(source, /allInlineRows\(\)/);
});
test('record dates are shown only on entity pages, not on cards', () => {
  for (const path of ['src/components/GameCard.astro', 'src/components/DeveloperCard.astro']) {
    assert.doesNotMatch(file(path), /CatalogUpdated/);
  }
  assert.match(file('src/components/PageToolbar.astro'), /<CatalogUpdated\b/);
  assert.match(file('src/lib/catalog-updated.ts'), /updatedAt/);
});

test('header: brand links home, sections on the left, service links on the right; footer has feedback', () => {
  const layout = file('src/layouts/BaseLayout.astro');
  assert.match(layout, /<a class="brand" href="\/"/);
  assert.doesNotMatch(layout, />\s*Головна\s*</);
  assert.match(layout, /<nav class="sections"[\s\S]*?href="\/games\/"[\s\S]*?href="\/developers\/"[\s\S]*?<\/nav>/);
  assert.match(layout, /<nav class="service"[\s\S]*?href="\/warnings\/"/);
  assert.match(layout, /\.site-header \{\s*position: sticky;/);
  assert.match(layout, /<footer class="site-footer">[\s\S]*Зворотний зв'язок/);
});
test('home page: game search instead of duplicated buttons, new games, updates, a link to «Про каталог»', () => {
  const source = file('src/pages/index.astro');
  assert.match(source, /<form[^>]*action="\/games\/"[^>]*method="get"/);
  assert.match(source, /name="q"/);
  assert.match(file('src/components/GameCatalog.astro'), /params\.get\('q'\)/);
  for (const heading of ['Оновлення ігор', 'Нове в каталозі']) assert.ok(source.includes(`>${heading}</h2>`), heading);
  // What the catalog is now lives on its own page, linked beside the counts.
  assert.match(source, /<a class="about-link" href="\/about\/">Про каталог<\/a>/);
  assert.doesNotMatch(source, /<section class="about"/);
  assert.match(source, /latestNewsOfGames\(promoted/);
  // New games first, then the news; games with a balance of −3 or lower get no news on the home page.
  assert.ok(source.indexOf('id="added-title"') < source.indexOf('id="updates-title"'));
  assert.match(source, /homeNewsMinBalance = -2;/);
  assert.match(source, /max-width: 1420px/);
  assert.doesNotMatch(source, /Посилання проєкту|Останні зміни каталогу|catalog-events|primary-button/);
  // News titles Steam marks adult-only are never shown.
  assert.match(source, /news\.adult \? "Оголошення з позначкою «лише для дорослих»"/);
});
test('«Правовласникам»: сторінка з порядком звернень і посилання на неї в підвалі', () => {
  const layout = file('src/layouts/BaseLayout.astro');
  assert.match(layout, /href="\/rights-holders\/"[^>]*>Правовласникам</);
  const page = file('src/pages/rights-holders.astro');
  for (const heading of ['Що є в каталозі', 'З чим можна звернутися', 'Що вказати у зверненні', 'Як ми розглядаємо звернення', 'Контакт'])
    assert.ok(page.includes(`<h2>${heading}</h2>`), heading);
  // The same contact as «Зворотний зв'язок»: one place decides it.
  assert.match(page, /projectContact/);
  assert.match(layout, /projectContact/);
});
test('«Про каталог»: окрема сторінка з посиланням у підвалі; у підвалі лише назва й посилання', () => {
  const layout = file('src/layouts/BaseLayout.astro');
  assert.match(layout, /href="\/about\/"[^>]*>Про каталог</);
  assert.doesNotMatch(layout, /Каталог не продає/);
  const about = file('src/pages/about.astro');
  for (const heading of ['Звідки відомості', 'Посилання', 'Вміст ігор', 'Застереження', "Зв'язок"])
    assert.ok(about.includes(`<h2>${heading}</h2>`), heading);
  assert.match(about, /За зміст сторонніх матеріалів каталог не відповідає/);
  // A general rule for forums, without naming sites.
  assert.match(about, /Посилання на форуми й спільноти ведуть лише на профілі та дописи самих розробників або на теми без завантажень\./);
  assert.doesNotMatch(about, /піратськ|f95/i);
  assert.match(about, /href="\/warnings\/"/);
  assert.match(about, /href="\/rights-holders\/"/);
  // The content levels come from the same texts as the badge hints.
  assert.match(about, /Object\.entries\(adultContentDescriptions\)/);
});
test('сторінка 404 у стилі сайту, з пошуком гри; без тестових адрес ігор', () => {
  const page = file('src/pages/404.astro');
  assert.match(page, /<BaseLayout /);
  assert.match(page, /<form class="search" action="\/games\/" method="get"/);
  const games = JSON.parse(file('src/data/games.json'));
  assert.deepEqual(games.filter(game => /test|demo/i.test(game.slug)).map(game => game.slug), []);
});
