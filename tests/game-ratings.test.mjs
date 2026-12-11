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
  assert.match(readFileSync(new URL('../src/pages/games/[slug]/index.astro', import.meta.url), 'utf8'), /rating=\{ratingOfGame\(game\)\}/);
});

test('рядки джерел короткі: відсоток і кількість; власна оцінка джерела — при наведенні', async () => {
  const { itchPercent } = await import('../scripts/game-ratings-core.mjs');
  assert.equal(itchPercent(5), 100);
  assert.equal(itchPercent(1), 0);
  assert.equal(itchPercent(4.6), 90);
  const { ratingOfGame } = await import('../src/lib/game-ratings.ts');
  const snapshot = JSON.parse(readFileSync(new URL('../data/external/game-ratings.json', import.meta.url), 'utf8'));
  const [id, entry] = Object.entries(snapshot.entries).find(([, item]) => item.steam?.score);
  const [steam] = ratingOfGame({ id, steam: { appId: 1 } }).sources;
  assert.match(steam.text, new RegExp(`^${entry.steam.percent}% · `));
  assert.doesNotMatch(steam.text, /позитивн/);
  assert.match(steam.hint, /^.+: \d+% позитивних$/);
  const sidebar = readFileSync(new URL('../src/components/GameInfoSidebar.astro', import.meta.url), 'utf8');
  assert.match(sidebar, /class="rating-text" title=\{item\.hint\}/);
});

const ratingId = n => `rating-0000000${n}-0000-4000-8000-000000000000`;

test('ручні оцінки: три шкали в одних відсотках; F95zone без адреси; прочитана платформа замінює ручну', async () => {
  const { ratingParts, overallRating, manualRatingSchema, manualRatingIssues, manualRatingOwnFigure } = await import('../scripts/game-ratings-core.mjs');
  const stars = { id: ratingId(1), label: 'F95zone', platform: 'f95zone', observedOn: '2026-12-10', scale: 'range', value: 4.5, min: 1, max: 5, count: 30, url: 'https://f95zone.to/threads/x.1/' };
  const points = { id: ratingId(2), label: 'Магазин', observedOn: '2026-12-10', scale: 'range', value: 8, min: 0, max: 10, count: 10 };
  const votes = { id: ratingId(3), label: 'Голосування', observedOn: '2026-12-10', scale: 'votes', positive: 30, negative: 10 };
  const percent = { id: ratingId(4), label: 'Інше', observedOn: '2026-12-10', scale: 'percent', value: 50, count: 20 };
  for (const item of [stars, points, votes, percent]) assert.ok(manualRatingSchema.safeParse(item).success, item.label);
  const parts = ratingParts(undefined, [stars, points, votes, percent]);
  assert.deepEqual(parts.map(part => [Math.round(part.percent), part.count]), [[88, 30], [80, 10], [75, 40], [50, 20]]);
  assert.equal(parts[0].url, undefined, 'F95zone — без посилання');
  assert.deepEqual([stars, points, votes, percent].map(manualRatingOwnFigure), ['★ 4,5 з 5', '8 з 10', '30 за · 10 проти', '50%']);
  // (88×30 + 80×10 + 75×40 + 50×20) / 100
  assert.deepEqual(overallRating(undefined, [stars, points, votes, percent]), { percent: 74, count: 100 });
  const read = { f95zone: { checkedAt: '2026-12-10T10:00:00.000Z', average: 3, count: 7 } };
  assert.deepEqual(ratingParts(read, [stars]).map(part => [part.platform, part.count]), [['f95zone', 7]]);
  assert.match(manualRatingIssues([stars])[0], /F95zone/);
  assert.match(manualRatingIssues([{ ...points, value: 11 }])[0], /поза шкалою/);
  assert.match(manualRatingIssues([votes, { ...votes, positive: 0, negative: 0 }]).join('\n'), /повторюється ID[\s\S]*жодного голосу/);
});

