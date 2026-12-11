import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ukrainianFirst } from '../src/lib/description-order.ts';
import { showBalancePoints } from '../src/lib/catalog-sort.ts';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('описи: перша українська вкладка — першою, решта в сталому порядку', () => {
  const tabs = [{ id: 'twitter', language: 'en' }, { id: 'facebook', language: 'en' }, { id: 'kutok', language: 'uk' }, { id: 'site', language: 'uk' }];
  assert.deepEqual(ukrainianFirst(tabs, tab => tab.language).map(tab => tab.id), ['kutok', 'twitter', 'facebook', 'site']);
  assert.deepEqual(ukrainianFirst(tabs.slice(0, 2), tab => tab.language).map(tab => tab.id), ['twitter', 'facebook'], 'без української — як було');
  const catalogFirst = [{ id: 'catalog', language: 'uk' }, { id: 'steam', language: 'uk' }];
  assert.deepEqual(ukrainianFirst(catalogFirst, tab => tab.language), catalogFirst);
  assert.match(file('src/components/DescriptionTabs.astro'), /const tabs = ukrainianFirst\(allTabs,/);
});

test('новини гри без прапорів мови', () => {
  assert.doesNotMatch(file('src/components/GameNews.astro'), /description-flags|class="flag"/);
});

test('бали балансу в каталозі вимкнено одним перемикачем', () => {
  assert.equal(showBalancePoints, false);
  const catalog = file('src/components/GameCatalog.astro');
  assert.match(catalog, /<GameCard game=\{card\.game as any\} showBalance=\{showBalancePoints\} \/>/);
  assert.match(catalog, /\{showBalancePoints && <option value="balance">За балансом балів<\/option>\}/);
});
