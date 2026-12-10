import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('пошуковики: адреса сайту з SITE_URL, канонічні адреси й Open Graph без зображень', () => {
  assert.match(file('astro.config.mjs'), /\.process\.env\.SITE_URL \|\| undefined/);
  const layout = file('src/layouts/BaseLayout.astro');
  assert.match(layout, /const canonical = Astro\.site \? new URL\(Astro\.url\.pathname, Astro\.site\)\.href : null;/);
  assert.match(layout, /<link rel="canonical" href=\{canonical\} \/>/);
  for (const property of ['og:site_name', 'og:type', 'og:locale', 'og:title', 'og:description', 'og:url'])
    assert.match(layout, new RegExp(`property="${property}"`), property);
  assert.doesNotMatch(layout, /og:image/, 'обкладинки можуть бути відвертими');
  assert.match(layout, /<meta name="rating" content="adult" \/>/);
});

test('описи сторінок і заборона індексувати сторінки правок і 404', () => {
  assert.match(file('src/pages/games/[slug].astro'), /description=\{pageDescription\}/);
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
  assert.equal(xml.match(/<url>/g).length, 7 + games.length + developers.length + news.length);
  assert.match(xml, /<loc>https:\/\/catalog\.pages\.dev\/news\/<\/loc>/);
  assert.match(xml, new RegExp(`<loc>https://catalog\\.pages\\.dev/games/${games[0].slug}/</loc>`));
  assert.doesNotMatch(xml, /\/edits\//);
  assert.doesNotMatch(await sitemap({ site: undefined }).text(), /<url>/);
});
