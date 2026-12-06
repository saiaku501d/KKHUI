import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {appendHistory, entriesFromAudit, entriesFromQueue, historyEntry, mergeHistory, readHistory} from '../scripts/edit-history.mjs';
import {formatHistoryValue} from '../src/lib/edit-history.ts';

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
  assert.equal(formatHistoryValue('developerIds', ['d', 'x'], context), 'Студія, x');
  assert.equal(formatHistoryValue('links', [{id: 'l', label: 'Steam', url: 'https://s', public: false}], context), 'Steam: https://s (приховане)');
  assert.equal(formatHistoryValue('regionalAvailability', [{linkId: 'l', regions: {ru: {access: 'available', purchase: 'unavailable'}}}], context),
    'Steam, Росія: доступ — Доступно, придбання — Недоступно');
  assert.equal(formatHistoryValue('title', undefined, context), '—');
  assert.equal(formatHistoryValue('steam', {appId: '123'}, context), 'AppID 123');
});
