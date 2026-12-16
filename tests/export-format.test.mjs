import test from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, exportValue, filterRows, profileFields, toCsv, toJson } from '../src/lib/export-format.ts';

const fields = [
  { id: 'page', label: 'Сторінка в каталозі', section: 'Основне', origin: 'catalog', url: true },
  { id: 'title', label: 'Назва', section: 'Основне', origin: 'raw', core: true },
  { id: 'steamUrl', label: 'Steam', section: 'Посилання', origin: 'raw', minimal: true },
  { id: 'status', label: 'Статус', section: 'Основне', origin: 'raw', steam: true },
  { id: 'ratings', label: 'Оцінки', section: 'Оцінки', origin: 'raw' },
  { id: 'tags', label: 'Теги', section: 'Основне', origin: 'catalog' },
];
const row = (values, extra = {}) => ({ values, facets: {}, changed: '2026-12-01', hasSteam: true, ...extra });

test('профілі: мінімальний, сирі дані, каталог, усе — назва в кожному', () => {
  assert.deepEqual(profileFields('minimal', fields), ['title', 'steamUrl']);
  assert.deepEqual(profileFields('raw', fields), ['title', 'steamUrl', 'status', 'ratings']);
  assert.deepEqual(profileFields('catalog', fields), ['page', 'title', 'tags']);
  assert.deepEqual(profileFields('all', fields), fields.map(field => field.id));
});

test('«Не повторювати Steam»: порожні поля й пункти, які дає сторінка Steam, лише для ігор у Steam', () => {
  const ratings = [{ text: 'Steam: 91%', steam: true }, { text: 'itch.io: 80%' }];
  const inSteam = row({ status: 'Вийшла', ratings });
  assert.equal(exportValue(inSteam, fields[3], true), null);
  assert.deepEqual(exportValue(inSteam, fields[4], true), [{ text: 'itch.io: 80%' }]);
  assert.deepEqual(exportValue(row({ ratings: [ratings[0]] }), fields[4], true), null);
  assert.equal(exportValue(inSteam, fields[3], false), 'Вийшла');
  assert.equal(exportValue(row({ status: 'Вийшла' }, { hasSteam: false }), fields[3], true), 'Вийшла');
});

test('фільтри: будь-яке з обраного в групі, усі групи разом, дата зміни', () => {
  const rows = [
    row({ title: 'A' }, { facets: { status: ['released'], uk: ['available'] }, changed: '2026-12-10T10:00:00Z' }),
    row({ title: 'B' }, { facets: { status: ['announced'], uk: ['available'] }, changed: '2026-11-01' }),
    row({ title: 'C' }, { facets: { status: ['released'], uk: ['unavailable'] }, changed: '2026-12-12' }),
  ];
  const titles = filter => filterRows(rows, filter).map(item => item.values.title);
  assert.deepEqual(titles({ groups: {} }), ['A', 'B', 'C']);
  assert.deepEqual(titles({ groups: { status: ['released', 'announced'], uk: ['available'] } }), ['A', 'B']);
  assert.deepEqual(titles({ groups: { status: [] , uk: ['unavailable'] } }), ['C']);
  assert.deepEqual(titles({ groups: {}, changedSince: '2026-12-10' }), ['A', 'C']);
});

test('CSV: лапки, списки, формули, BOM і адреси сайту', () => {
  assert.equal(csvCell('Звичайна назва'), 'Звичайна назва');
  assert.equal(csvCell('Назва, з комою'), '"Назва, з комою"');
  assert.equal(csvCell('Він сказав "так"'), '"Він сказав ""так"""');
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell(-3), '-3');
  assert.equal(csvCell(['A', 'B']), '"A; B"');
  assert.equal(csvCell(true), 'так');
  assert.equal(csvCell(null), '');

  const csv = toCsv([row({ page: '/games/a/', title: 'A', ratings: [{ text: 'Steam', url: 'https://store.steampowered.com/app/1/' }] })],
    { fields: [fields[0], fields[1], fields[4]], skipSteam: false, origin: 'https://site.example' });
  assert.equal(csv, '﻿Сторінка в каталозі,Назва,Оцінки\r\nhttps://site.example/games/a/,A,Steam: https://store.steampowered.com/app/1/\r\n');
  assert.match(toCsv([], { fields: [fields[1]], skipSteam: false, origin: '' }, 'keys'), /^﻿title\r\n$/);
});

test('JSON: ключі полів, посилання об\'єктами, примітка про Steam', () => {
  const json = JSON.parse(toJson(
    [row({ page: '/games/a/', title: 'A', status: 'Вийшла', ratings: [{ text: 'Steam: 91%', url: '/x', steam: true }, { text: 'itch.io' }] })],
    { fields: [fields[0], fields[1], fields[3], fields[4]], skipSteam: true, origin: 'https://site.example' },
    { source: 'Каталог', entity: 'games', exportedAt: '2026-12-14T10:00:00Z' },
  ));
  assert.equal(json.count, 1);
  assert.equal(json.url, 'https://site.example/export/');
  assert.ok(json.note);
  assert.deepEqual(json.items[0], { page: 'https://site.example/games/a/', title: 'A', status: null, ratings: [{ text: 'itch.io' }] });
  assert.deepEqual(json.fields[1], { id: 'title', label: 'Назва' });
});

test('фільтри експорту: ✕ — без записів із цим значенням', async () => {
  const { filterRows } = await import('../src/lib/export-format.ts');
  const rows = [
    { values: { title: 'A' }, facets: { tag: ['horror', 'vn'], trash: ['no'] }, changed: '', hasSteam: false },
    { values: { title: 'B' }, facets: { tag: ['vn'], trash: ['yes'] }, changed: '', hasSteam: false },
    { values: { title: 'C' }, facets: { tag: ['rpg'], trash: ['no'] }, changed: '', hasSteam: false },
  ];
  const titles = filter => filterRows(rows, filter).map(row => row.values.title);
  assert.deepEqual(titles({ groups: {}, exclude: { tag: ['horror'] } }), ['B', 'C']);
  assert.deepEqual(titles({ groups: { tag: ['vn'] }, exclude: { tag: ['horror'] } }), ['B']);
  assert.deepEqual(titles({ groups: { trash: ['no'] }, exclude: { tag: ['rpg'] } }), ['A']);
});
