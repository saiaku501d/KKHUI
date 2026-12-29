import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formatHistoryDate } from '../src/lib/edit-history.ts';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const page = file('src/pages/edits/index.astro');

test('«Долучитися»: три колонки — віхи ліворуч, правки посередині, кнопки праворуч; бокові «плавають» до кінця сторінки', () => {
  assert.match(page, /grid-template-columns:200px minmax\(0,1fr\) 230px;grid-template-areas:'left center right'/);
  assert.match(page, /\.side\{position:sticky;top:calc\(var\(--header-height\) \+ 18px\)/);
  assert.match(page, /<aside class="side right" aria-label="Як допомогти">/);
  assert.match(page, /<aside class="side left milestones" aria-labelledby="milestones-title">/);
  // On a phone the ways to help come first.
  assert.match(page, /grid-template-areas:'right' 'center' 'left'/);
  // Hidden rows stay hidden whatever display they have.
  assert.match(page, /\.edits-page \[hidden\]\{display:none !important\}/);
  assert.equal(formatHistoryDate('2026-12-11T23:32:54.164Z'), '12.12.2026');
});

test('кнопки без описів, у групах: запропонувати гру й розробника · виправити · посібник · експорт · Telegram окремо', () => {
  const actions = page.slice(page.indexOf('<nav class="actions">'), page.indexOf('</nav>', page.indexOf('<nav class="actions">')));
  const groups = actions.split('<div class="group">').slice(1).map(group => [...group.matchAll(/href="([^"]+)"/g)].map(match => match[1]));
  assert.deepEqual(groups, [['/suggest-game/', '/suggest-developer/'], ['/games/'], ['/guide/', '/data-sources/'], ['/export/']]);
  assert.doesNotMatch(actions, /<span>/, 'без описів під кнопками');
  assert.match(actions, /<a class="action contact" href=\{feedbackHref\}/);
});

test('історія — усі правки: фільтри «хто» (Steam за замовчуванням ✕), «що», «рішення»; сторінки по 50; адреса', () => {
  assert.match(page, /const pageSize = 50;/);
  assert.match(page, /\{ value: 'steam', label: 'Синхронізація Steam', default: 'exclude' \}/);
  assert.match(page, /\{ value: 'created', label: 'Додавання запису' \}, \{ value: 'updated', label: 'Редагування' \}/);
  assert.match(page, /\{ value: 'accepted', label: 'Прийнято', count: applied\.length \}, \{ value: 'rejected', label: 'Відхилено', count: 0 \}/);
  assert.match(page, /data-origin=\{entry\.origin\} data-action=\{entry\.action\}\s+data-decision="accepted" hidden=\{!defaultPage\.has\(index\)\}/);
  // Built with the default view: without Steam's syncs, the first page.
  assert.match(page, /const shownByDefault = applied\.flatMap\(\(entry, index\) => entry\.origin === 'steam' \? \[\] : \[index\]\);/);
  // Three states by clicking, as in the catalog; the address keeps them («f» — differs from the default view).
  assert.match(page, /const cycle: FilterState\[\] = \['', 'include', 'exclude'\];/);
  assert.match(page, /url\.searchParams\.set\('f', '1'\)/);
  assert.match(page, /if \(page > 1\) url\.searchParams\.set\('page', String\(page\)\);/);
  // The suggestion a visitor came for (?ref=) shows even on another page or filtered out.
  assert.match(page, /if \(row\.closest\('\[data-history-list\]'\)\) reveal\(row\);/);
});
