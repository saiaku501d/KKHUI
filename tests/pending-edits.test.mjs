import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pendingEditsSchema, publicPendingEdits, writePendingEdits } from '../scripts/pending-edits.mjs';
import { pendingRows, pendingTitle } from '../src/lib/edit-history.ts';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const items = [
  { id: 'catalog:1', origin: 'catalog_editor', status: 'needs_review', observedAt: '2026-12-11T10:00:00.000Z',
    edit: { kind: 'game', recordId: 'game-a', origin: 'editor', sourceUrl: 'https://secret.example/hidden',
      changes: [{ field: 'title', before: 'Old', after: 'Secret new title' }, { field: 'links', before: [], after: [{ url: 'https://hidden.example' }] }] } },
  { id: 'catalog:2', origin: 'catalog_editor', status: 'needs_review', observedAt: '2026-12-11T09:00:00.000Z',
    edit: { kind: 'developer', recordId: 'dev-new', origin: 'editor', create: { name: 'Unpublished Studio' }, changes: [{ field: 'name', after: 'Unpublished Studio' }] } },
  { id: 'itch-description:game-b', origin: 'catalog_itch', status: 'changed', applying: true, observedAt: '2026-12-10T09:00:00.000Z',
    edit: { kind: 'game', recordId: 'game-b', origin: 'itch', changes: [{ field: 'sourceDescriptions', after: [{ text: 'Raw text' }] }] } },
  { id: 'catalog:3', origin: 'catalog_editor', status: 'accepted', edit: { kind: 'game', recordId: 'game-a', changes: [{ field: 'engine' }] } },
  { id: 'catalog:4', origin: 'catalog_editor', status: 'rejected', edit: { kind: 'game', recordId: 'game-a', changes: [{ field: 'engine' }] } },
  { id: 'hist:1', origin: 'steam_history', status: 'observed', gameId: 'game-a' },
  { id: 'community:5', origin: 'community', status: 'needs_review', gameId: 'game-c', observedAt: '2026-12-09T09:00:00.000Z',
    title: 'Private title', summary: 'Private message', details: { message: 'Private message' } },
  { id: 'desc:6', origin: 'catalog_editor', status: 'needs_review', observedAt: '2026-12-08T09:00:00.000Z',
    edit: { kind: 'description', recordId: 'game-a', changes: [{ field: 'text', after: 'Private description' }] } },
];

test('публічний список правок на перевірці: лише запис, поля, походження й час — без значень', () => {
  const pending = publicPendingEdits(items);
  assert.ok(pendingEditsSchema.safeParse(pending).success);
  assert.deepEqual(pending.map(edit => [edit.subject, edit.action, edit.fields, edit.origin, edit.applying]), [
    [{ kind: 'game', id: 'game-a' }, 'updated', ['title', 'links'], 'editor', undefined],
    [{ kind: 'developer', id: 'dev-new' }, 'created', ['name'], 'editor', undefined],
    [{ kind: 'game', id: 'game-b' }, 'updated', ['sourceDescriptions'], 'itch', true],
    [{ kind: 'game', id: 'game-c' }, 'message', [], 'community', undefined],
    [{ kind: 'game', id: 'game-a' }, 'updated', ['catalogDescription'], 'editor', undefined],
  ]);
  const text = JSON.stringify(pending);
  for (const secret of ['Secret new title', 'hidden.example', 'secret.example', 'Unpublished Studio', 'Raw text', 'Private', 'catalog:1'])
    assert.ok(!text.includes(secret), secret);
  assert.match(pending[0].key, /^[0-9a-f]{16}$/);
});

test('файл переписується лише тоді, коли список змінився', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'kkhui-pending-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'pending-edits.json');
  assert.equal(await writePendingEdits(items, path), true);
  assert.equal(await writePendingEdits(items, path), false);
  assert.equal(JSON.parse(await readFile(path, 'utf8')).length, 5);
});

test('сайт: рядки «На перевірці» без посилань; сторінка /edits/ і посилання в підвалі', () => {
  const pending = publicPendingEdits(items);
  const rows = pendingRows('game', 'game-a', pending);
  assert.deepEqual(rows.map(row => [row.status, row.href, row.title]), [['pending', '', 'Українська назва, Посилання'], ['pending', '', 'Опис каталогу']]);
  assert.equal(pendingTitle(pending.find(edit => edit.action === 'created')), 'Додавання до каталогу');
  assert.equal(pendingTitle(pending.find(edit => edit.action === 'message')), 'Повідомлення');
  const page = file('src/pages/edits/index.astro');
  assert.match(page, /<h2 id="waiting-title">На перевірці/);
  assert.match(page, /<h2 id="history-title">Історія правок/);
  assert.match(page, /noindex>/);
  assert.match(file('src/layouts/BaseLayout.astro'), /<a href="\/edits\/" aria-current=\{current\("\/edits"\)\}><Icon name="plus-circle" size=\{17\} \/>Долучитися<\/a>/);
  assert.match(file('scripts/review-queue.mjs'), /await writePendingEdits\(items, at\(pendingEditsPath\)\);/);
});
