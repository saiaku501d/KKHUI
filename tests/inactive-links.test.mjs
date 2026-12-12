import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { activeLinks, inactiveSinceText, isActiveLink } from '../scripts/link-status.mjs';
import { itchPageLinks } from '../scripts/itch-descriptions-core.mjs';
import { activeItchLinks, itchLinks } from '../scripts/itch-cover-lib.mjs';
import { formatHistoryValue } from '../src/lib/edit-history.ts';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const dead = { id: 'b', platform: 'itch', label: 'itch.io', url: 'https://old.itch.io/game', roles: ['distribution'], public: true, inactive: { since: '2026-11', note: 'Сторінку прибрано' } };
const live = { id: 'a', platform: 'itch', label: 'itch.io', url: 'https://dev.itch.io/game', roles: ['distribution'], public: true };

test('посилання, що не працює, лишається в даних, але не для синхронізацій', () => {
  assert.equal(isActiveLink(live), true);
  assert.equal(isActiveLink(dead), false);
  assert.deepEqual(activeLinks([live, dead]), [live]);
  assert.deepEqual(activeLinks(undefined), []);
  const game = { links: [live, dead] };
  assert.deepEqual(itchPageLinks(game).map(link => link.id), ['a'], 'описи й новини itch.io — лише з робочих сторінок');
  assert.deepEqual(activeItchLinks(game), ['https://dev.itch.io/game'], 'обкладинку шукають лише на робочих сторінках');
  assert.equal(itchLinks(game).length, 2, 'наявна обкладинка itch.io лишається дійсною');
  assert.match(file('scripts/sync-ratings.mjs'), /const linksOf = \(game, platform\) => activeLinks\(game\.links\)/);
  assert.match(file('src/lib/warning-scores.ts'), /item\.public && !item\.inactive && item\.roles\.includes\('distribution'\)/);
});

test('з якого часу не працює — словами', () => {
  assert.equal(inactiveSinceText('2026'), 'з 2026 року');
  assert.equal(inactiveSinceText('2026-12'), 'з грудня 2026');
  assert.equal(inactiveSinceText('2026-03-05'), 'з 5 березня 2026');
  assert.equal(inactiveSinceText(undefined), '');
});

test('на сторінці — окремо, згорнуто, клікабельно; в історії — з позначкою', () => {
  const list = file('src/components/LinksList.astro');
  assert.match(list, /<details class="inactive-links">\s*<summary>Більше не працюють/);
  assert.match(list, /\{inactiveLinks\.map\(\(link\) => \(\s*<li>\s*<PlatformLabel platform=\{link\.platform\} label=\{link\.label\} href=\{link\.url\} \/>/);
  assert.match(file('src/pages/games/[slug]/index.astro'), /const ownPlatforms = new Set\(activeLinks\(game\.links\)/);
  assert.equal(formatHistoryValue('links', [live, dead], { developers: new Map(), links: [] }),
    'itch.io: https://dev.itch.io/game\nitch.io: https://old.itch.io/game (не працює з листопада 2026, Сторінку прибрано)');
});
