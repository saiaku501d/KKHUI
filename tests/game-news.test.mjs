import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { excerpt, fetchSteamNews, newsText, parseItchDevlog, versionOf } from '../scripts/game-news-core.mjs';

test('версія з заголовка; дати й епізоди не версії', () => {
  assert.equal(versionOf('Update 15.1'), '15.1');
  assert.equal(versionOf('Patch v0.7.2a is out'), '0.7.2a');
  assert.equal(versionOf('Версія 1.0 вже тут'), '1.0');
  assert.equal(versionOf('Ep.12 Ch.1: Preview'), null);
  assert.equal(versionOf('Sale until 05.12.2026'), null);
  assert.equal(versionOf('Anniversary Update'), null);
});

test('текст новини Steam без розмітки й зображень; уривок цілими словами', () => {
  const text = newsText('[p]Hello [b]players[/b]![/p][img]{STEAM_CLAN_IMAGE}/x.png[/img][list][*]New scene[*]Fixes[/list][url=https://x.y]Read more[/url]');
  assert.equal(text, 'Hello players!\n• New scene\n• Fixes\nRead more');
  assert.equal(newsText('ORS v15.1 Scene List\n-----------------\n- Offices'), 'ORS v15.1 Scene List\n- Offices');
  assert.equal(excerpt('one two three four five', 13), 'one two three…');
  assert.equal(excerpt('short', 13), 'short');
});

const event = (gid, type, name, body, over = {}) => ({gid, event_type: type, event_name: name, rtime32_start_time: 1796230856,
  announcement_body: {headline: name, body, posttime: 1796230856, language: 0, tags: [], ...over}});

test('події Steam: категорія, посилання на подію; «лише для дорослих» без заголовка й тексту; реклама й розпродажі відсіяні', async () => {
  const fetcher = async () => Response.json({events: [
    event('1', 14, 'Update 0.2.4', '[p]New AI chat.[/p]'),
    event('2', 28, 'Explicit title', 'Explicit text', {tags: ['adult_only_content']}),
    event('3', 28, 'Our other game is out', 'See https://store.steampowered.com/app/999/'),
    event('4', 28, 'The Halloween Sale Is Live!', 'Discounts'),
  ]});
  const items = await fetchSteamNews('3333940', {fetcher});
  assert.deepEqual(items.map(item => [item.title, item.kind, item.version, item.adult ?? false, item.url]), [
    ['Update 0.2.4', 'major', '0.2.4', false, 'https://store.steampowered.com/news/app/3333940/view/1'],
    [null, undefined, null, true, 'https://store.steampowered.com/news/app/3333940/view/2'],
  ]);
  assert.equal(items[0].excerpt, 'New AI chat.');
  assert.equal(items[0].language, 'en');
});

test('події Steam: український текст, якщо є; російський замінюється англійським', async () => {
  const requested = [];
  const fetcher = async url => {
    const language = url.searchParams.get('l');
    requested.push(language);
    return Response.json({events: language === 'ukrainian'
      ? [event('1', 12, 'Оновлення 1.2', 'Текст українською', {language: 26}), event('2', 13, 'Обновление', 'Текст', {language: 8})]
      : [event('1', 12, 'Update 1.2', 'English text'), event('2', 13, 'Update 1.3', 'English text two')]});
  };
  const items = await fetchSteamNews('1', {fetcher});
  assert.deepEqual(requested, ['ukrainian', 'english']);
  assert.deepEqual(items.map(item => [item.title, item.language]), [['Оновлення 1.2', 'uk'], ['Update 1.3', 'en']]);
  // An app without events answers without a list.
  assert.deepEqual(await fetchSteamNews('1', {fetcher: async () => Response.json({success: 2})}), []);
});

test('коли новин мало, додається реліз гри з її дат', async () => {
  const {newsOfGame} = await import('../src/lib/game-news.ts');
  const game = {id: 'no-news', dates: {releaseMilestone: {date: '2024-03-01', kind: 'full_release', sourceUrl: 'https://store.steampowered.com/app/1/'}}};
  assert.deepEqual(newsOfGame(game).map(item => [item.kind, item.title, item.date]), [['release', 'Гра вийшла', '2024-03-01']]);
  assert.deepEqual(newsOfGame({id: 'no-news'}), []);
});

