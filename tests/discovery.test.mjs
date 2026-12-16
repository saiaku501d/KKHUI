import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  bundleSeeds, catalogKeys, developerNames, developerSources, discoveryMessage, dueForCheck, gameKey, parseItchGame, parseItchProfile, parseSteamApp,
  parseSteamList, prystanokApp, relatedGame, seenEntry, steamListUrl, steamNameSources, titleStem, withDecisions,
} from '../scripts/discovery-core.mjs';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('ключі ігор: застосунок Steam і сторінка гри на itch.io; каталог — переглянутий', () => {
  assert.equal(gameKey('https://store.steampowered.com/app/123/Name/'), 'steam:123');
  assert.equal(gameKey('https://Dev.itch.io/Game-1/'), 'itch:dev.itch.io/game-1');
  assert.equal(gameKey('https://dev.itch.io/'), null);
  assert.equal(gameKey('https://store.steampowered.com/developer/x'), null);
  const keys = catalogKeys([{ steam: { appId: 5 }, links: [{ url: 'https://a.itch.io/b' }, { url: 'https://www.patreon.com/x' }] }]);
  assert.deepEqual([...keys], ['steam:5', 'itch:a.itch.io/b']);
});

test('сторінки розробників: профіль itch.io, сторінки Steam, пошук за назвою', () => {
  const developers = [
    { id: 'a', name: 'A', links: [
      { url: 'https://a.itch.io/', public: true }, { url: 'https://a.itch.io/game', public: true },
      { url: 'https://store.steampowered.com/developer/aaa', public: true },
      { url: 'https://store.steampowered.com/curator/123-A/', public: true },
      { url: 'https://hidden.itch.io/', public: false },
      { url: 'https://dead.itch.io/', public: true, inactive: { since: '2026' } },
    ] },
    { id: 'b', name: 'B Games', aliases: [], links: [{ url: 'https://store.steampowered.com/search/?developer=B%20Games', public: true }] },
    { id: 'c', name: 'Cee', aliases: [{ name: 'C Studio' }], links: [] },
  ];
  const sources = developerSources(developers);
  assert.deepEqual(sources.map(source => source.list), [
    'https://a.itch.io/', 'https://store.steampowered.com/developer/aaa/ajaxgetfilteredrecommendations/',
    'https://store.steampowered.com/curator/123/ajaxgetfilteredrecommendations/', 'https://store.steampowered.com/search/results/',
  ]);
  assert.deepEqual(sources[3].search, { developer: 'B Games' });
  const url = steamListUrl(sources[3], 50);
  assert.equal(url.searchParams.get('developer'), 'B Games');
  assert.equal(url.searchParams.get('start'), '50');
  // A developer without a Steam page: a search by the name Steam gives its game, when it is one of its names.
  const games = [{ id: 'g', developerIds: ['c'] }, { id: 'h', developerIds: ['a'] }];
  const steam = { entries: { g: { data: { developers: ['C Studio', 'Someone Else'] } }, h: { data: { developers: ['A'] } } } };
  assert.deepEqual(steamNameSources(developers, games, steam, sources).map(source => [source.developerId, source.search.developer]), [['c', 'C Studio']]);
});

test('розбір сторінок: профіль і гра itch.io, список і застосунок Steam', () => {
  const profile = `<div class="game_cell has_cover" data-game_id="1"><div class="game_title"><a class="title game_link" href="https://dev.itch.io/one">One</a></div></div>
    <div class="game_cell" data-game_id="2"><a class="thumb_link game_link" href="https://dev.itch.io/two"></a></div>`;
  assert.deepEqual(parseItchProfile(profile).map(game => [game.key, game.title]), [['itch:dev.itch.io/one', 'One'], ['itch:dev.itch.io/two', null]]);
  const page = `<h1 class="game_title">One</h1><div class="content_warning_widget base_widget"></div><table><tr><td>Tags</td><td><a>2D</a>, <a>Adult</a>, <a>Erotic</a></td></tr>
    <tr><td>Languages</td><td><a>English</a>, <a>Ukrainian</a></td></tr></table>`;
  assert.deepEqual(parseItchGame(page), { title: 'One', tags: ['2D', 'Adult', 'Erotic'], languages: ['English', 'Ukrainian'], signs: ['позначка 18+ на itch.io', 'теги: Adult, Erotic'] });
  assert.deepEqual(parseItchGame('<h1 class="game_title">Tool</h1>').signs, []);
  assert.deepEqual(parseSteamList('<a data-ds-appid="10"></a><a data-ds-appid="11,12"></a><a data-ds-appid="10"></a>'), ['10', '11', '12']);
  assert.deepEqual(parseSteamApp({ type: 'game', name: ' X ', developers: ['D'], supported_languages: 'English, Ukrainian', content_descriptors: { ids: [3, 5] } }),
    { type: 'game', title: 'X', developers: ['D'], ukrainian: true, signs: ['Steam: сексуальний вміст лише для дорослих'] });
  assert.deepEqual(parseSteamApp({ type: 'dlc', name: 'Y' }).signs, []);
});

