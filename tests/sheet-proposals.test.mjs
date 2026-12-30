import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { kyivTime, parseCsv, proposalsFromSheet } from '../scripts/import-sheet-proposals.mjs';
import { historyRows, proposalRow, statusLabels } from '../src/lib/edit-history.ts';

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
  assert.equal(proposed.length, 50, 'усі ігри таблиці');
  assert.ok(proposed.every(game => game.proposal.source === 'sheet' && /^2026-1[12]-\d\dT\d\d:\d\d:\d\d\.000Z$/.test(game.proposal.at)));
  const row = proposalRow({ at: '2026-11-15T11:34:53.000Z', source: 'sheet' });
  assert.deepEqual([row.title, row.origin, row.kind, row.status, row.href], ['Запропоновано до каталогу', 'Таблиця «Ігри від українців»', 'proposed', 'event', '']);
  assert.equal(statusLabels.event, '', 'без бейджа статусу');
  const game = proposed[0];
  const rows = historyRows('game', game.id, [], { proposal: game.proposal });
  assert.equal(rows.filter(item => item.kind === 'proposed').length, 1);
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
