import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const file = path => readFileSync(join(root, path), 'utf8');

test('shared PageSidebar is used on both profile pages', () => {
  for (const path of ['src/pages/games/[slug]/index.astro', 'src/pages/developers/[slug].astro']) {
    const source = file(path);
    assert.match(source, /<PageSidebar\b/);
    assert.match(source, /<PageToolbar\b/);
  }
});
test('game page uses developer cards rather than duplicating developer resources', () => {
  const source = file('src/pages/games/[slug]/index.astro');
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
  for (const heading of ['Звідки відомості', 'Посилання', 'Вміст ігор', 'Застереження', 'Подяки', "Зв'язок"])
    assert.ok(about.includes(`<h2>${heading}</h2>`), heading);
  assert.match(about, /За зміст сторонніх матеріалів каталог не відповідає/);
  // A general rule for forums, without naming sites.
  assert.match(about, /Посилання на форуми й спільноти ведуть лише на профілі та дописи самих розробників або на теми без завантажень\./);
  assert.doesNotMatch(about, /піратськ|f95/i);
  assert.match(about, /href="\/warnings\/"/);
  assert.match(about, /href="\/rights-holders\/"/);
  // The content levels come from the same texts as the badge hints.
  assert.match(about, /Object\.entries\(adultContentDescriptions\)/);
  // Thanks: projects whose open data the catalog uses, said to be one-sided, with the shared contact.
  for (const url of ['https://store.steampowered.com/curator/45100494/', 'https://kuli.com.ua/', 'https://prystanok.com.ua/'])
    assert.ok(about.includes(`url: '${url}'`), url);
  assert.match(about, /Домовленостей з ними\s+немає/);
  assert.match(about, /url: developerTracker\.url/);
  assert.match(about, /developerTracker\.postUrl/);
  // Contact comes first; thanks right before the link rules.
  const order = ["Зв'язок", 'Звідки відомості', 'Подяки', 'Посилання'].map(heading => about.indexOf(`<h2>${heading}</h2>`));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.match(about, /href=\{projectContact\.url\}/);
});
test('сторінка 404 у стилі сайту, з пошуком гри; без тестових адрес ігор', () => {
  const page = file('src/pages/404.astro');
  assert.match(page, /<BaseLayout /);
  assert.match(page, /<form class="search" action="\/games\/" method="get"/);
  const games = JSON.parse(file('src/data/games.json'));
  assert.deepEqual(games.filter(game => /test|demo/i.test(game.slug)).map(game => game.slug), []);
});
test('дати гри: одна назва рядка замість заголовка й опису; смуги прокрутки в кольорах сайту', async () => {
  const { dateRowLabels } = await import('../src/lib/game-dates.ts');
  assert.equal(dateRowLabels.announcement, 'Анонс');
  assert.equal(dateRowLabels.game_update, 'Останнє оновлення');
  assert.equal(dateRowLabels.full_release, 'Повний реліз');
  const sidebar = file('src/components/GameInfoSidebar.astro');
  assert.match(sidebar, /<dt>\{dateRowLabels\[data\.kind\] \?\? title\}<\/dt>/);
  assert.doesNotMatch(sidebar, /dateKindLabels/);
  assert.match(file('src/layouts/BaseLayout.astro'), /scrollbar-color: #3a4456 transparent;/);
});
test('неофіційні ресурси: значок у квадраті, назва, під нею тип і сайт; Вікіпедія й Fandom мають свої значки', async () => {
  const block = file('src/components/GameResources.astro');
  assert.match(block, /<span class="meta">\{resourceTypes\[[^\]]+\]\} · \{item\.site\}<\/span>/);
  assert.doesNotMatch(block, /PlatformLabel/);
  const { platformFromUrl, platformHasIcon } = await import('../src/lib/platforms.ts');
  assert.equal(platformFromUrl('https://cradle.fandom.com/wiki/Cradle'), 'fandom');
  assert.equal(platformFromUrl('https://uk.wikipedia.org/wiki/X'), 'wikipedia');
  assert.ok(platformHasIcon('fandom') && platformHasIcon('wikipedia'));
});

