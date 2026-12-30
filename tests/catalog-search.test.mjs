import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSearch, searchIndex, searchRank } from '../src/lib/catalog-search.ts';
import { developerSearchTexts, foundBySearch, gameSearchTexts, personSearchTexts } from '../src/lib/search-texts.ts';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const json = path => JSON.parse(file(path));
const rankOf = (names, query, about = '', links = '') => searchRank(searchIndex({ names, about, links }), parseSearch(query));
const found = (texts, query) => foundBySearch({ search: texts }, parseSearch(query));

test('пошук — той самий модуль, що в KHUK', () => {
  const ours = file('src/lib/catalog-search.ts').split('\n');
  assert.match(ours[0], /^\/\/ Shared with KHUK \(saiaku501d\/khuk, src\/lib\/catalog-search\.ts\)/);
  // Past the header, the code is KHUK's as is.
  assert.match(file('src/lib/catalog-search.ts'), /export function searchRank\(index: SearchIndex, terms: Term\[\]\): number \| null \{/);
});

test('пошук: те саме слово кирилицею й латинкою, за літерами чи за англійською вимовою', () => {
  for (const [name, ...queries] of [
    ['Хтивий Архів', 'хтивий', 'khtyvyi', 'htyvyj', 'xtyvyi', 'arhiv', 'АРХІВ хтив', 'Khtyvyi arkhiv'],
    ['Хентайний крок', 'хентай', 'hentai', 'khentai', 'hentay'],
    ['Horny Jail', 'хорні джейл', 'horny jail', 'jai'],
    ['Cosplay Vibe', 'косплей', 'kosplei', 'вайб'],
    ['Сховище манґи', 'манга', 'манґа', 'manga', 'skhovyshche', 'shovysche'],
    ['Надія на SEX', 'секс', 'nadiia', 'nadiya', 'nadija'],
    ['Ешʼра', 'ешра', "еш'ра", 'eshra'],
    ["Ren'Py", 'renpy', "ren'py", 'ренпай', 'Ren’Py'],
  ]) for (const query of queries) assert.notEqual(rankOf(name, query), null, `${name} ← ${query}`);
  for (const [name, query] of [['Анімації', 'аніме'], ['Хтивий Архів', 'хтивий жовтень']])
    assert.equal(rankOf(name, query), null, `${name} ← ${query}`);
  assert.equal(rankOf('Будь-що', ' + '), 0, 'сам знак нічого не шукає');
});

test('пошук: кожну гру знайдено за назвами й адресою сторінки (транслітерацією), кожного розробника — за назвою й псевдонімами', () => {
  const games = json('src/data/games.json');
  const developers = json('src/data/developers.json');
  const missed = games.filter(game => {
    const texts = gameSearchTexts(game);
    return [game.title, game.originalTitle, game.slug.replaceAll('-', ' ')].filter(Boolean).some(query => !found(texts, query));
  });
  assert.deepEqual(missed.map(game => game.slug), []);
  assert.deepEqual(developers.filter(developer => [developer.name, ...(developer.aliases ?? []).map(alias => alias.name)]
    .some(query => !found(developerSearchTexts(developer), query))).map(developer => developer.slug), []);
});

test('пошук гри: назви, розробники, теги, рушій; вставлене посилання; лише публічні адреси', () => {
  const texts = gameSearchTexts({
    title: 'Хтива пригода', originalTitle: 'Lewd Adventure', titleTranslation: 'Розпусна пригода', synonyms: ['ХП'], genres: [],
    engine: "Ren'Py", engineVersion: '8.2',
    links: [{ url: 'https://store.steampowered.com/app/123/Lewd_Adventure/' }, { url: 'https://hidden.example/page', public: false }],
  }, { developers: ['Тиха Студія'], tags: ['Візуальна новела'], engine: "Ren'Py" });
  for (const query of ['пригода', 'pryhoda', 'lewd', 'adventure', 'advent', 'розпусна', 'хп', 'тиха студія', 'tykha', 'візуальна', 'новела', 'renpy', '8.2',
    'store.steampowered.com/app/123', 'https://store.steampowered.com/app/123/Lewd_Adventure/'])
    assert.ok(found(texts, query), query);
  for (const query of ['hidden.example/page', 'store.steampowered.com/app/999', 'жовта']) assert.ok(!found(texts, query), query);
  assert.ok(found(developerSearchTexts({ name: 'Студія Ліс', aliases: [{ name: 'Forest Team' }] }), 'форест'));
  assert.ok(found(personSearchTexts({ name: 'Олена' }), 'olena'));
  assert.ok(found({ names: '', about: '', links: '' }, ''), 'без запиту — усе');
});

test('каталог ігор, розробники й експорт шукають однаково — через search-texts.ts', () => {
  const catalog = file('src/components/GameCatalog.astro');
  assert.match(catalog, /search: searchData\(gameSearchTexts\(game, \{ developers: developerNames\.filter\(Boolean\), tags: getGameDisplayTags\(game\.id\)\.map\(x => x\.label\), engine \}\)\),/);
  assert.match(catalog, /const terms = parseSearch\(search\.value\);/);
  assert.match(catalog, /const matchesSearch = foundBySearch\(card, terms\);/);
  const exportRows = file('src/lib/catalog-export.ts');
  assert.match(exportRows, /search: gameSearchTexts\(game, \{ developers: own\.map\(item => item\.name\), tags: tags\.map\(tag => tag\.label\), engine: engineName\(game\.engine\) \?\? '' \}\),/);
  assert.match(exportRows, /search: developerSearchTexts\(developer\),/);
  assert.match(file('src/lib/export-format.ts'), /&& foundBySearch\(row, terms\)\);/);
  const developersPage = file('src/pages/developers/index.astro');
  assert.match(developersPage, /searchText: searchData\(developerSearchTexts\(developer\)\),/);
  assert.equal(developersPage.match(/foundBySearch\((item|person), terms\)/g)?.length, 2);
  assert.match(file('src/components/InlineContributorRow.astro'), /data-search=\{searchData\(personSearchTexts\(person\)\)\}/);
});
