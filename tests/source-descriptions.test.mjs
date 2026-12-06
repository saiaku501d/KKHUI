import test from 'node:test';
import assert from 'node:assert/strict';
import {detectLanguage} from '../scripts/language-detect.js';
import {publicSourceDescriptions, readSourceDescriptions, sourceDescriptionIssues} from '../scripts/source-descriptions.mjs';

const form = fields => new URLSearchParams(fields);
const link = (id, platform, url, isPublic = true) => ({id, platform, label: platform, url, roles: [], public: isPublic});
const game = {
  steam: {appId: '123'},
  links: [
    link('steam', 'steam', 'https://store.steampowered.com/app/123/'),
    link('patreon', 'patreon', 'https://www.patreon.com/creator'),
    link('itch', 'itch', 'https://creator.itch.io/game'),
    link('hidden', 'website', 'https://example.org', false),
  ],
};

test('мова визначається за літерами, а сумнівний текст лишається на вибір редактора', () => {
  assert.equal(detectLanguage('Привіт, це наша студія і ми робимо ігри'), 'uk');
  assert.equal(detectLanguage('Мы делаем игры для взрослых'), 'ru');
  assert.equal(detectLanguage('We make games about dragons'), 'en');
  assert.equal(detectLanguage('私たちはゲームを作ります'), 'other');
  assert.equal(detectLanguage('Дракон'), '');
  assert.equal(detectLanguage('ok'), '');
});

test('описи читаються з форми, впорядковуються за посиланнями й отримують мову', () => {
  const entries = readSourceDescriptions(form({
    'sourceDescriptions[0].linkId': 'itch', 'sourceDescriptions[0].language': '',
    'sourceDescriptions[0].text': 'We make games', 'sourceDescriptions[0].observedOn': '2026-12-06',
    'sourceDescriptions[1].linkId': 'patreon', 'sourceDescriptions[1].language': 'ru',
    'sourceDescriptions[1].text': 'Текст', 'sourceDescriptions[1].observedOn': '2026-12-06',
  }), game, 'game');
  assert.deepEqual(entries.map(({linkId, language}) => [linkId, language]), [['itch', 'en'], ['patreon', 'ru']]);
  const row = (linkId, text = 'Some text') => form({'sourceDescriptions[0].linkId': linkId, 'sourceDescriptions[0].language': '',
    'sourceDescriptions[0].text': text, 'sourceDescriptions[0].observedOn': '2026-12-06'});
  assert.throws(() => readSourceDescriptions(row('steam'), game, 'game'), /синхронізація/);
  assert.throws(() => readSourceDescriptions(row('missing'), game, 'game'), /відсутнє посилання/);
  assert.throws(() => readSourceDescriptions(row('itch', 'Дракон'), game, 'game'), /Обери мову/);
  // A developer's Steam page has no synced description, so it can be a source.
  assert.equal(readSourceDescriptions(row('steam'), {links: game.links}, 'developer').length, 1);
});

test('на сайт потрапляють лише описи з публічних посилань і не російською', () => {
  const record = {...game, sourceDescriptions: [
    {linkId: 'patreon', language: 'ru', text: 'Текст', observedOn: '2026-12-06'},
    {linkId: 'hidden', language: 'en', text: 'Hidden', observedOn: '2026-12-06'},
    {linkId: 'itch', language: 'en', text: 'Shown', observedOn: '2026-12-06'},
  ]};
  assert.deepEqual(publicSourceDescriptions(record, 'game').map(item => [item.id, item.text]), [['itch', 'Shown']]);
  assert.deepEqual(sourceDescriptionIssues({...record, sourceDescriptions: [
    ...record.sourceDescriptions, {linkId: 'itch', language: 'uk', text: 'Повтор', observedOn: '2026-12-06'},
  ]}, 'game'), ['для посилання «itch» вже є опис']);
});

test('опис гри може посилатися на посилання її розробника, наприклад Patreon', () => {
  const developer = {id: 'dev', name: 'Студія', links: [link('dev-patreon', 'patreon', 'https://www.patreon.com/studio'),
    link('dev-hidden', 'website', 'https://studio.example', false)]};
  const other = {id: 'other', name: 'Інша', links: [link('other-patreon', 'patreon', 'https://www.patreon.com/other')]};
  const record = {...game, developerIds: ['dev']};
  const row = linkId => form({'sourceDescriptions[0].linkId': linkId, 'sourceDescriptions[0].language': '',
    'sourceDescriptions[0].text': 'About our game', 'sourceDescriptions[0].observedOn': '2026-12-07'});
  assert.deepEqual(readSourceDescriptions(row('dev-patreon'), record, 'game', [developer, other]),
    [{linkId: 'dev-patreon', language: 'en', text: 'About our game', observedOn: '2026-12-07'}]);
  // Only the game's own developers count, and only for games.
  assert.throws(() => readSourceDescriptions(row('other-patreon'), record, 'game', [developer, other]), /ні в грі, ні в її розробників/);
  assert.throws(() => readSourceDescriptions(row('dev-patreon'), {links: []}, 'developer', [developer]), /відсутнє посилання/);
  const stored = {...record, sourceDescriptions: [
    {linkId: 'dev-patreon', language: 'en', text: 'From Patreon', observedOn: '2026-12-07'},
    {linkId: 'dev-hidden', language: 'en', text: 'Hidden', observedOn: '2026-12-07'},
  ]};
  assert.deepEqual(publicSourceDescriptions(stored, 'game', [developer]).map(item => [item.label, item.owner, item.url]),
    [['patreon', 'Студія', 'https://www.patreon.com/studio']]);
  assert.deepEqual(sourceDescriptionIssues({...stored, developerIds: []}, 'game', [developer]).length, 2);
});