test('DLsite і F95zone: товар з посилання, оцінка з відповіді; без оцінок — нічого', async () => {
  const { dlsiteProductOf, dlsiteRatingUrl, parseDlsiteRating, fetchDlsiteRating, isF95Thread, parseF95Rating } = await import('../scripts/game-ratings-core.mjs');
  const product = dlsiteProductOf('https://www.dlsite.com/maniax/work/=/product_id/RJ01065643.html');
  assert.deepEqual(product, { site: 'maniax', id: 'RJ01065643' });
  assert.equal(dlsiteProductOf('https://www.dlsite.com/maniax/circle/profile/=/maker_id/RG1.html'), null);
  assert.match(dlsiteRatingUrl(product), /^https:\/\/www\.dlsite\.com\/maniax\/product\/info\/ajax\?product_id=RJ01065643/);
  assert.deepEqual(parseDlsiteRating({ RJ01065643: { rate_average_star: 45, rate_average_2dp: 4.52, rate_count: 31 } }, 'RJ01065643'), { average: 4.52, count: 31 });
  assert.deepEqual(parseDlsiteRating({ RJ1: { rate_average_star: 40, rate_count: 3 } }, 'RJ1'), { average: 4, count: 3 });
  assert.equal(parseDlsiteRating({ RJ1: { rate_average_star: null, rate_count: null } }, 'RJ1'), null);
  const rating = await fetchDlsiteRating(product, { fetcher: async () => Response.json({ RJ01065643: { rate_average_2dp: 3.5, rate_count: 2 } }) });
  assert.deepEqual(rating, { average: 3.5, count: 2 });
  assert.ok(isF95Thread('https://f95zone.to/threads/game-v0-4-dev.39395/'));
  assert.ok(!isF95Thread('https://f95zone.to/members/dev.123/'));
  assert.deepEqual(parseF95Rating('<h1 class="p-title-value">Game</h1><span class="ratingStars bratr-rating" title="4.50 star(s)"></span> <span class="ratingStarsRow-text">1,026 Votes</span>'), { average: 4.5, count: 1026 });
  assert.equal(parseF95Rating('<h1 class="p-title-value">No rating</h1>'), null);
  // A protection check or a login page is not «no rating»: the previous rating stays.
  assert.throws(() => parseF95Rating('<title>Checking your browser</title>'), /не сторінку теми/);
  assert.throws(() => parseDlsiteRating({ RJ2: { rate_count: 3 } , RJ3: {} }, 'RJ1'), /не повернув даних товару RJ1/);
  assert.deepEqual(parseDlsiteRating({ rj1: { rate_average_star: 45, rate_count: '1,204' } }, 'RJ1'), { average: 4.5, count: 1204 });
});

test('рядок ручної оцінки на сторінці: підпис, відсоток і кількість; своя оцінка й дата — при наведенні', async () => {
  const { ratingOfGame } = await import('../src/lib/game-ratings.ts');
  const rating = ratingOfGame({ id: 'no-such-game', ratings: [
    { id: ratingId(1), label: 'F95zone', platform: 'f95zone', observedOn: '2026-12-10', scale: 'range', value: 4.5, min: 1, max: 5, count: 30 },
    { id: ratingId(2), label: 'Малий магазин', observedOn: '2026-11-02', scale: 'votes', positive: 1, negative: 1, url: 'https://shop.example/game' },
  ] });
  assert.deepEqual(rating.sources.map(item => [item.source, item.label, item.text, item.hint, item.url]), [
    ['f95zone', 'F95zone', '88% · 30 оцінок', '★ 4,5 з 5 · станом на 10.12.2026', undefined],
    ['other', 'Малий магазин', '50% · 2 голоси', '1 за · 1 проти · станом на 02.11.2026', 'https://shop.example/game'],
  ]);
  assert.deepEqual(rating.overall, { percent: 85, count: 32 });
});

test('--debug: короткий опис того, що сайт сказав про оцінку', async () => {
  const { dlsiteRatingDebug, f95RatingDebug } = await import('../scripts/game-ratings-core.mjs');
  assert.equal(dlsiteRatingDebug({ RJ1: { rate_count: 3, rate_average_star: 40, price: 100 } }, 'RJ1'), '{"rate_count":3,"rate_average_star":40}');
  assert.equal(dlsiteRatingDebug({}, 'RJ1'), 'ключі відповіді: немає');
  const info = JSON.parse(f95RatingDebug('<title>Game | F95zone</title><h1 class="p-title-value">Game</h1><span title="4.20 star(s)"></span> 12 Votes'));
  assert.equal(info.thread, true);
  assert.equal(info.title, 'Game | F95zone');
  assert.match(info.text.join(' '), /12 Votes/);
});

test('знімок: гра лише з оцінкою DLsite чи F95zone лишається, порожня — прибирається', async () => {
  const { dropEmptyEntries } = await import('../scripts/game-ratings-core.mjs');
  const at = '2026-12-10T10:00:00.000Z';
  const snapshot = { schemaVersion: 1, entries: {
    dlsite: { dlsite: { checkedAt: at, average: 4.06, count: 130, url: 'https://www.dlsite.com/maniax/work/=/product_id/RJ1.html' } },
    f95: { f95zone: { checkedAt: at, average: 4.1, count: 57 } },
    empty: {},
  } };
  assert.deepEqual(Object.keys(dropEmptyEntries(snapshot).entries), ['dlsite', 'f95']);
  const sync = (await import('node:fs')).readFileSync(new URL('../scripts/sync-ratings.mjs', import.meta.url), 'utf8');
  assert.match(sync, /dropEmptyEntries\(snapshot\)/);
  assert.doesNotMatch(sync, /!entry\.steam && !entry\.itch/);
});