test('головна: остання новина кожної гри, без приміток каталогу про реліз', async () => {
  const {latestNewsOfGames, newsOfGame} = await import('../src/lib/game-news.ts');
  const games = JSON.parse(readFileSync(new URL('../src/data/games.json', import.meta.url), 'utf8'));
  const latest = latestNewsOfGames(games, 50);
  assert.ok(latest.length > 0);
  assert.equal(new Set(latest.map(entry => entry.game.id)).size, latest.length);
  assert.ok(latest.every(entry => entry.news.source !== 'catalog'));
  assert.deepEqual(latest.map(entry => entry.news.date), latest.map(entry => entry.news.date).toSorted().reverse());
  for (const entry of latest) assert.deepEqual(entry.news, newsOfGame(entry.game, 1)[0]);
  assert.equal(latestNewsOfGames(games, 3).length, 3);
  assert.deepEqual(latestNewsOfGames([{id: 'no-news', dates: {releaseMilestone: {date: '2024-03-01', kind: 'full_release', sourceUrl: 'https://store.steampowered.com/app/1/'}}}]), []);
});

test('девлог itch.io з RSS', () => {
  const xml = `<rss><channel><item><title><![CDATA[Version 0.9 released]]></title><link>https://dev.itch.io/game/devlog/123-v09</link>
    <pubDate>Mon, 01 Dec 2026 10:00:00 GMT</pubDate><description><![CDATA[<p>Big &amp; new <img src="x.png"> content.</p>]]></description></item>
    <item><title>Bad link</title><link>https://evil.example/x</link><pubDate>Mon, 01 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>`;
  assert.deepEqual(parseItchDevlog(xml), [{title: 'Version 0.9 released', version: '0.9', date: '2026-12-01',
    url: 'https://dev.itch.io/game/devlog/123-v09', excerpt: 'Big & new content.'}]);
});

test('новини на сторінці гри: усі, вибрані вручну, без обмежень; три видно, решта — за «Показати всі»', async () => {
  const {newsOfGame, newsShown, newsCheckedOn} = await import('../src/lib/game-news.ts');
  assert.equal(newsShown, 3);
  const games = JSON.parse(readFileSync(new URL('../src/data/games.json', import.meta.url), 'utf8'));
  const manual = JSON.parse(readFileSync(new URL('../src/data/game-news-manual.json', import.meta.url), 'utf8'));
  for (const game of games) {
    const urls = newsOfGame(game, Infinity).map(item => item.url);
    for (const item of manual.filter(item => item.gameId === game.id)) assert.ok(urls.includes(item.url), `${game.id}: ${item.url}`);
    // The release joins only when the game has fewer news than its page shows, as before.
    if (urls.length > newsShown) assert.ok(!newsOfGame(game, Infinity).some(item => item.source === 'catalog'), game.id);
    assert.deepEqual(newsOfGame(game), newsOfGame(game, Infinity).slice(0, newsShown).concat(newsOfGame(game).slice(newsShown)));
  }
  assert.ok(games.some(game => newsOfGame(game, Infinity).length > newsShown), 'є гра з прихованими новинами');
  assert.match(newsCheckedOn(games.find(game => game.steam?.appId != null).id).steam, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(newsCheckedOn('no-such-game'), {steam: undefined, itch: undefined});

  const block = readFileSync(new URL('../src/components/GameNews.astro', import.meta.url), 'utf8');
  assert.match(block, /const items = newsOfGame\(game, Infinity\);/);
  assert.match(block, /<li class:list=\{\[\{ extra: index >= newsShown \}\]\}>/);
  assert.match(block, /<span class="closed">Показати всі \(\{items\.length\}\)/);
});

test('гра без новин розробника: блок лишається й пояснює причину для кожного джерела', () => {
  const block = readFileSync(new URL('../src/components/GameNews.astro', import.meta.url), 'utf8');
  assert.doesNotMatch(block, /^\{items\.length > 0 && \(\n  <section/m, 'блок не зникає без новин');
  for (const text of ['Новин від розробника поки немає:', '`новин не знайдено, перевірено ${formatCatalogDate(source.on)}`', "'ще не перевірено'",
    'у гри немає <a href="/data-sources/#джерела">джерел, звідки новини збираються самі</a>',
    '{channels && (\n          <li><PlatformLabel platform="telegram" />\n            <span>новини з каналу розробника додаються вручну — <a href={`/games/${game.slug}/suggest-news/`}>запропонуйте новину</a></span></li>'])
    assert.ok(block.includes(text), text);
  // Without a channel Telegram is not mentioned: the catalog does not ask for one.
  assert.doesNotMatch(block, /каналу гри чи розробника в каталозі немає/);
  assert.match(readFileSync(new URL('../src/pages/data-sources.astro', import.meta.url), 'utf8'), /<h2 id="джерела">Джерела<\/h2>/);
  const page = readFileSync(new URL('../src/pages/games/[slug]/index.astro', import.meta.url), 'utf8');
  assert.match(page, /const newsChannels = allowedChannels\(game, developers, participationData\)\.size > 0;/);
  assert.match(page, /<GameNews game=\{game as any\} steamAppId=\{game\.steam\?\.appId\} channels=\{newsChannels\} \/>/);
});
