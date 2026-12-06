import test from 'node:test';
import assert from 'node:assert/strict';
import {platformIcon, platformKey, platformName, sortLinks} from '../src/lib/platforms.ts';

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
