import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {appendHistory, entriesFromAudit, entriesFromQueue, historyEntry, mergeHistory, readHistory} from '../scripts/edit-history.mjs';
import {fieldsSummary, formatHistoryValue, originDetail, queueRows} from '../src/lib/edit-history.ts';
import {localReviewQueue} from '../src/lib/local-review-queue.mjs';

const edit = (over = {}) => ({id: 'catalog:1', origin: 'editor', kind: 'game', recordId: 'g', ...over});

test('запис історії: суб’єкт, поля опису й без приміток редактора', () => {
  const entry = historyEntry(edit({sourceUrl: 'https://example.org'}), {appliedAt: '2026-12-06T10:00:00.000Z',
    changes: [{field: 'title', before: 'Старе', after: 'Нове'}, {field: 'cover', before: null, after: undefined}]});
  assert.deepEqual({...entry, id: undefined}, {id: undefined, proposalId: 'catalog:1', subject: {kind: 'game', id: 'g'},
    appliedAt: '2026-12-06T10:00:00.000Z', origin: 'editor', action: 'updated', sourceUrl: 'https://example.org',
    changes: [{field: 'title', before: 'Старе', after: 'Нове'}, {field: 'cover', before: null}]});
  const description = historyEntry(edit({kind: 'description'}), {appliedAt: '2026-12-06T10:00:00.000Z', changes: [{field: 'text', before: '', after: 'Опис'}]});
  assert.deepEqual([description.subject, description.changes[0].field], [{kind: 'game', id: 'g'}, 'catalogDescription']);
  assert.equal(historyEntry(edit({kind: 'developer', create: true}), {appliedAt: 'x', changes: [{field: 'name', after: 'Студія'}]}).action, 'created');
});

test('історія не дублює правок, а запис зі значеннями замінює давній запис лише з полями', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'kkhui-history-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const path = join(dir, 'edit-history.json');
  const audit = entriesFromAudit([JSON.stringify({action: 'developer_updated', developerId: 'd', editedAt: '2026-11-21T13:49:24.308Z',
    changedFields: ['name', 'links'], proposalId: 'catalog:2'})], 'developer');
  assert.equal(audit[0].fieldsOnly, true);
  await appendHistory(audit, path);
  const queue = {entries: {
    'catalog:2': {edit: edit({id: 'catalog:2', kind: 'developer', recordId: 'd'}), decision: {verdict: 'accepted', decidedAt: '2026-11-21T13:49:24.308Z',
      changes: [{field: 'name', before: 'A', after: 'B'}]}},
    'catalog:3': {edit: edit({id: 'catalog:3'}), decision: {verdict: 'rejected', decidedAt: '2026-11-22T00:00:00.000Z', changes: []}},
  }};
  await appendHistory(entriesFromQueue(queue), path);
  await appendHistory(entriesFromQueue(queue), path);
  const stored = await readHistory(path);
  assert.equal(stored.length, 1);
  assert.deepEqual(stored[0].changes, [{field: 'name', before: 'A', after: 'B'}]);
  assert.equal(stored[0].fieldsOnly, undefined);
  assert.deepEqual(mergeHistory([], [{...stored[0], appliedAt: '2026-12-02T00:00:00Z', proposalId: 'p2'}, {...stored[0], proposalId: 'p1'}])
    .map(item => item.proposalId), ['p1', 'p2']);
});

test('значення полів показуються зрозуміло', () => {
  const context = {developers: new Map([['d', 'Студія']]), links: [{id: 'l', label: 'Steam', platform: 'steam'}]};
  assert.equal(formatHistoryValue('localization.uk', 'available', context), 'Є');
  assert.equal(formatHistoryValue('developerIds', ['d', 'x'], context), 'Студія, x (вилучено з каталогу)', 'невідомий ID — як вилучений розробник');
  assert.equal(formatHistoryValue('links', [{id: 'l', label: 'Steam', url: 'https://s', public: false}], context), 'Steam: https://s (приховане)');
  assert.equal(formatHistoryValue('regionalAvailability', [{linkId: 'l', regions: {ru: {access: 'available', purchase: 'unavailable'}}}], context),
    'Steam, Росія: доступ — Доступно, придбання — Недоступно');
  assert.equal(formatHistoryValue('title', undefined, context), '—');
  assert.equal(formatHistoryValue('steam', {appId: '123'}, context), 'AppID 123');
});

test('рядок історії: короткий перелік полів і походження', () => {
  assert.equal(fieldsSummary(['title', 'links', 'genres', 'cover', 'engine']), 'Українська назва, Посилання, Жанри +2');
  assert.equal(fieldsSummary(['catalogDescription']), 'Опис каталогу');
  assert.equal(originDetail('https://store.steampowered.com/app/4546480/Game/'), 'AppID 4546480');
  assert.equal(originDetail('https://www.patreon.com/x'), 'patreon.com');
  assert.equal(originDetail(undefined), undefined);
});

test('неприйняті правки з локальної черги ведуть у редакторську чергу; прийняті туди не потрапляють', () => {
  const items = [
    {id: 'catalog:1', status: 'needs_review', edit: {kind: 'game', recordId: 'g', origin: 'editor', observedAt: '2026-12-06T10:00:00Z', changes: [{field: 'title'}]}},
    {id: 'desc:1', status: 'changed', edit: {kind: 'description', recordId: 'g', observedAt: '2026-12-05T10:00:00Z', changes: [{field: 'text'}]}},
    {id: 'steam-cover:g', status: 'rejected', edit: {kind: 'game', recordId: 'g', origin: 'steam', changes: [{field: 'cover'}]}},
    {id: 'catalog:2', status: 'needs_review', applying: true, edit: {kind: 'game', recordId: 'g', changes: [{field: 'links'}]}},
    {id: 'catalog:3', status: 'accepted', edit: {kind: 'game', recordId: 'g', changes: [{field: 'title'}]}},
    {id: 'catalog:4', status: 'needs_review', edit: {kind: 'developer', recordId: 'g', changes: [{field: 'name'}]}},
    {id: 'steam_localization:x', status: 'needs_review', gameId: 'g'},
  ];
  const rows = queueRows(items, 'game', 'g');
  assert.deepEqual(rows.map(row => [row.key, row.status, row.title]), [
    ['catalog:1', 'pending', 'Українська назва'], ['desc:1', 'pending', 'Опис каталогу'],
    ['steam-cover:g', 'rejected', 'Обкладинка'], ['catalog:2', 'applying', 'Посилання'],
  ]);
  assert.equal(rows[0].href, 'http://127.0.0.1:4311/?id=catalog%3A1');
  assert.ok(rows.every(row => row.external));
  assert.equal(rows[2].origin, 'Синхронізація Steam');
  // Outside the Astro dev server the local queue is never read.
  assert.deepEqual(localReviewQueue(), []);
});
