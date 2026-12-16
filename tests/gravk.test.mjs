import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  checkedEntry, detailsPerGame, developerFromGames, developerFromSearch, developerKey, dueForCheck, gameKey, gravkDeveloperUrl, gravkGameUrl,
  gravkSnapshotSchema, searchCandidates, steamAppOf,
} from '../scripts/gravk-core.mjs';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const day = 86400000;

test('історія перевірок: знайдене — раз на 90 днів; не знайдене — через 7, 30, далі 90; зміна назви чи Steam — одразу', () => {
  const now = new Date('2026-12-16T12:00:00Z');
  const ago = days => new Date(now.getTime() - days * day).toISOString();
  const game = { steam: { appId: 1 }, title: 'Гра', originalTitle: 'Game' };
  const key = gameKey(game);
  assert.equal(dueForCheck(undefined, key, now), true);
  assert.equal(dueForCheck({ key, slug: 'game', checkedAt: ago(89), misses: 0 }, key, now), false);
  assert.equal(dueForCheck({ key, slug: 'game', checkedAt: ago(90), misses: 0 }, key, now), true);
  assert.equal(dueForCheck({ key, slug: null, checkedAt: ago(6), misses: 1 }, key, now), false);
  assert.equal(dueForCheck({ key, slug: null, checkedAt: ago(7), misses: 1 }, key, now), true);
  assert.equal(dueForCheck({ key, slug: null, checkedAt: ago(29), misses: 2 }, key, now), false);
  assert.equal(dueForCheck({ key, slug: null, checkedAt: ago(30), misses: 2 }, key, now), true);
  assert.equal(dueForCheck({ key, slug: null, checkedAt: ago(89), misses: 7 }, key, now), false);
  assert.equal(dueForCheck({ key, slug: null, checkedAt: ago(1), misses: 7 }, gameKey({ ...game, steam: { appId: 2 } }), now), true);

  const at = now.toISOString();
  assert.deepEqual(checkedEntry(undefined, key, null, at), { key, slug: null, checkedAt: at, misses: 1 });
  assert.deepEqual(checkedEntry({ key, slug: null, checkedAt: at, misses: 2 }, key, null, at).misses, 3);
  assert.deepEqual(checkedEntry({ key: 'old', slug: null, checkedAt: at, misses: 5 }, key, null, at).misses, 1);
  assert.deepEqual(checkedEntry({ key, slug: null, checkedAt: at, misses: 2 }, key, 'game', at, 'game'), { key, slug: 'game', checkedAt: at, misses: 0, via: 'game' });
  assert.equal(gravkSnapshotSchema.safeParse({ schemaVersion: 1, games: { g: checkedEntry(undefined, key, 'game', at) }, developers: {} }).success, true);
});

test('гра: кандидати пошуку — та сама назва першою, не більше трьох; збіг лише за Steam AppId', () => {
  const results = [{ slug: 'cradles', name: 'Cradles' }, { slug: 'x', name: 'Other' }, { slug: 'cradle', name: 'Cradle' }, { slug: 'y', name: 'Y' }, { slug: 'BAD SLUG', name: 'Cradle' }];
  const picked = searchCandidates(results, { originalTitle: 'Cradle', title: '' });
  assert.deepEqual(picked.map(item => item.slug), ['cradle', 'cradles', 'x']);
  assert.equal(picked.length, detailsPerGame);
  assert.equal(steamAppOf({ steam: 'https://store.steampowered.com/app/361550' }), '361550');
  assert.equal(steamAppOf({ steam: null }), null);
  assert.equal(gravkGameUrl('cradle'), 'https://gravk.com/game/cradle');
});

test('розробник: зі знайденої гри без запитів, інакше — пошуком: лише розробник з тією самою назвою', () => {
  const developer = { name: 'Flying Cafe for Semianimals', aliases: [{ name: 'FCFS' }] };
  assert.equal(developerKey(developer), 'flying cafe for semianimals|fcfs');
  const details = [{ developers: [{ name: 'Someone', slug: 'someone' }, { name: 'FCFS', slug: 'fcfs' }] }];
  assert.equal(developerFromGames(developer, details), 'fcfs');
  assert.equal(developerFromGames(developer, [{ developers: [{ name: 'Other', slug: 'other' }] }]), null);
  const search = [
    { type: 'publisher', name: 'Flying Cafe for Semianimals', slug: 'flying-pub' },
    { type: 'developer', name: 'Flying Cafe for Semianimals', slug: 'flying-cafe-for-semianimals', games: [{ slug: 'cradle' }] },
  ];
  assert.equal(developerFromSearch(developer, search), 'flying-cafe-for-semianimals');
  const twins = [...search, { type: 'developer', name: 'Flying Cafe for Semianimals', slug: 'flying-cafe-2', games: [{ slug: 'other' }] }];
  assert.equal(developerFromSearch(developer, twins, new Set(['cradle'])), 'flying-cafe-for-semianimals');
  assert.equal(developerFromSearch(developer, twins, new Set()), null);
  assert.equal(developerFromSearch(developer, [{ type: 'developer', name: 'Flying Cafe', slug: 'fc' }]), null);
  assert.equal(gravkDeveloperUrl('fc'), 'https://gravk.com/games/developer/fc');
});

test('GRAVK на сайті: «Неофіційні ресурси» гри й розробника, експорт, «Подяки», крок перевірки джерел', () => {
  assert.match(file('src/components/GameResources.astro'), /const gravk = gravkPageOf\(subject\);/);
  assert.match(file('src/lib/catalog-export.ts'), /\{ text: 'GRAVK — gravk\.com', url: gravk \}/);
  // Its own field and filter in the export, for games and developers.
  const exportSource = file('src/lib/catalog-export.ts');
  assert.equal(exportSource.match(/\{ id: 'gravk', label: 'GRAVK', section: S\.links/g).length, 2);
  assert.equal(exportSource.match(/\{ id: 'gravk', label: 'GRAVK', options:/g).length, 2);
  assert.match(exportSource, /gravk: \[gravkPageOf\(\{ gameId: game\.id \}\) \? 'yes' : 'no'\]/);
  assert.match(file('src/pages/about.astro'), /name: 'GRAVK', url: 'https:\/\/gravk\.com\/'/);
  // GRAVK turns GitHub's servers away: only the local run.
  assert.match(file('scripts/sync-auto-core.mjs'), /id: "gravk"[^\n]*where: \["local"\]/);
  // Light on GRAVK: a pause before each request, at most 30 games a run, a 429 stops the run.
  const sync = file('scripts/sync-gravk.mjs');
  assert.match(sync, /if \(requests\+\+\) await pause\(1000\);/);
  assert.match(sync, /\.slice\(0, gamesPerRun\)/);
  assert.match(sync, /response\.status === 429/);
  // A 403 stops at once instead of asking about every game.
  assert.match(sync, /if \(response\.status === 403\) throw new Stop\(/);
});