test('реєстр: кандидат — для дорослих і з ознакою українськості; без ознак — повторна перевірка через 30 днів; відхилене не повертається', () => {
  const now = new Date('2026-12-15T10:00:00Z');
  const candidate = seenEntry(undefined, { url: 'u', title: 'T', developerId: 'd', signs: ['теги: Adult'], origin: ['розробник уже в каталозі'] }, now.toISOString());
  assert.equal(candidate.candidate, true);
  // For adults, but nothing says it is Ukrainian: not a candidate.
  assert.equal(seenEntry(undefined, { url: 'u', signs: ['Steam: лише для дорослих'], origin: [] }, now.toISOString()).candidate, undefined);
  assert.equal(candidate.foundAt, '2026-12-15');
  assert.equal(dueForCheck(candidate, now), false);
  const plain = seenEntry(undefined, { url: 'u', title: 'T', developerId: 'd', signs: [] }, '2026-11-01T00:00:00Z');
  assert.equal(plain.candidate, undefined);
  assert.equal(dueForCheck(plain, now), true);
  assert.equal(dueForCheck({ ...plain, checkedAt: '2026-12-01T00:00:00Z' }, now), false);
  assert.equal(dueForCheck(seenEntry(undefined, { url: 'u', signs: ['x'], skip: 'not_game:dlc' }, now.toISOString()), now), false);
  const decided = withDecisions({ 'steam:1': candidate, 'steam:2': candidate },
    { 'community:discovery:steam:1': { verdict: 'rejected' }, 'other': { verdict: 'accepted' } });
  assert.equal(decided['steam:1'].decision, 'rejected');
  assert.equal(decided['steam:2'].decision, undefined);
  assert.equal(dueForCheck(decided['steam:1'], now), false);
});

test('повідомлення в черзі: нова гра чи інша сторінка гри каталогу (версія)', () => {
  assert.equal(titleStem('Call Of Beyond 0.8'), titleStem('Call of Beyond v0.7 demo'));
  assert.notEqual(titleStem('Conflux: Prologue'), titleStem('Conflux'));
  const games = [{ id: 'g', title: '', originalTitle: 'Call of Beyond', developerIds: ['d'] }];
  assert.equal(relatedGame('Call Of Beyond 0.8', 'd', games).id, 'g');
  assert.equal(relatedGame('Call Of Beyond 0.8', 'other', games), null);
  const entry = { url: 'https://d.itch.io/cob-08', title: 'Call Of Beyond 0.8', developerId: 'd', signs: ['теги: Adult'], origin: ['розробник уже в каталозі (Dev)'],
    via: 'профіль itch.io https://d.itch.io/', foundAt: '2026-12-15', ukrainian: true };
  const fresh = discoveryMessage('itch:d.itch.io/cob-08', entry, { developerName: 'Dev' });
  assert.equal(fresh.id, 'discovery:itch:d.itch.io/cob-08');
  assert.equal(fresh.type, 'discovered_game');
  assert.equal(fresh.gameId, null);
  assert.match(fresh.title, /^Можлива нова гра \(itch\.io\): Call Of Beyond 0\.8$/);
  assert.match(fresh.message, /українська мова/);
  assert.match(fresh.message, /Ознаки українського походження: розробник уже в каталозі \(Dev\)/);
  assert.match(fresh.message, /Звідки: профіль itch\.io/);
  const stranger = discoveryMessage('steam:9', { ...entry, developerId: undefined, developers: ['New Studio'], origin: ['КУЛІ: українська гра'] });
  assert.match(stranger.message, /^Розробник: New Studio\./);
  assert.equal(stranger.developerId, null);
  const version = discoveryMessage('itch:d.itch.io/cob-08', entry, { developerName: 'Dev', related: games[0] });
  assert.equal(version.gameId, 'g');
  assert.match(version.title, /Інша сторінка гри «Call of Beyond»\?/);
});

