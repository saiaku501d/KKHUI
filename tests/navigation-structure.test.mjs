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
