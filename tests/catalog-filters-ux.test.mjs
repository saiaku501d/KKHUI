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
  assert.match(catalog, /url\.searchParams\.append\(input\.name, input\.value\)/);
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

test('Оцінки: групи загальної оцінки — для кольору бейджа на сторінці гри й сортування; фільтра в каталозі немає', async () => {
  assert.doesNotMatch(catalog, /const filterNames = \[[^\]]*'rating'/);
  assert.doesNotMatch(catalog, /name="rating"/);
  assert.match(catalog, /<option value="rating">За оцінкою гравців<\/option>/);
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

test('фільтри по колу: ✓ лише це → ✕ без цього → скинути; ✕ в адресі як not-назва; порядок груп', () => {
  assert.match(catalog, /const states: FilterState\[\] = \['', 'include', 'exclude'\];/);
  assert.match(catalog, /setState\(input, states\[\(states\.indexOf\(stateOf\(input\)\) \+ 1\) % states\.length\]\)/);
  assert.match(catalog, /!sel\.exclude\[name\]\.some\(val => own\[name\]\.includes\(val\)\)/);
  assert.match(catalog, /url\.searchParams\.append\(`not-\$\{input\.name\}`, input\.value\)/);
  assert.match(catalog, /params\.getAll\(`not-\$\{input\.name\}`\)/);
  // An exclusion chip has the same text, its colour tells it apart; screen readers hear «без цього».
  assert.doesNotMatch(catalog, /`не: /);
  assert.match(catalog, /if \(state === 'exclude'\) chip\.dataset\.exclude = '';/);
  // Status, then the Ukrainian localization, then the engine; tags folded by default.
  const order = ['status', 'uk', 'engine', 'adult'].map(name => catalog.indexOf(`data-filter-group="${name}"`));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.match(catalog, /\{allTags\.length > 0 && <details>\s*<summary>Теги/);
});

test('фільтри: стан видно лише кольором, без позначок ✓/✕ перед назвою, що зсували рядки; стан — у підписі для читачів екрана', () => {
  const pages = ['src/components/GameCatalog.astro', 'src/pages/edits/index.astro', 'src/pages/export.astro']
    .map(path => [path, readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')]);
  for (const [path, source] of pages) {
    assert.doesNotMatch(source, /data-state='(include|exclude)'\][^{]*::before\{content:/, path);
    assert.match(source, /state === 'include' \? ' — лише це' : state === 'exclude' \? ' — без цього' : ''/, path);
  }
});
