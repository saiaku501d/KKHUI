import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('пошуковики: адреса сайту з SITE_URL, канонічні адреси й Open Graph без зображень', () => {
  assert.match(file('astro.config.mjs'), /site: siteUrl\(/);
  const layout = file('src/layouts/BaseLayout.astro');
  assert.match(layout, /const canonical = Astro\.site \? new URL\(Astro\.url\.pathname, Astro\.site\)\.href : null;/);
  assert.match(layout, /<link rel="canonical" href=\{canonical\} \/>/);
  for (const property of ['og:site_name', 'og:type', 'og:locale', 'og:title', 'og:description', 'og:url'])
    assert.match(layout, new RegExp(`property="${property}"`), property);
  assert.doesNotMatch(layout, /og:image/, 'обкладинки можуть бути відвертими');
  assert.match(layout, /<meta name="rating" content="adult" \/>/);
});

test('описи сторінок і заборона індексувати сторінки правок і 404', () => {
  assert.match(file('src/pages/games/[slug]/index.astro'), /description=\{pageDescription\}/);
  assert.match(file('src/pages/developers/[slug].astro'), /description=\{`\$\{developer\.name\} — \$\{typeLabel/);
  for (const page of ['src/pages/games/index.astro', 'src/pages/developers/index.astro', 'src/pages/warnings.astro', 'src/pages/about.astro', 'src/pages/rights-holders.astro'])
    assert.match(file(page), /description=/, page);
  assert.match(file('src/pages/edits/[id].astro'), /<BaseLayout [^>]*noindex>/);
  assert.match(file('src/pages/404.astro'), /noindex>/);
});

test('robots.txt і карта сайту: усе, крім сторінок правок; ігри й розробники з датою зміни', async () => {
  const site = new URL('https://catalog.pages.dev');
  const { GET: robots } = await import('../src/pages/robots.txt.ts');
  const text = await robots({ site }).text();
  assert.match(text, /^User-agent: \*\nAllow: \/\nDisallow: \/edits\/\n\nSitemap: https:\/\/catalog\.pages\.dev\/sitemap\.xml\n$/);
  assert.doesNotMatch(await robots({ site: undefined }).text(), /Sitemap/);

  const { GET: sitemap } = await import('../src/pages/sitemap.xml.ts');
  const xml = await sitemap({ site }).text();
  const games = JSON.parse(file('src/data/games.json'));
  const developers = JSON.parse(file('src/data/developers.json'));
  const news = JSON.parse(file('src/data/catalog-news.json')).filter(item => !item.draft);
  const { systemPages } = await import('../src/lib/system-pages.ts');
  assert.equal(xml.match(/<url>/g).length, 8 + systemPages.length + games.length + developers.length + news.length);
  assert.match(xml, /<loc>https:\/\/catalog\.pages\.dev\/guide\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/catalog\.pages\.dev\/news\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/catalog\.pages\.dev\/export\/<\/loc>/);
  assert.match(xml, new RegExp(`<loc>https://catalog\\.pages\\.dev/games/${games[0].slug}/</loc>`));
  assert.doesNotMatch(xml, /\/edits\//);
  assert.doesNotMatch(await sitemap({ site: undefined }).text(), /<url>/);
});

test('назви: коротка «Хтива ігротека» й описова «Каталог хтивих українських ігор»; у прев\'ю — без повтору', async () => {
  const { siteName, siteFullName, documentTitle } = await import('../src/lib/site.ts');
  assert.deepEqual([siteName, siteFullName], ['Хтива ігротека', 'Каталог хтивих українських ігор']);
  assert.equal(documentTitle('Ігри'), 'Ігри — Хтива ігротека');
  assert.equal(documentTitle(), 'Хтива ігротека — каталог хтивих українських ігор');
  const layout = file('src/layouts/BaseLayout.astro');
  assert.match(layout, /<title>\{documentTitle\(title\)\}<\/title>/);
  assert.match(layout, /<meta property="og:site_name" content=\{siteName\} \/>/);
  assert.match(layout, /<meta property="og:title" content=\{title \?\? siteFullName\} \/>/);
  assert.match(layout, /class="brand"[^>]*>\s*\{siteName\}/);
  assert.match(layout, /<p class="footer-title"><strong>\{siteName\}<\/strong> <span>· \{siteFullName\} · 18\+<\/span><\/p>/);
  assert.match(file('src/pages/index.astro'), /<h1>\{siteFullName\}<\/h1>/);
  // Pages give only their own title: the names are added by the layout.
  for (const page of ['index.astro', 'games/index.astro', 'games/[slug]/index.astro', 'developers/index.astro', 'developers/[slug].astro',
    'news/index.astro', 'news/[slug].astro', 'about.astro', 'warnings.astro', 'rights-holders.astro', '404.astro'])
    assert.doesNotMatch(file(`src/pages/${page}`), /title="[^"]*(Каталог|ігротека)|Каталог українських ігор|NSFW/, page);
  assert.doesNotMatch(file('src/pages/index.astro'), /<BaseLayout\s+title=/);
});

test('адреса сайту для збірки: неправильна SITE_URL зупиняє main, а в гілці лише попереджає', async () => {
  const { siteUrl } = await import('../scripts/site-url.mjs');
  const warnings = [];
  const warn = message => warnings.push(message);
  assert.equal(siteUrl({}), undefined);
  assert.equal(siteUrl({ SITE_URL: '  ' }), undefined);
  assert.equal(siteUrl({ SITE_URL: ' https://khtyva-ihroteka.example.workers.dev/ ' }), 'https://khtyva-ihroteka.example.workers.dev');
  assert.throws(() => siteUrl({ SITE_URL: 'khtyva-ihroteka.example.workers.dev' }), /SITE_URL має бути повною адресою/);
  assert.throws(() => siteUrl({ SITE_URL: 'https//x', WORKERS_CI_BRANCH: 'main' }), /"https\/\/x"/);
  assert.equal(siteUrl({ SITE_URL: 'khtyva-ihroteka.example.workers.dev', WORKERS_CI_BRANCH: 'claude/x' }, { warn }), undefined);
  assert.match(warnings[0], /Тестова збірка гілки claude\/x — без канонічних адрес/);
});
