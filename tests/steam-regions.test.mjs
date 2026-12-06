import test from 'node:test';
import assert from 'node:assert/strict';
import {russianRegionObservation} from '../scripts/steam-regions-core.mjs';
import {steamRegionEdit} from '../scripts/catalog-import-edits.mjs';
import {scoreWarnings} from '../src/lib/warning-scores.ts';

const sold = (appid, price) => ({appid, success: 1, visible: true, best_purchase_option: {formatted_final_price: price}});

test('відповідь Steam для Росії: закрито, продається, безкоштовно, не продається ніде або лише в Росії', () => {
  assert.deepEqual(russianRegionObservation({appid: 1, success: 15, visible: false, unvailable_for_country_restriction: true}, sold(1, '$5'), 1),
    {access: 'unavailable', purchase: 'unavailable', price: null});
  assert.deepEqual(russianRegionObservation(sold(2, '82 руб'), sold(2, '$1.99'), 2), {access: 'available', purchase: 'available', price: '82 руб'});
  assert.equal(russianRegionObservation({appid: 3, success: 1, visible: true, is_free: true}, undefined, 3).purchase, 'not_applicable');
  assert.equal(russianRegionObservation({appid: 4, success: 1, visible: true}, {appid: 4, success: 1}, 4).purchase, 'unknown');
  assert.equal(russianRegionObservation({appid: 5, success: 1, visible: true}, sold(5, '$3'), 5).purchase, 'unavailable');
  assert.equal(russianRegionObservation(undefined, sold(6, '$1'), 6), null);
  assert.equal(russianRegionObservation({appid: 7, success: 2}, undefined, 7), null);
});

const steamLink = {id: 'steam', platform: 'steam', label: 'Steam', url: 'https://store.steampowered.com/app/10/', roles: ['distribution'], public: true};
const game = (regionalAvailability = []) => ({id: 'g', title: 'Гра', steam: {appId: 10}, links: [steamLink], regionalAvailability});
const fact = (access, purchase) => ({appId: '10', sourceUrl: 'https://store.steampowered.com/app/10/', checkedAt: '2026-12-06T10:00:00Z',
  states: {uk: 'unknown', ru: 'unknown'}, regions: {ru: {access, purchase}, checkedAt: '2026-12-06T10:00:00Z'}});
const regionOf = edit => edit.changes.find(change => change.field === 'regionalAvailability').after;

test('черга пропонує регіональний запис для Steam-посилання гри', () => {
  assert.deepEqual(regionOf(steamRegionEdit(game(), fact('available', 'available'))),
    [{linkId: 'steam', accessModel: 'purchase', regions: {ru: {access: 'available', purchase: 'available'}}}]);
  // «Невідомо» зі Steam не затирає того, що редактор уже вніс.
  const known = game([{linkId: 'steam', accessModel: 'purchase', regions: {ru: {access: 'available', purchase: 'available'}}}]);
  assert.equal(steamRegionEdit(known, fact('available', 'unknown')), undefined);
  assert.deepEqual(regionOf(steamRegionEdit(known, fact('unavailable', 'unavailable')))[0].regions.ru, {access: 'unavailable', purchase: 'unavailable'});
  assert.equal(steamRegionEdit({...game(), links: []}, fact('available', 'available')), undefined);
  assert.equal(steamRegionEdit({...game(), steam: {appId: 11}}, fact('available', 'available')), undefined);
});

test('регіональне твердження підтверджується знімком Steam, а вирішене свідчення має перевагу', () => {
  const standards = ['ru_region_available', 'ru_region_unavailable', 'uk_localization', 'ru_localization'].map(id =>
    ({id, label: id, description: id, assessment: id === 'ru_region_unavailable' || id === 'uk_localization' ? 'positive' : 'warning', points: 1}));
  const stored = game([{linkId: 'steam', accessModel: 'purchase', regions: {ru: {access: 'available', purchase: 'available'}}}]);
  const run = (snapshot, evidence = []) => scoreWarnings([stored], [], [], standards, {g: snapshot}, evidence).byGame.get('g');
  const confirmed = run(fact('available', 'available'));
  assert.deepEqual(confirmed.rows.map(row => [row.reason, row.points]), [['ru_region_available', 1]]);
  assert.equal(confirmed.rows[0].sources[0].url, 'https://store.steampowered.com/app/10/');
  assert.equal(run(fact('unavailable', 'unavailable')).rows.length, 0);
  const decided = {gameId: 'g', field: 'regionalAvailability.ru.access', observedValue: 'unavailable', linkId: 'steam',
    source: {provider: 'editor', url: 'https://example.org', checkedAt: '2026-12-07T00:00:00Z'}, decisionAt: '2026-12-07T00:00:00Z', appliedAt: null};
  assert.deepEqual(run(fact('available', 'available'), [decided]).rows[0].sources[0].observations.map(item => item.summary), ['Придбання · Steam']);
});