test('шапка: ліворуч ігри й розробники, праворуч «Долучитися», новини й застереження, пошук — крайній праворуч', () => {
  const layout = readFileSync(new URL('../src/layouts/BaseLayout.astro', import.meta.url), 'utf8');
  const sections = layout.slice(layout.indexOf('<nav class="sections"'), layout.indexOf('</nav>', layout.indexOf('<nav class="sections"')));
  assert.deepEqual([...sections.matchAll(/href="([^"]+)"/g)].map(match => match[1]), ['/games/', '/developers/']);
  const service = layout.slice(layout.indexOf('<nav class="service"'), layout.indexOf('</nav>', layout.indexOf('<nav class="service"')));
  assert.deepEqual([...service.matchAll(/href="([^"]+)"/g)].map(match => match[1]), ['/edits/', '/news/', '/warnings/'], 'новини — праворуч, «Долучитися» — першим');
  assert.ok(layout.indexOf('<form class="header-search"') > layout.indexOf('<nav class="service"'), 'пошук — після службових');
  // An icon before each word, from the site's list.
  assert.deepEqual([...(sections + service).matchAll(/<Icon name="([a-z-]+)" size=\{17\} \/>/g)].map(match => match[1]),
    ['gamepad', 'users', 'plus-circle', 'newspaper', 'alert-triangle']);
  // The search opens the catalog with the query; on a narrow screen its icon opens the catalog's own search.
  assert.match(layout, /<form class="header-search" action="\/games\/" method="get" role="search">[\s\S]*?<input id="header-search" name="q" type="search"/);
  assert.match(layout, /<a class="header-search-link" href="\/games\/#catalog-search"/);
  const catalog = readFileSync(new URL('../src/components/GameCatalog.astro', import.meta.url), 'utf8');
  assert.match(catalog, /if \(location\.hash === '#catalog-search'\) search\.focus\(\);/);
  assert.match(catalog, /search\.value = params\.get\('q'\) \?\? '';/, 'каталог читає запит з адреси');
});

test('фільтри: без опису кліків; у розробників приглушені до наведення; бічна панель прокручується до кінця й до прокрутки сторінки', () => {
  const catalog = readFileSync(new URL('../src/components/GameCatalog.astro', import.meta.url), 'utf8');
  assert.match(catalog, /<div class="facets-heading"><h2>Фільтри<\/h2><\/div>/);
  assert.doesNotMatch(catalog, /Клік — ✓ лише це/);
  const developers = readFileSync(new URL('../src/pages/developers/index.astro', import.meta.url), 'utf8');
  assert.match(developers, /@media \(hover: hover\)\{\s*\.facets\{opacity:\.72;transition:opacity \.25s ease\}\s*\.facets:hover,\.facets:focus-within,\.facets:has\(input:checked\)\{opacity:1\}/);
  for (const source of [catalog, developers]) assert.match(source, /fitSticky\(facets\)/);
  const fit = readFileSync(new URL('../src/lib/sticky-fit.ts', import.meta.url), 'utf8');
  assert.match(fit, /panel\.style\.maxHeight = `\$\{Math\.max\(160, Math\.round\(innerHeight - top - gap\)\)\}px`;/);
});

test('пошук у шапці — завширшки з праву колонку каталогу й розробників (одна змінна)', () => {
  const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  assert.match(read('src/layouts/BaseLayout.astro'), /--side-column: 280px;[\s\S]*?\.header-search input \{\s*box-sizing: border-box;\s*width: var\(--side-column\);/);
  assert.match(read('src/components/GameCatalog.astro'), /\.catalog-layout\{display:grid;grid-template-columns:minmax\(0,1fr\) var\(--side-column, 280px\);/);
  assert.match(read('src/pages/developers/index.astro'), /\.directory-layout\{display:grid;grid-template-columns:minmax\(0,1fr\) var\(--side-column, 280px\);/);
});

test('іконка вкладки — «ХІ»: SVG, .ico (16, 32, 48) і квадратна PNG для телефонів', () => {
  const read = path => readFileSync(new URL(`../${path}`, import.meta.url));
  const layout = read('src/layouts/BaseLayout.astro').toString();
  assert.match(layout, /<link rel="icon" href="\/favicon\.ico" sizes="16x16 32x32 48x48" \/>\s*<link rel="icon" href="\/favicon\.svg" type="image\/svg\+xml" \/>\s*<link rel="apple-touch-icon" href="\/apple-touch-icon\.png" \/>/);
  const svg = read('public/favicon.svg').toString();
  assert.match(svg, /<rect width="64" height="64" rx="14" fill="#3d5f9f"\/>/);
  assert.doesNotMatch(svg, /<text/, 'літери — контурами, без шрифту');
  const ico = read('public/favicon.ico');
  assert.deepEqual([ico.readUInt16LE(2), ico.readUInt16LE(4)], [1, 3], 'ICO з трьома розмірами');
  assert.deepEqual([0, 1, 2].map(index => ico[6 + index * 16]), [16, 32, 48]);
  const png = read('public/apple-touch-icon.png');
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [180, 180]);
});
