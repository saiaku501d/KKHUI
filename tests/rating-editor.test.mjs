import test from 'node:test';
import assert from 'node:assert/strict';
import { ratingsSectionHtml, readRatingRows, scaleKeyOf } from '../scripts/rating-editor.mjs';
import { formatHistoryValue } from '../src/lib/edit-history.ts';

const form = entries => {
  const data = new URLSearchParams();
  for (const [key, value] of entries) data.append(key, value);
  return data;
};

test('редактор оцінок: рядок кожної шкали читається з форми й отримує ID', () => {
  const ratings = readRatingRows(form([
    ['ratings[0].id', ''], ['ratings[0].platform', 'f95zone'], ['ratings[0].label', ''], ['ratings[0].scale', 'stars5'],
    ['ratings[0].observedOn', '2026-12-10'], ['ratings[0].value', '4,5'], ['ratings[0].count', '30'], ['ratings[0].url', ''],
    ['ratings[0].positive', ''], ['ratings[0].negative', ''],
    ['ratings[3].id', ''], ['ratings[3].platform', ''], ['ratings[3].label', 'Голосування'], ['ratings[3].scale', 'votes'],
    ['ratings[3].observedOn', '2026-12-10'], ['ratings[3].value', ''], ['ratings[3].count', ''], ['ratings[3].url', 'https://shop.example/g'],
    ['ratings[3].positive', '12'], ['ratings[3].negative', '3'],
  ]));
  assert.equal(ratings.length, 2);
  assert.match(ratings[0].id, /^rating-[0-9a-f-]{36}$/);
  assert.deepEqual({ ...ratings[0], id: 'x' }, { id: 'x', label: 'F95Zone', platform: 'f95zone', observedOn: '2026-12-10', scale: 'range', value: 4.5, min: 1, max: 5, count: 30 });
  assert.deepEqual({ ...ratings[1], id: 'x' }, { id: 'x', label: 'Голосування', url: 'https://shop.example/g', observedOn: '2026-12-10', scale: 'votes', positive: 12, negative: 3 });
  assert.deepEqual(readRatingRows(form([])), []);
});

test('редактор оцінок: зрозумілі помилки замість запису', () => {
  const row = (extra) => form(Object.entries({ 'ratings[0].id': '', 'ratings[0].platform': '', 'ratings[0].label': 'Магазин', 'ratings[0].scale': 'points10',
    'ratings[0].observedOn': '2026-12-10', 'ratings[0].value': '7', 'ratings[0].count': '5', 'ratings[0].url': '', ...extra }));
  assert.throws(() => readRatingRows(row({ 'ratings[0].value': '11' })), /поза шкалою/);
  assert.throws(() => readRatingRows(row({ 'ratings[0].count': '' })), /кількість оцінок/);
  assert.throws(() => readRatingRows(row({ 'ratings[0].url': 'https://f95zone.to/threads/a.1/' })), /F95zone/);
  assert.throws(() => readRatingRows(row({ 'ratings[0].scale': 'votes', 'ratings[0].positive': '', 'ratings[0].negative': '1' })), /голосів/);
});

test('редактор оцінок: збережена шкала поза пресетами лишається доступною; історія правок читається', () => {
  const rating = { id: 'rating-00000001-0000-4000-8000-000000000000', label: 'Сайт', observedOn: '2026-12-10', scale: 'range', value: 70, min: 0, max: 100, count: 9 };
  assert.equal(scaleKeyOf(rating), 'range:0-100');
  assert.match(ratingsSectionHtml([rating]), /<option value="range:0-100" selected>Шкала 0–100<\/option>/);
  assert.equal(formatHistoryValue('ratings', [rating]), 'Сайт: 70 з 100 · 9 · 2026-12-10');
});

test('редактор гри показує розділ «Оцінки з інших джерел» із шаблоном рядка', async () => {
  const { renderGameEditor } = await import('../scripts/game-editor.mjs');
  const { readFileSync } = await import('node:fs');
  const [game] = JSON.parse(readFileSync(new URL('../src/data/games.json', import.meta.url), 'utf8'));
  const html = await renderGameEditor(game.id, 'token');
  assert.match(html, /<h3>Оцінки з інших джерел<\/h3>/);
  assert.match(html, /id="rating-template"/);
  assert.match(html, /id="add-rating"/);
});
