import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const catalog = readFileSync(join(root,'src/components/GameCatalog.astro'),'utf8');
const card = readFileSync(join(root,'src/components/GameCard.astro'),'utf8');

test('Grid shares width; cards stretch to their track', () => {
  assert.match(catalog,/grid-template-columns:repeat\(auto-fill,minmax\(min\(100%,170px\),1fr\)\)/);
  assert.match(catalog,/\.game-item\{min-width:0;width:100%;max-width:100%\}/);
  assert.match(card,/\.game-card\{box-sizing:border-box;width:100%;max-width:100%;height:auto/);
});

test('Portrait aspect ratio and constant compact content remain', () => {
  assert.match(card,/\.cover-link\{[^}]*aspect-ratio:2\/3/);
  // Текст картки лежить на тлі сторінки: без власного тла, рамки та дати оновлення.
  assert.doesNotMatch(card.match(/\.game-card\{[^}]*\}/)[0],/background|border(?!-box)/);
  assert.doesNotMatch(card,/CatalogUpdated/);
  assert.match(card,/\.game-name\{[^}]*text-overflow:ellipsis/);
  assert.match(card,/\.developers\{[^}]*text-overflow:ellipsis/);
});

test('Catalog still has original multi-filter groups and URL behaviour', () => {
  for (const name of ['genre','tag','status','engine','store','uk','developer']) {
    assert.ok(catalog.includes(`data-filter-group="${name}"`),name);
  }
  assert.ok(catalog.includes("window.addEventListener('popstate', readUrl)"));
});
