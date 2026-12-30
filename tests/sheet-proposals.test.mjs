import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { kyivTime, laterThanAddition, parseCsv, proposalsFromSheet } from '../scripts/import-sheet-proposals.mjs';
import { addedRow, historyRows, proposalRow, statusLabels } from '../src/lib/edit-history.ts';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('таблиця «Ігри від українців»: CSV, київський час, зіставлення з іграми за SteamID чи назвою', () => {
  assert.deepEqual(parseCsv('"a","b ""c""",d\n"x\ny",,z\n'), [['a', 'b "c"', 'd'], ['x\ny', '', 'z']]);
  assert.equal(kyivTime('15.11.2026 13:34:53'), '2026-11-15T11:34:53.000Z', 'узимку Київ — UTC+2');
  assert.equal(kyivTime('15.07.2026 13:34:53'), '2026-07-15T10:34:53.000Z', 'улітку — UTC+3');
  assert.equal(kyivTime('щось інше'), null);
  const games = [
    { id: 'a', originalTitle: 'Be The Girl', steam: { appId: 100 } },
    { id: 'b', originalTitle: 'Raid', title: 'Рейд' },
    { id: 'c', originalTitle: 'Other' },
  ];
  const rows = [
    ['Позначка часу', 'Оригінальна назва', 'Назва', 'SteamID'],
    ['15.11.2026 13:34:53', 'Be the girl!', '', '100'],
    ['16.11.2026 10:00:00', '', 'Рейд', ''],
    ['14.11.2026 10:00:00', 'RAID', '', ''],
    ['17.11.2026 10:00:00', 'Невідома', '', ''],
    ['', '', '', ''],
  ];
  const { proposals, unmatched } = proposalsFromSheet(rows, games);
  assert.deepEqual(proposals, { a: '2026-11-15T11:34:53.000Z', b: '2026-11-14T08:00:00.000Z' }, 'двічі названа гра — найраніший час');
  assert.deepEqual(unmatched, ['Невідома']);
});

test('час пропозиції — у даних гри й першою подією її історії, без власного статусу', () => {
  const games = JSON.parse(file('src/data/games.json'));
  const proposed = games.filter(game => game.proposal);
  // 50 games in the table; 22 of them came there while the catalog was being made (after their pages): those keep only
  // their adding.
  assert.equal(proposed.length, 28);
  const history = JSON.parse(file('src/data/edit-history.json'));
  const addedAt = new Map(history.filter(entry => entry.action === 'created').map(entry => [entry.subject.id, entry.appliedAt]));
  assert.ok(proposed.every(game => !laterThanAddition(game.proposal.at, game, addedAt.get(game.id))), 'жодна пропозиція не пізніша за додавання');
  assert.ok(proposed.every(game => game.proposal.source === 'sheet' && /^2026-1[12]-\d\dT\d\d:\d\d:\d\d\.000Z$/.test(game.proposal.at)));
  const row = proposalRow({ at: '2026-11-15T11:34:53.000Z', source: 'sheet' });
  assert.deepEqual([row.title, row.origin, row.kind, row.status, row.href], ['Запропоновано до каталогу', 'Таблиця «Ігри від українців»', 'proposed', 'event', '']);
  assert.equal(statusLabels.event, '', 'без бейджа статусу');
  const game = proposed[0];
  const rows = historyRows('game', game.id, [], { proposal: game.proposal, createdAt: game.createdAt });
  assert.equal(rows.filter(item => item.kind === 'proposed').length, 1);
  // Proposed first, added after: the oldest row is the proposal.
  if (game.createdAt) assert.deepEqual(rows.slice(-2).map(item => item.title), ['Додано до каталогу', 'Запропоновано до каталогу']);
  assert.match(file('src/components/EditHistory.astro'), /\{statusLabels\[row\.status\] && <span class="status">/);
  assert.match(file('scripts/validate-data.mjs'), /proposal: z\.strictObject\(\{\s*at: z\.iso\.datetime\(\),\s*source: z\.enum\(\["sheet"\]\),/);
});

test('технічний рядок: «Редагувати · Історія змін · ↻ дата», іконка лише біля дати', () => {
  const toolbar = file('src/components/PageToolbar.astro');
  const order = ['>Редагувати</button>', 'data-history-to="list"', '<CatalogUpdated'].map(marker => toolbar.indexOf(marker));
  assert.ok(order.every(index => index > 0) && order[0] < order[1] && order[1] < order[2]);
  assert.equal((toolbar.match(/<span class="sep" aria-hidden="true">·<\/span>/g) ?? []).length, 2);
  assert.doesNotMatch(toolbar, /<Icon /, 'кнопки — без іконок');
  const updated = file('src/components/CatalogUpdated.astro');
  assert.match(updated, /<Icon name="refresh" size=\{13\} \/>/);
  assert.doesNotMatch(updated, /'plus'/);
  // «Історія змін» opens the panel at its list.
  assert.match(file('src/components/EditHistory.astro'), /if \(button\.dataset\.historyTo === 'list'\) dialog\.querySelector\('\[data-history-list\]'\)\?\.scrollIntoView/);
});

test('пропозиція пізніша за додавання — не пропозиція; додавання до каталогу видно в історії й без запису про нього', () => {
  const game = { createdAt: '2026-11-21' };
  assert.equal(laterThanAddition('2026-11-21T20:00:00.000Z', game), false, 'той самий день за Києвом');
  assert.equal(laterThanAddition('2026-11-21T22:30:00.000Z', game), true, 'уже 22.11 за Києвом');
  assert.equal(laterThanAddition('2026-11-15T11:34:53.000Z', game), false);
  assert.equal(laterThanAddition('2026-11-20T10:00:00.000Z', {}, '2026-11-20T09:00:00.000Z'), true, 'пізніше за запис про додавання');
  const row = addedRow('2026-11-21');
  assert.deepEqual([row.title, row.kind, row.status, row.dateOnly, row.origin], ['Додано до каталогу', 'added', 'event', true, '']);
  assert.match(file('src/components/EditHistory.astro'), /row\.dateOnly \? formatHistoryDate\(row\.at\) : formatHistoryTime\(row\.at\)/);
  // A record whose adding the history has: no second row.
  const history = JSON.parse(file('src/data/edit-history.json'));
  const created = history.find(entry => entry.action === 'created' && entry.subject.kind === 'game');
  const rows = historyRows('game', created.subject.id, [], { createdAt: '2026-11-21' });
  assert.equal(rows.filter(item => item.title === 'Додано до каталогу' && item.status === 'event').length, 0);
});
