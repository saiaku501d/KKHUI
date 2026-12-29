import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { editMilestones, milestoneOf } from '../src/lib/edit-milestones.ts';
import { historyRows, pendingRows } from '../src/lib/edit-history.ts';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('віхи правок: перша публічна й перша користувацька — за номером пропозиції', () => {
  assert.deepEqual(editMilestones.map(item => [item.ref, item.label]), [
    ['H7YC93N3', 'Перша публічна правка'], ['AN7SSVCM', 'Перша користувацька правка']]);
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
  assert.match(file('src/components/EditHistory.astro'), /\{row\.milestone && <span class="milestone" title=\{`\$\{row\.milestone\.label\}\. \$\{row\.milestone\.about\}`\} aria-label=\{row\.milestone\.label\}>★<\/span>\}/);
});

test('віхи на «Долучитися» (рядки, окремий блок, рядки з Worker) і на сторінці правки — золотий бейдж', () => {
  const edits = file('src/pages/edits/index.astro');
  assert.equal(edits.match(/\{milestoneOf\((edit|entry)\.ref\) && <MilestoneBadge milestone=\{milestoneOf\(\1\.ref\)!\} \/>\}/g).length, 2);
  assert.match(edits, /<h2 id="milestones-title" class="side-title">Віхи<\/h2>/);
  assert.match(edits, /const milestone = live\.milestones\[item\.ref\];/);
  assert.match(edits, /import '\.\.\/\.\.\/styles\/milestone-badge\.css';/);
  assert.match(file('src/pages/edits/[id].astro'), /\{milestone && <p class="milestone-line"><MilestoneBadge milestone=\{milestone\} \/><span>\{milestone\.about\}<\/span><\/p>\}/);
  assert.match(file('src/styles/milestone-badge.css'), /\.milestone-badge\{/);
});
