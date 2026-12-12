import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { platformKey } from '../src/lib/platforms.ts';

const catalog = readFileSync(new URL('../src/components/GameCatalog.astro', import.meta.url), 'utf8');
const card = readFileSync(new URL('../src/components/GameCard.astro', import.meta.url), 'utf8');

const getStoresBody = catalog.match(/function getStores\(game: CatalogGame\): string\[\] \{([\s\S]*?)\n\}/)?.[1];
assert.ok(getStoresBody, 'getStores() must exist');
const getStores = new Function('game', 'platformKey', getStoresBody);

test('Майданчики: лише публічні distribution-посилання, без повторів', () => {
  const game = { links: [
    { platform: 'steam', roles: ['distribution'], public: true },
    { platform: 'steam', roles: ['distribution'], public: true },
    { platform: 'itch.io', roles: ['distribution'], public: true },
    { platform: 'patreon', roles: ['support'], public: true },
    { platform: 'gog', roles: ['distribution'], public: false },
    { platform: 'patreon', roles: ['distribution'], public: true, inactive: { since: '2026-11' } },
  ]};
  assert.deepEqual(getStores(game, platformKey), ['steam', 'itch'], 'посилання, що не працює, — не майданчик');
  assert.deepEqual(getStores({links: []}, platformKey), []);
  assert.deepEqual(getStores({}, platformKey), []);
});

test('Мультивибір: обидві нові групи включено до логіки та URL', () => {
  assert.match(catalog, /const filterNames = \[[^\]]*'store'[^\]]*'uk'/);
  assert.match(catalog, /data-store=\{card\.stores\}/);
  assert.match(catalog, /data-uk=\{card\.uk\}/);
  assert.match(catalog, /name="store" value=\{store\}/);
  assert.match(catalog, /name="uk" value=\{status\}/);
  assert.match(catalog, /url\.searchParams\.append\(name, value\)/);
  assert.match(catalog, /params\.getAll\(input\.name\)/);
});

test('Українська локалізація: «Є», «Немає», «Не перевірено»', () => {
  assert.match(catalog, /available: 'Є',\s*unavailable: 'Немає',\s*not_collected: 'Не перевірено',/);
  // «Не вдалося встановити» читач бачить як «Не перевірено».
  assert.match(catalog, /ukFilterValue = \(status: string\) => Object\.hasOwn\(ukLabels, status\) \? status : 'not_collected'/);
});

test('Майданчики згорнуті й підписані за спільним довідником', () => {
  assert.match(catalog, /\{allStores\.length > 0 && <details>\s*<summary>Майданчики/);
  assert.match(catalog, /<span>\{platformName\(store\)\}<\/span>/);
  assert.doesNotMatch(catalog, /storeLabels/);
  assert.match(catalog, /\.facets\{position:sticky;top:calc\(var\(--header-height\) \+ 12px\)/);
});

test('Рушії відкриті, лічильник у заголовку та оновлюється', () => {
  assert.match(catalog, /<details open>\s*<summary>Рушій/);
  assert.match(catalog, /<h1>Ігри <span class="title-count" id="catalog-title-count">/);
  assert.match(catalog, /titleCounter\.textContent = `\(\$\{count\}\)`/);
  assert.doesNotMatch(catalog, /<div class="total">/);
});

test('На вузьких екранах картки заповнюють колонки без переповнення сітки', () => {
  const mobileGrid = catalog.match(/@media\(max-width:475px\)[^\n]*\.game-grid\{([^}]*)\}/)?.[1];
  assert.ok(mobileGrid, 'mobile grid styles');
  assert.match(mobileGrid, /grid-template-columns:repeat\(auto-fill,minmax\(min\(100%,150px\),1fr\)\)/);
  assert.match(card, /\.game-card\{[^}]*width:100%;max-width:100%;height:auto;/);
  assert.match(card, /\.cover-link\{[^}]*width:100%;height:auto;aspect-ratio:2\/3;/);
});

test('Оцінки: фільтр за групами загальної оцінки, як колір бейджа на сторінці гри', async () => {
  assert.match(catalog, /const filterNames = \[[^\]]*'rating'/);
  assert.match(catalog, /data-rating=\{card\.rating\}/);
  assert.match(catalog, /name="rating" value=\{group\}/);
  const { ratingGroupOf, ratingGroups } = await import('../src/lib/game-ratings.ts');
  const of = (percent, count) => ratingGroupOf({ overall: { percent, count }, sources: [] });
  assert.equal(of(70, 10), 'good');
  assert.equal(of(69, 10), 'mixed');
  assert.equal(of(40, 10), 'mixed');
  assert.equal(of(39, 10), 'poor');
  assert.equal(of(95, 4), 'few');
  assert.equal(ratingGroupOf(null), 'none');
  assert.deepEqual(Object.keys(ratingGroups), ['good', 'mixed', 'poor', 'few', 'none']);
  // The page's badge colour comes from the same groups.
  assert.match(readFileSync(new URL('../src/components/GameInfoSidebar.astro', import.meta.url), 'utf8'), /ratingGroupOf\(/);
});
