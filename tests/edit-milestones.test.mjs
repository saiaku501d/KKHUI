import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { editMilestones, milestoneFor, milestoneOf } from '../src/lib/edit-milestones.ts';
import { historyRows, pendingRows } from '../src/lib/edit-history.ts';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('віхи правок: перша — за правкою з історії; перша публічна й перша користувацька — за номером пропозиції', () => {
  assert.deepEqual(editMilestones.map(item => [item.edit ?? item.ref, item.label]), [
    ['history-c1fadfb5-dc89-41ba-85cb-e4b922e760fa', 'Перша правка'], ['H7YC93N3', 'Перша публічна правка'], ['AN7SSVCM', 'Перша користувацька правка']]);
  assert.equal(milestoneFor({ id: 'history-c1fadfb5-dc89-41ba-85cb-e4b922e760fa' }).label, 'Перша правка');
  assert.equal(milestoneFor({ id: 'history-x', ref: 'H7YC93N3' }).label, 'Перша публічна правка');
  assert.equal(milestoneFor({ id: 'history-x' }), undefined);
  // One of the two, never both; an edit must be in the history.
  assert.match(file('scripts/validate-data.mjs'), /\.refine\(item => Boolean\(item\.ref\) !== Boolean\(item\.edit\)/);
  assert.match(file('scripts/validate-data.mjs'), /правки \$\{item\.edit\} немає в історії/);
  assert.equal(milestoneOf('H7YC93N3').label, 'Перша публічна правка');
  assert.equal(milestoneOf('ZZZZZZZZ'), undefined);
  assert.equal(milestoneOf(undefined), undefined);
  assert.match(file('scripts/validate-data.mjs'), /loadData\("src\/data\/edit-milestones\.json"/);
});

test('віхи в бічній панелі — зірка: у прийнятої правки й у тієї, що чекає', () => {
  const night = historyRows('game', 'game-night-adventure-13599ca892f78632').find(row => row.milestone);
  assert.equal(night?.milestone.label, 'Перша публічна правка');
  const waiting = pendingRows('game', 'game-yuna-reborn-5ac72d2dbf3e096f', [{ key: 'k', subject: { kind: 'game', id: 'game-yuna-reborn-5ac72d2dbf3e096f' },
    action: 'updated', fields: ['title'], origin: 'community', at: '2026-12-29T10:03:53.254Z', ref: 'AN7SSVCM' }]);
  assert.equal(waiting[0].milestone.label, 'Перша користувацька правка');
  assert.match(file('src/components/EditHistory.astro'), /\{row\.milestone && <span class="milestone" title=\{`\$\{row\.milestone\.label\}\. \$\{row\.milestone\.about\}`\} aria-label=\{row\.milestone\.label\}><Icon name="star" size=\{13\} \/><\/span>\}/);
});

test('віхи на «Долучитися» (рядки, окремий блок, рядки з Worker) і на сторінці правки — золотий бейдж', () => {
  const edits = file('src/pages/edits/index.astro');
  // One badge per milestone: the first applied part of the suggestion, else the waiting one.
  assert.match(edits, /\{badged\.has\(`waiting:\$\{edit\.ref\}`\) && <MilestoneBadge milestone=\{milestoneOf\(edit\.ref\)!\} \/>\}/);
  assert.match(edits, /\{!item\.rejected && badged\.has\(`entry:\$\{entry\.id\}`\) && <MilestoneBadge milestone=\{milestoneFor\(item\.entry\)!\} \/>\}/);
  assert.match(edits, /const first = applied\.findLast\(entry => entry\.ref === milestone\.ref\);/);
  // Applied parts show the suggestion's number: its parts are seen as one.
  assert.match(edits, /\{entry\.ref && <> · № \{entry\.ref\}<\/>\}/);
  assert.match(edits, /<h2 id="milestones-title" class="side-title">Віхи<\/h2>/);
  assert.match(edits, /const milestone = live\.milestones\[item\.ref\];/);
  assert.match(edits, /import '\.\.\/\.\.\/styles\/milestone-badge\.css';/);
  assert.match(file('src/pages/edits/[id].astro'), /\{milestone && <p class="milestone-line"><MilestoneBadge milestone=\{milestone\} \/><span>\{milestone\.about\}<\/span><\/p>\}/);
  assert.match(file('src/styles/milestone-badge.css'), /\.milestone-badge\{/);
});

test('бічна панель: зірка віхи — на одному рядку (перша прийнята частина пропозиції)', () => {
  const rows = historyRows('game', 'game-yuna-reborn-5ac72d2dbf3e096f');
  assert.equal(rows.filter(row => row.milestone).length, 1);
});
