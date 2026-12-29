import test from 'node:test';
import assert from 'node:assert/strict';
import { auditTrail, restoreValues, sha256 } from '../scripts/restore-edit-values.mjs';
import { formatHistoryValue } from '../src/lib/edit-history.ts';
import { readFileSync } from 'node:fs';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const json = value => JSON.stringify(value, null, 2) + '\n';
const games = (title, uk) => [{ id: 'g', title, localization: { uk, ru: 'unavailable' } }, { id: 'h', title: 'Інша' }];
// Three states of games.json: before the first edit, after it (= before the second), after the second with a sync's
// write in between (the third copy is not the second edit's «after»).
const copies = {
  'data/backups/manual/game-1.json': json(games('Стара', 'not_collected')),
  'data/backups/manual/game-2.json': json(games('Нова', 'available')),
  'data/backups/manual/game-3.json': json([...games('Ще новіша', 'available'), { id: 'synced' }]),
};
const readCopy = async path => copies[path] ?? null;
const audit = (editedAt, backup, before, after, extra = {}) => JSON.stringify({ action: 'game_updated', gameId: 'g', editedAt,
  changedFields: ['title', 'localization'], beforeHash: sha256(copies[before]), afterHash: sha256(after), backup, ...extra });
const lines = [
  audit('2026-11-20T10:00:00.000Z', 'data/backups/manual/game-1.json', 'data/backups/manual/game-1.json', copies['data/backups/manual/game-2.json']),
  audit('2026-11-21T10:00:00.000Z', 'data/backups/manual/game-2.json', 'data/backups/manual/game-2.json', json(games('Ще новіша', 'available'))),
  JSON.stringify({ action: 'game_updated', gameId: 'g', editedAt: '2026-11-22T10:00:00.000Z', changedFields: ['title'], backup: 'data/backups/manual/game-3.json' }),
  'not json',
];
const entry = (appliedAt, id, fields = ['title', 'localization']) => ({ id, proposalId: null, subject: { kind: 'game', id: 'g' }, appliedAt,
  origin: 'editor', action: 'updated', fieldsOnly: true, changes: fields.map(field => ({ field })) });

test('давні правки: значення «було» з копії перед правкою, «стало» — з наступної копії, лише коли сходяться контрольні суми', async () => {
  const history = [entry('2026-11-20T10:00:00.000Z', 'first'), entry('2026-11-21T10:00:00.000Z', 'second', ['title']),
    { ...entry('2026-11-23T10:00:00.000Z', 'lost') }, { id: 'new', subject: { kind: 'game', id: 'g' }, appliedAt: '2026-12-10T00:00:00.000Z', changes: [{ field: 'title', after: 'X' }] }];
  const audits = { game: auditTrail(lines, 'game'), developer: [] };
  assert.equal(audits.game.length, 3, 'зіпсований рядок журналу пропущено');
  const { history: restored, report } = await restoreValues({ history, audits, readCopy });
  assert.deepEqual(restored[0], { id: 'first', proposalId: null, subject: { kind: 'game', id: 'g' }, appliedAt: '2026-11-20T10:00:00.000Z', origin: 'editor',
    action: 'updated', changes: [{ field: 'title', before: 'Стара', after: 'Нова' },
      { field: 'localization', before: { uk: 'not_collected', ru: 'unavailable' }, after: { uk: 'available', ru: 'unavailable' } }] });
  // The second edit's «after» copy has a sync's write too: not exact, left as it was.
  assert.equal(restored[1].fieldsOnly, true);
  assert.equal(restored[2].fieldsOnly, true, 'без запису в журналі');
  assert.deepEqual(restored[3], history[3], 'правки зі значеннями не чіпає');
  assert.deepEqual([report.exact, report.approximate], [1, 0]);
  assert.deepEqual(report.skipped.map(item => item.reason), ['немає точного файлу після правки (див. --approximate)', 'немає запису в журналі']);

  // --approximate takes the next copy all the same: the second edit's «after» is the title there.
  const loose = await restoreValues({ history, audits, readCopy, approximate: true });
  assert.equal(loose.report.approximate, 1);
  assert.deepEqual(loose.history[1].changes[0], { field: 'title', before: 'Нова', after: 'Ще новіша' });
  // An approximate «after» is marked: the page of the edit says so; an exact one is not.
  assert.equal(loose.history[1].valuesApproximate, true);
  assert.equal(loose.history[0].valuesApproximate, undefined);
  assert.match(file('src/pages/edits/[id].astro'), /\{entry\?\.valuesApproximate && \(/);
  assert.match(file('scripts/validate-data.mjs'), /valuesApproximate: z\.literal\(true\)\.optional\(\),/);
  // A copy that is not on this computer: left as it was, and which copy is told.
  const missing = await restoreValues({ history, audits, readCopy: async () => null });
  assert.equal(missing.report.exact, 0);
  assert.deepEqual([missing.report.skipped[0].reason, missing.report.skipped[0].detail],
    ["немає файлу до правки (копії немає на цьому комп'ютері)", 'data/backups/manual/game-1.json']);
  // The file as git first knew it, of the «after» checksum: the second edit is exact too.
  const withGit = await restoreValues({ history, audits, readCopy, known: [json(games('Ще новіша', 'available'))] });
  assert.equal(withGit.report.exact, 2);
  assert.deepEqual(withGit.history[1].changes, [{ field: 'title', before: 'Нова', after: 'Ще новіша' }]);
});

test('старі цілісні поля читаються: обидві локалізації, усі дати', () => {
  const context = { developers: new Map(), links: [] };
  assert.equal(formatHistoryValue('localization', { uk: 'available', ru: 'unavailable' }, context), 'Українська: Є\nРосійська: Немає');
  assert.match(formatHistoryValue('dates', { firstKnown: { date: '2025-03', kind: 'announcement' } }, context), /^Перші відомості: /);
});

test('поля відновлених правок мають людські назви й значення: ідентифікатор, адреса, дати, тип розробника', async () => {
  const { fieldLabel } = await import('../src/lib/edit-history.ts');
  assert.deepEqual(['id', 'slug', 'dates', 'type'].map(fieldLabel), ['Ідентифікатор', 'Адреса сторінки', 'Дати', 'Тип']);
  const context = { developers: new Map(), links: [] };
  assert.equal(formatHistoryValue('type', 'person', context), 'Окремий розробник');
  // Every field of the restored history has a name of its own.
  const history = JSON.parse(file('src/data/edit-history.json'));
  const unnamed = [...new Set(history.flatMap(entry => entry.changes.map(change => change.field)))].filter(field => fieldLabel(field) === field);
  assert.deepEqual(unnamed, []);
});

test('розробник, якого вже немає в каталозі, в історії названий так', () => {
  const context = { developers: new Map([['a', 'Студія А']]), links: [] };
  assert.equal(formatHistoryValue('developerIds', ['a', 'studio-002'], context), 'Студія А, studio-002 (вилучено з каталогу)');
  // The test studio of the first weeks is gone from the catalog.
  assert.ok(!JSON.parse(file('src/data/developers.json')).some(developer => developer.id === 'studio-002'));
});
