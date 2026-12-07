import test from 'node:test';
import assert from 'node:assert/strict';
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

test('новини Steam: посилання на сторінку новини; позначені «лише для дорослих» без заголовка й тексту', async () => {
  const fetcher = async () => Response.json({appnews: {newsitems: [
    {gid: '1', title: 'Update 0.2.4', contents: '[p]New AI chat.[/p]', date: 1739318400, tags: []},
    {gid: '2', title: 'Explicit title', contents: 'Explicit text', date: 1796230856, tags: ['adult_only_content']},
  ]}});
  const items = await fetchSteamNews('3333940', {fetcher});
  assert.deepEqual(items, [
    {title: null, version: null, date: '2026-12-02', url: 'https://store.steampowered.com/news/app/3333940/view/2', excerpt: null, adult: true},
    {title: 'Update 0.2.4', version: '0.2.4', date: '2025-02-12', url: 'https://store.steampowered.com/news/app/3333940/view/1', excerpt: 'New AI chat.'},
  ]);
});

test('девлог itch.io з RSS', () => {
  const xml = `<rss><channel><item><title><![CDATA[Version 0.9 released]]></title><link>https://dev.itch.io/game/devlog/123-v09</link>
    <pubDate>Mon, 01 Dec 2026 10:00:00 GMT</pubDate><description><![CDATA[<p>Big &amp; new <img src="x.png"> content.</p>]]></description></item>
    <item><title>Bad link</title><link>https://evil.example/x</link><pubDate>Mon, 01 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>`;
  assert.deepEqual(parseItchDevlog(xml), [{title: 'Version 0.9 released', version: '0.9', date: '2026-12-01',
    url: 'https://dev.itch.io/game/devlog/123-v09', excerpt: 'Big & new content.'}]);
});
