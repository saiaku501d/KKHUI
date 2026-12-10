import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fetchSteamRatings, overallRating, parseItchRating, parseSteamRating, ratingsSnapshotSchema, steamRatingsUrl } from '../scripts/game-ratings-core.mjs';

const steamItem = (appid, summary) => ({ item_type: 0, id: appid, success: 1, visible: true, appid, reviews: { summary_filtered: summary } });

test('Steam: частка позитивних відгуків, їх кількість і оцінка; без відгуків — нічого', () => {
  assert.deepEqual(parseSteamRating(steamItem(1, { review_count: 190, percent_positive: 91, review_score: 8, review_score_label: 'Very Positive' })),
    { count: 190, percent: 91, score: 8 });
  assert.deepEqual(parseSteamRating(steamItem(1, { review_count: 4, percent_positive: 75, review_score: 0, review_score_label: '4 user reviews' })), { count: 4, percent: 75 });
  assert.equal(parseSteamRating(steamItem(1, { review_count: 0, percent_positive: 0, review_score: 0 })), null);
  assert.equal(parseSteamRating({ id: 1, success: 2 }), null);
  const input = JSON.parse(decodeURIComponent(steamRatingsUrl(['730', 4546480]).split('input_json=')[1]));
  assert.deepEqual(input.ids, [{ appid: 730 }, { appid: 4546480 }]);
  assert.equal(input.data_request.include_reviews, true);
  assert.match(steamRatingsUrl([1]), /^https:\/\/api\.steampowered\.com\/IStoreBrowseService\/GetItems\/v1\?/);
});

test('Steam: один запит на кілька ігор; гра без відповіді не потрапляє в результат; перенаправлення — помилка', async () => {
  const answer = { response: { store_items: [steamItem(10, { review_count: 10, percent_positive: 90, review_score: 6 }), steamItem(20, { review_count: 0, percent_positive: 0, review_score: 0 })] } };
  let requests = 0;
  const ratings = await fetchSteamRatings(['10', '20', '30'], { fetcher: async () => { requests++; return Response.json(answer); } });
  assert.equal(requests, 1);
  assert.deepEqual([...ratings], [['10', { count: 10, percent: 90, score: 6 }], ['20', null]]);
  await assert.rejects(fetchSteamRatings(['1'], { fetcher: async () => new Response('', { status: 302, headers: { location: 'https://store.steampowered.com/' } }) }), /перенаправив/);
  await assert.rejects(fetchSteamRatings(['1'], { fetcher: async () => Response.json({ response: {} }) }), /не повернув/);
});

test('itch.io: середня оцінка з метаданих сторінки або з блоку оцінки', () => {
  const jsonLd = '<html><head><script type="application/ld+json">{"@context":"http://schema.org/","@type":"Product","name":"Game","aggregateRating":{"@type":"AggregateRating","ratingValue":"4.67","ratingCount":12}}</script></head></html>';
  assert.deepEqual(parseItchRating(jsonLd), { average: 4.67, count: 12 });
  assert.deepEqual(parseItchRating('<div class="aggregate_rating" title="3.5 average rating from 4 total ratings"></div>'), { average: 3.5, count: 4 });
  assert.equal(parseItchRating('<html><body>No ratings yet</body></html>'), null);
});

test('загальна оцінка: середнє за кількістю оцінок; зірки itch.io — у відсотки (1★ = 0, 5★ = 100)', () => {
  const at = '2026-12-10T10:00:00.000Z';
  assert.deepEqual(overallRating({ steam: { checkedAt: at, count: 100, percent: 90 } }), { percent: 90, count: 100 });
  assert.deepEqual(overallRating({ itch: { checkedAt: at, average: 4, count: 10, url: 'https://a.itch.io/g' } }), { percent: 75, count: 10 });
  // (90 × 100 + 75 × 100) / 200
  assert.deepEqual(overallRating({ steam: { checkedAt: at, count: 100, percent: 90 }, itch: { checkedAt: at, average: 4, count: 100, url: 'https://a.itch.io/g' } }), { percent: 83, count: 200 });
  assert.equal(overallRating({}), null);
  assert.ok(ratingsSnapshotSchema.safeParse({ schemaVersion: 1, entries: { g: { steam: { checkedAt: at, count: 1, percent: 100, score: 9 } } } }).success);
  assert.ok(!ratingsSnapshotSchema.safeParse({ schemaVersion: 1, entries: { g: { itch: { checkedAt: at, average: 7, count: 1, url: 'https://a.itch.io/g' } } } }).success);
});

test('сторінка гри: рядок «Оцінки» з загальною цифрою від п\'яти оцінок і розбивкою за джерелами', async () => {
  const { readFileSync } = await import('node:fs');
  const sidebar = readFileSync(new URL('../src/components/GameInfoSidebar.astro', import.meta.url), 'utf8');
  assert.match(sidebar, /<span class="info-label">Оцінки<\/span>/);
  assert.match(sidebar, /rating\.overall\.count >= ratingMinimum/);
  assert.match(readFileSync(new URL('../src/pages/games/[slug].astro', import.meta.url), 'utf8'), /rating=\{ratingOfGame\(game\.id, game\.steam\?\.appId\)\}/);
});

test('рядки джерел короткі: відсоток і кількість; власна оцінка джерела — при наведенні', async () => {
  const { itchPercent } = await import('../scripts/game-ratings-core.mjs');
  assert.equal(itchPercent(5), 100);
  assert.equal(itchPercent(1), 0);
  assert.equal(itchPercent(4.6), 90);
  const { ratingOfGame } = await import('../src/lib/game-ratings.ts');
  const snapshot = JSON.parse(readFileSync(new URL('../data/external/game-ratings.json', import.meta.url), 'utf8'));
  const [id, entry] = Object.entries(snapshot.entries).find(([, item]) => item.steam?.score);
  const [steam] = ratingOfGame(id, 1).sources;
  assert.match(steam.text, new RegExp(`^${entry.steam.percent}% · `));
  assert.doesNotMatch(steam.text, /позитивн/);
  assert.match(steam.hint, /^.+: \d+% позитивних$/);
  const sidebar = readFileSync(new URL('../src/components/GameInfoSidebar.astro', import.meta.url), 'utf8');
  assert.match(sidebar, /class="rating-text" title=\{item\.hint\}/);
});
