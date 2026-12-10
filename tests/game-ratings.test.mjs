import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchSteamRating, overallRating, parseItchRating, parseSteamRating, ratingsSnapshotSchema, steamRatingUrl } from '../scripts/game-ratings-core.mjs';

test('Steam: частка позитивних відгуків і оцінка з підсумку; без відгуків — нічого', () => {
  assert.deepEqual(parseSteamRating({ success: 1, query_summary: { num_reviews: 0, review_score: 8, review_score_desc: 'Very Positive', total_positive: 172, total_negative: 18, total_reviews: 190 } }),
    { positive: 172, negative: 18, score: 8 });
  assert.deepEqual(parseSteamRating({ success: 1, query_summary: { review_score: 0, total_positive: 3, total_negative: 1 } }), { positive: 3, negative: 1 });
  assert.equal(parseSteamRating({ success: 1, query_summary: { total_positive: 0, total_negative: 0 } }), null);
  assert.equal(parseSteamRating({ success: 2 }), null);
  assert.match(steamRatingUrl(730), /appreviews\/730\?json=1&language=all&purchase_type=all&num_per_page=0/);
});

test('Steam: запит з підтвердженням віку; перенаправлення — помилка, а не порожня оцінка', async () => {
  let headers;
  const ok = await fetchSteamRating('1', { fetcher: async (url, options) => { headers = options.headers; return Response.json({ success: 1, query_summary: { total_positive: 9, total_negative: 1, review_score: 6 } }); } });
  assert.deepEqual(ok, { positive: 9, negative: 1, score: 6 });
  assert.match(headers.Cookie, /wants_mature_content=1/);
  await assert.rejects(fetchSteamRating('1', { fetcher: async () => new Response('', { status: 302, headers: { location: 'https://store.steampowered.com/' } }) }), /перенаправив/);
});

test('itch.io: середня оцінка з метаданих сторінки або з блоку оцінки', () => {
  const jsonLd = '<html><head><script type="application/ld+json">{"@context":"http://schema.org/","@type":"Product","name":"Game","aggregateRating":{"@type":"AggregateRating","ratingValue":"4.67","ratingCount":12}}</script></head></html>';
  assert.deepEqual(parseItchRating(jsonLd), { average: 4.67, count: 12 });
  assert.deepEqual(parseItchRating('<div class="aggregate_rating" title="3.5 average rating from 4 total ratings"></div>'), { average: 3.5, count: 4 });
  assert.equal(parseItchRating('<html><body>No ratings yet</body></html>'), null);
});

test('загальна оцінка: середнє за кількістю оцінок; зірки itch.io — у відсотки (1★ = 0, 5★ = 100)', () => {
  const at = '2026-12-10T10:00:00.000Z';
  assert.deepEqual(overallRating({ steam: { checkedAt: at, positive: 90, negative: 10 } }), { percent: 90, count: 100 });
  assert.deepEqual(overallRating({ itch: { checkedAt: at, average: 4, count: 10, url: 'https://a.itch.io/g' } }), { percent: 75, count: 10 });
  // (90 × 100 + 75 × 100) / 200
  assert.deepEqual(overallRating({ steam: { checkedAt: at, positive: 90, negative: 10 }, itch: { checkedAt: at, average: 4, count: 100, url: 'https://a.itch.io/g' } }), { percent: 83, count: 200 });
  assert.equal(overallRating({}), null);
  assert.ok(ratingsSnapshotSchema.safeParse({ schemaVersion: 1, entries: { g: { steam: { checkedAt: at, positive: 1, negative: 0, score: 9 } } } }).success);
  assert.ok(!ratingsSnapshotSchema.safeParse({ schemaVersion: 1, entries: { g: { itch: { checkedAt: at, average: 7, count: 1, url: 'https://a.itch.io/g' } } } }).success);
});

test('сторінка гри: рядок «Оцінки» з загальною цифрою від п\'яти оцінок і розбивкою за джерелами', async () => {
  const { readFileSync } = await import('node:fs');
  const sidebar = readFileSync(new URL('../src/components/GameInfoSidebar.astro', import.meta.url), 'utf8');
  assert.match(sidebar, /<span class="info-label">Оцінки<\/span>/);
  assert.match(sidebar, /rating\.overall\.count >= ratingMinimum/);
  assert.match(readFileSync(new URL('../src/pages/games/[slug].astro', import.meta.url), 'utf8'), /rating=\{ratingOfGame\(game\.id, game\.steam\?\.appId\)\}/);
});
