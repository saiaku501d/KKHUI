import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formatHistoryValue } from '../src/lib/edit-history.ts';
import { editableFields } from '../scripts/edit-fields.mjs';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const context = { developers: new Map(), links: [] };

test('треш: поле гри — лише true або нічого; перемикач у редакторі; в історії змін', () => {
  assert.match(file('scripts/validate-data.mjs'), /trash: z\.literal\(true\)\.optional\(\)/);
  const editor = file('scripts/game-editor.mjs');
  assert.match(editor, /name="trash" value="1"/);
  assert.match(editor, /\$\{trashField\(game\.trash === true\)\}/);
  assert.match(editor, /\$\{trashField\(\)\}/);
  assert.match(editor, /if \(!nextGame\.trash\) delete nextGame\.trash;/);
  assert.equal(editableFields.game.trash, 'Треш');
  assert.equal(formatHistoryValue('trash', true, context), 'Так');
  assert.equal(formatHistoryValue('trash', undefined, context), '—');
});

test('треш у каталозі — група в самому низу, ✕ за замовчуванням; ?trash=show і ?trash=yes; експорт — з тим самим', () => {
  const catalog = file('src/components/GameCatalog.astro');
  assert.match(catalog, /trash: JSON\.stringify\(game\.trash \? \['yes'\] : \[\]\)/);
  assert.match(catalog, /data-trash=\{card\.trash\}/);
  assert.match(catalog, /<input type="checkbox" name="trash" value="yes" data-default="exclude"\/>/);
  // The last group of the filters, before the link to the export.
  assert.ok(catalog.indexOf('data-filter-group="trash"') > catalog.indexOf('data-filter-group="developer"'));
  assert.ok(catalog.indexOf('data-filter-group="trash"') < catalog.indexOf('id="catalog-export"'));
  assert.match(catalog, /setState\(input, value === 'show' \? '' : value === input\.value \? 'include' : defaultOf\(input\)\)/);
  assert.match(catalog, /else if \(state === 'exclude'\) url\.searchParams\.append\(input\.name, 'no'\)/);
  const exportSource = file('src/lib/catalog-export.ts');
  assert.match(exportSource, /trash: \[game\.trash \? 'yes' : 'no'\]/);
  assert.match(exportSource, /\{ id: 'trash', label: 'Треш', options:/);
  // Shown where the game is: its card, its page, «Про каталог»; left out of «нещодавно додані» on the home page.
  assert.match(file('src/components/GameCard.astro'), /\{game\.trash && <span class="trash-badge"/);
  assert.match(file('src/components/GameInfoSidebar.astro'), /\{trash && <span class="content-badge" data-trash/);
  assert.match(file('src/pages/about.astro'), /<dt>\{trashLabel\}<\/dt><dd>\{trashDescription\}<\/dd>/);
  // Neither among the recently added nor among the games' updates on the home page.
  assert.equal(file('src/pages/index.astro').match(/!\(game as \{ trash\?: true \}\)\.trash/g).length, 2);
});
