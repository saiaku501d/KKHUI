import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchPrystanokGames, kuliDisagreements, kuliEntryOf, kuliSnapshot, kuliSummary, prystanokGamesUrl, shownKuliEntry,
} from '../scripts/kuli-core.mjs';

const answer = (Localization, overrides = {}) => ({
  SteamAppId: 1, KuliGame: {Name: 'Гра', Url: 'https://kuli.com.ua/hra', Descriptor: 'AdultOnly', Origin: 'Ukrainian', Localization, ...overrides},
});

test('відповідь «Ігрового пристанку» → запис КУЛІ', () => {
  assert.deepEqual(kuliEntryOf(answer('Official, Text, Audio, NoAi'), 123), {
    appId: '123', url: 'https://kuli.com.ua/hra', name: 'Гра', kind: 'official', parts: ['text', 'audio'],
    translation: 'human', adultOnly: true, origin: 'ukrainian',
  });
  const machine = kuliEntryOf(answer('SemiOfficial, Text, AiUnedited', {Descriptor: 'None', Origin: 'Unknown'}), 5);
  assert.equal(machine.kind, 'semi_official');
  assert.equal(machine.translation, 'machine');
  assert.equal(machine.adultOnly, false);
  assert.equal(machine.origin, 'unknown');
  assert.equal(kuliEntryOf({SteamAppId: 1, KuliGame: null}, 1), null);
  assert.equal(kuliEntryOf(undefined, 1), null);
});

test('сторінка КУЛІ — лише адреса гри на kuli.com.ua', () => {
  for (const Url of ['https://example.org/hra', 'https://kuli.com.ua/hra?download=1', 'https://kuli.com.ua/a/b', 'javascript:alert(1)']) {
    assert.throws(() => kuliEntryOf(answer('Official, Text', {Url}), 1), undefined, Url);
  }
  assert.equal(kuliEntryOf(answer('Official, Text', {Url: 'http://kuli.com.ua/hra'}), 1).url, 'https://kuli.com.ua/hra');
});

test('сайт показує лише офіційну чи напівофіційну локалізацію з перекладеним вмістом', () => {
  assert.equal(shownKuliEntry(kuliEntryOf(answer('Official, Text, NoAi'), 1)), true);
  assert.equal(shownKuliEntry(kuliEntryOf(answer('SemiOfficial, Audio'), 1)), true);
  assert.equal(shownKuliEntry(kuliEntryOf(answer('Unofficial, Text, NoAi'), 1)), false);
  assert.equal(shownKuliEntry(kuliEntryOf(answer('Official'), 1)), false);
  assert.equal(shownKuliEntry(null), false);
});

test('підсумок локалізації', () => {
  assert.equal(kuliSummary(kuliEntryOf(answer('Official, Text, Audio, NoAi'), 1)), 'Офіційна · текст, озвучення · переклад людьми');
  assert.equal(kuliSummary(kuliEntryOf(answer('Official, Text, AiHumanEdited'), 1)), 'Офіційна · текст · машинний переклад із редагуванням');
  assert.equal(kuliSummary(kuliEntryOf(answer('Text'), 1)), 'Локалізація · текст');
});

test('знімок за AppId гри та розбіжності з каталогом', () => {
  const games = [
    {id: 'a', title: 'А', steam: {appId: 1}, localization: {uk: 'available'}},
    {id: 'b', title: 'Б', steam: {appId: 2}, localization: {uk: 'not_collected'}},
    {id: 'c', title: 'В', steam: {appId: 3}, localization: {uk: 'available'}},
    {id: 'd', title: 'Г', steam: null, localization: {uk: 'available'}},
  ];
  const answers = new Map([
    ['1', answer('Official, Text, NoAi')], ['2', answer('Unofficial, Text', {Url: 'https://kuli.com.ua/b'})], ['3', {KuliGame: null}],
  ]);
  const snapshot = kuliSnapshot(games, answers, '2026-12-14T10:00:00.000Z');
  assert.deepEqual(Object.keys(snapshot.entries), ['a', 'b']);
  assert.equal(snapshot.checkedAt, '2026-12-14T10:00:00.000Z');
  assert.deepEqual(kuliDisagreements(games, snapshot), [
    'Б: у КУЛІ є локалізація (Неофіційна · текст), у каталозі — «not_collected».',
    'Б: у КУЛІ локалізація неофіційна, тож на сайті сторінку КУЛІ не показано.',
  ]);
});

test('запити до «Ігрового пристанку» — по 100 AppId', async () => {
  const appIds = Array.from({length: 150}, (_, index) => String(index + 1));
  const urls = [];
  const fetcher = async url => {
    urls.push(url);
    const ids = new URL(url).searchParams.get('appids').split(',');
    return {ok: true, status: 200, json: async () => Object.fromEntries(ids.slice(0, 2).map(id => [id, {KuliGame: null}]))};
  };
  const answers = await fetchPrystanokGames(appIds, {fetcher});
  assert.deepEqual(urls, [prystanokGamesUrl(appIds.slice(0, 100)), prystanokGamesUrl(appIds.slice(100))]);
  assert.deepEqual([...answers.keys()], ['1', '2', '101', '102']);
  await assert.rejects(fetchPrystanokGames(['1'], {fetcher: async () => ({ok: false, status: 429})}), /HTTP 429/);
});
