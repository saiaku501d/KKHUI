import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { editKindOf, editKinds } from '../src/lib/edit-kinds.ts';
import { icons } from '../src/lib/icons.ts';
import { historyRows } from '../src/lib/edit-history.ts';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('вид правки за її суттю: додавання; одне коло полів — свій знак; суміш — звичайна правка; повідомлення', () => {
  assert.equal(editKindOf('created', ['title', 'links']), 'added');
  assert.equal(editKindOf('message', []), 'message');
  assert.equal(editKindOf('updated', ['covers']), 'cover');
  assert.equal(editKindOf('updated', ['cover']), 'cover', 'давня назва поля');
  assert.equal(editKindOf('updated', ['links']), 'links');
  assert.equal(editKindOf('updated', ['catalogDescription', 'sourceDescriptions']), 'description');
  assert.equal(editKindOf('updated', ['releaseStatus', 'dates.releaseMilestone', 'year']), 'dates');
  assert.equal(editKindOf('updated', ['localization.uk', 'regionalAvailability']), 'language');
  assert.equal(editKindOf('updated', ['ratings']), 'ratings');
  assert.equal(editKindOf('updated', ['avatar']), 'avatar');
  assert.equal(editKindOf('updated', ['title', 'engine']), 'edit');
  assert.equal(editKindOf('updated', ['links', 'covers']), 'edit', 'суміш різного — звичайна правка');
  // Every kind has a name for a reader and a sign: an icon of the site (src/lib/icons.ts).
  for (const [kind, { label, icon }] of Object.entries(editKinds)) assert.ok(label && icons[icon], kind);
});

test('знаки правок: на «Долучитися» (зокрема з Worker\'а), у бічній панелі — менші, на сторінці правки', () => {
  const edits = file('src/pages/edits/index.astro');
  assert.match(edits, /<EditIcon kind=\{editKindOf\(edit\.action, edit\.fields\)\} \/>/);
  assert.match(edits, /<EditIcon kind=\{editKindOf\(entry\.action, entry\.changes\.map\(change => change\.field\)\)\} \/>/);
  assert.match(edits, /: item\.kind === 'claim' \|\| item\.kind === 'dispute' \|\| item\.kind === 'material' \|\| item\.kind === 'news' \? item\.kind/);
  assert.match(edits, /editKindOf\('updated', item\.fields\.map\(key => live\.fieldPaths\[key\] \?\? key\)\)/);
  assert.match(file('src/components/EditHistory.astro'), /<EditIcon kind=\{row\.kind\} small \/>/);
  assert.match(file('src/pages/edits/[id].astro'), /<h1><EditIcon kind=\{editKindOf\(item\.action, item\.changes\.map\(change => change\.field\)\)\} \/>\{heading\}<\/h1>/);
  const rows = historyRows('game', 'game-night-adventure-13599ca892f78632');
  assert.ok(rows.every(row => row.kind in editKinds));
  // Global styles: the rows the page builds in the browser carry the sign too.
  assert.match(file('src/styles/edit-icon.css'), /\.edit-icon\[data-kind='added'\]\{/);
});