test('черга й панель знають «Можливу нову гру»; крок у sync:local', () => {
  assert.match(file('scripts/review-queue.mjs'), /"new_developer", "discovered_game", "other"/);
  assert.match(file('scripts/editor-panel.mjs'), /d\.type === "new_game" \|\| d\.type === "discovered_game"/);
  assert.match(file('scripts/sync-auto-core.mjs'), /id: "discovery"[^\n]*where: \["local"\]/);
});

test('«Ігровий пристанок»: лише для дорослих, ознаки українськості, комплекти', () => {
  const names = developerNames([{ id: 'dl', name: 'DarkLight Studio', aliases: [{ name: 'Dark Light' }] }]);
  const answer = (extra = {}, steam = {}) => ({
    KuliGame: null, SteamCuratorReviews: [], SteamBloodyGame: null, ...extra,
    SteamGame: { Type: 'Game', Name: 'X', Descriptor: 'AgeGated, AdultOnly', Localization: 'Text', Metadata: { Developers: ['New Studio'] },
      Vendors: [{ Name: 'New Studio', UkrainianGamesDeveloped: 0, UkrainianGamesPublished: 0 }], Bundles: [], ...steam },
  });
  const plain = prystanokApp(answer(), names);
  assert.deepEqual([plain.type, plain.title, plain.signs, plain.origin, plain.ukrainian], ['Game', 'X', ['Steam: лише для дорослих'], [], true]);
  assert.deepEqual(prystanokApp(answer({}, { Descriptor: 'None' }), names).signs, []);
  const signs = prystanokApp(answer({ KuliGame: { Origin: 'Ukrainian' }, SteamCuratorReviews: [{ CuratorId: 43011665 }], SteamBloodyGame: { AppId: 1 } },
    { Vendors: [{ Name: 'New Studio', UkrainianGamesDeveloped: 2, UkrainianGamesPublished: 0 }] }), names).origin;
  assert.equal(signs.length, 4);
  const knownDev = prystanokApp(answer({}, { Metadata: { Developers: ['Dark Light'] } }), names);
  assert.equal(knownDev.developerId, 'dl');
  assert.match(knownDev.origin[0], /розробник уже в каталозі \(DarkLight Studio\)/);
  assert.equal(prystanokApp({ SteamGame: null }), null);
  assert.equal(prystanokApp(undefined), null);

  const games = [{ id: 'g', title: 'Гра', steam: { appId: 1 } }, { id: 'h', title: 'Друга', steam: { appId: 2 } }];
  const answers = new Map([
    ['1', answer({}, { Bundles: [{ Id: 7, Name: 'Комплект', IncludedAppIds: [1, 2, 3, 4] }] })],
    ['2', answer({}, { Bundles: [{ Id: 8, Name: 'Інший', IncludedAppIds: [4, 5] }] })],
  ]);
  const seeds = bundleSeeds(answers, games, catalogKeys(games));
  assert.deepEqual([...seeds.keys()], ['3', '4', '5']);
  assert.match(seeds.get('3'), /комплект Steam «Комплект» разом із «Гра» — https:\/\/store\.steampowered\.com\/bundle\/7\//);
});

test('реєстр із конфліктом злиття git: обидві версії об\'єднуються, рішення й кандидати важать більше', async () => {
  const { readRegister } = await import('../scripts/discovery-core.mjs');
  const clean = JSON.stringify({ schemaVersion: 1, entries: { a: { checkedAt: '2026-12-01' } } });
  assert.deepEqual(readRegister(clean), { register: JSON.parse(clean), merged: false });
  const conflicted = [
    '{', '  "schemaVersion": 1,', '  "entries": {',
    '<<<<<<< HEAD',
    '    "itch:a.itch.io/x": {"url": "x", "checkedAt": "2026-12-15T10:00:00Z"},',
    '    "steam:1": {"url": "1", "checkedAt": "2026-12-16T10:00:00Z"}',
    '=======',
    '    "steam:1": {"url": "1", "checkedAt": "2026-12-15T10:00:00Z", "candidate": true},',
    '    "steam:2": {"url": "2", "checkedAt": "2026-12-15T10:00:00Z", "decision": "rejected"}',
    '>>>>>>> aaedc89 (Пошук нових ігор)',
    '  }', '}',
  ].join('\r\n');
  const { register, merged } = readRegister(conflicted);
  assert.equal(merged, true);
  assert.deepEqual(Object.keys(register.entries).sort(), ['itch:a.itch.io/x', 'steam:1', 'steam:2']);
  assert.equal(register.entries['steam:1'].candidate, true);
  assert.equal(register.entries['steam:2'].decision, 'rejected');
});
