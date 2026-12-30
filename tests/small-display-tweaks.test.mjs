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

test('шапка й підвал: «Правки» в шапці; ліворуч назви й сторінки про каталог, праворуч іконки Telegram і GitHub', async () => {
  const layout = file('src/layouts/BaseLayout.astro');
  const header = layout.slice(layout.indexOf('<header'), layout.indexOf('</header>'));
  const footer = layout.slice(layout.indexOf('<footer'), layout.indexOf('</footer>'));
  assert.match(header, /<a href="\/edits\/" aria-current=\{current\("\/edits"\)\}><Icon name="plus-circle" size=\{17\} \/>Долучитися<\/a>/);
  assert.doesNotMatch(footer, /href="\/edits\/"/);
  const main = footer.slice(footer.indexOf('footer-main'), footer.indexOf('footer-social'));
  for (const page of ['/about/', '/warnings/', '/rights-holders/']) assert.match(main, new RegExp(`href="${page}"`), page);
  const social = footer.slice(footer.indexOf('footer-social'));
  assert.match(social, /platform-icons\/telegram\.svg/);
  assert.match(social, /\{repository && \(/);
  assert.match(social, /platform-icons\/github\.svg/);
  assert.match(social, /aria-label=\{`Зворотний зв'язок · \$\{contact\.label\}`\}/);
  const { projectRepository } = await import('../src/lib/project-contact.ts');
  assert.equal(projectRepository?.url, 'https://github.com/saiaku501d/KKHUI', 'GitHub у підвалі — з публічного посилання в project-links.json');
  assert.ok(readFileSync(new URL('../public/platform-icons/github.svg', import.meta.url), 'utf8').includes('<svg'));
});
