import test from 'node:test';
import assert from 'node:assert/strict';
import {platformFromUrl, platformIcon, platformKey, platformName, sortLinks} from '../src/lib/platforms.ts';
import {readFileSync} from 'node:fs';

const link = (platform, roles = [], label = platform) => ({platform, roles, label, url: `https://example.org/${platform}/${label}`});

test('посилання йдуть у сталому порядку: магазини, LinkTree, сайт, підтримка, спільноти, соцмережі, інше', () => {
  const links = [
    link('f95zone'), link('twitter', ['other']), link('tg', ['community']), link('patreon', ['support']),
    link('website', ['official']), link('linktree', ['hub']), link('itch', ['distribution']), link('steam', ['distribution']),
    link('unknown-shop', ['distribution']), link('mystery'),
  ];
  assert.deepEqual(sortLinks(links).map(item => item.platform), [
    'steam', 'itch', 'unknown-shop', 'linktree', 'website', 'patreon', 'tg', 'twitter', 'f95zone', 'mystery',
  ]);
  assert.equal(links[0].platform, 'f95zone', 'вхідний масив не змінюється');
});

test('однакові платформи впорядковано за підписом, а порядок результату не залежить від порядку внесення', () => {
  const a = link('patreon', ['support'], 'Patreon (NSFW)');
  const b = link('patreon', ['support'], 'Patreon');
  assert.deepEqual(sortLinks([a, b]), sortLinks([b, a]));
  assert.deepEqual(sortLinks([a, b]).map(item => item.label), ['Patreon', 'Patreon (NSFW)']);
});

test('довідник платформ нормалізує псевдоніми та дає підписи й піктограми', () => {
  assert.equal(platformKey(' itch.io '), 'itch');
  assert.equal(platformKey('tg'), 'telegram');
  assert.equal(platformName('dlsite'), 'DLsite');
  assert.equal(platformName('subscribestar'), 'SubscribeStar');
  assert.equal(platformName('website'), 'Офіційний сайт');
  assert.equal(platformName('Something New'), 'Something New');
  assert.equal(platformIcon('steam'), 'steam');
  assert.equal(platformIcon('erobits'), 'link');
});

test('platforms met in developer links are recognised by URL', () => {
  const cases = {
    'https://vk.com/somebody': 'vk', 'https://vk.ru/b.somebody': 'vk', 'https://www.facebook.com/page': 'facebook',
    'https://buymeacoffee.com/someone': 'buymeacoffee', 'https://www.redbubble.com/people/someone/shop': 'redbubble',
    'https://www.imdb.com/title/tt0000001/': 'imdb', 'https://someone.bsky.social': 'bluesky',
    'https://someone.gumroad.com/l/item': 'gumroad', 'https://someone.fanbox.cc/': 'fanbox', 'https://fantia.jp/fanclubs/1': 'fantia',
    'https://www.deviantart.com/someone': 'deviantart', 'https://www.artstation.com/someone': 'artstation',
    'https://www.tiktok.com/@someone': 'tiktok', 'https://www.reddit.com/r/game/': 'reddit', 'https://someone.tumblr.com/': 'tumblr',
    'https://www.twitch.tv/someone': 'twitch',
  };
  for (const [url, platform] of Object.entries(cases)) assert.equal(platformFromUrl(url), platform, url);
});

test('each platform with an icon has its file; Cults3D and YCH.commishes are recognised', async () => {
  const {platformColor, platformHasIcon} = await import('../src/lib/platforms.ts');
  const {existsSync} = await import('node:fs');
  for (const platform of ['steam', 'patreon', 'twitter', 'telegram', 'bluesky', 'artstation', 'kickstarter', 'vk']) {
    assert.ok(platformHasIcon(platform), platform);
    assert.ok(existsSync(new URL(`../public/platform-icons/${platformIcon(platform)}.svg`, import.meta.url)), platform);
  }
  assert.equal(platformHasIcon('vgen'), false);
  assert.match(platformColor('vgen'), /^#[0-9a-f]{6}$/);
  assert.equal(platformFromUrl('https://cults3d.com/en/users/someone/3d-models'), 'cults');
  assert.equal(platformFromUrl('https://ych.commishes.com/user/someone/'), 'ych');
});

test('game pages borrow only Patreon-like developer pages, and only where the game has none of its own', async () => {
  const {developerPlatformsForGames} = await import('../src/lib/platforms.ts');
  assert.deepEqual([...developerPlatformsForGames].sort(), ['boosty', 'fanbox', 'fantia', 'patreon', 'subscribestar']);
  const page = readFileSync(new URL('../src/pages/games/[slug]/index.astro', import.meta.url), 'utf8');
  assert.match(page, /developerPlatformsForGames\.has\(platformKey\(link\.platform\)\) && !ownPlatforms\.has\(platformKey\(link\.platform\)\)/);
});
