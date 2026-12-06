import test from 'node:test';
import assert from 'node:assert/strict';
import page from './fixtures/steam-curator-page.json' with {type: 'json'};
import {curatorPageUrl, curatorSnapshot, curatorSnapshotSchema, fetchCuratorReviews, parseCuratorReviews, parseReviewDate}
  from '../scripts/steam-curator-core.mjs';

const now = new Date('2026-12-06T12:00:00Z');

test('дата відгуку: без року — цей рік, а майбутня дата — минулий', () => {
  assert.equal(parseReviewDate('November 21', now), '2026-11-21');
  assert.equal(parseReviewDate('December 20', now), '2025-12-20');
  assert.equal(parseReviewDate('December 12, 2025', now), '2025-12-12');
  assert.equal(parseReviewDate('February 30, 2025', now), null);
  assert.equal(parseReviewDate('21 листопада', now), null);
});

test('відгуки зі сторінки куратора: AppID, тип оцінки, дата й текст із рядками', () => {
  const reviews = parseCuratorReviews(page.results_html, now);
  assert.deepEqual(reviews.map(review => [review.appId, review.rating, review.reviewedOn]), [
    ['4305070', 'recommended', '2026-11-21'], ['4917320', 'informational', '2026-11-21'], ['3109280', 'not_recommended', '2025-12-12'],
  ]);
  assert.equal(reviews[0].text.split('\n').length, 4);
  assert.match(reviews[0].text, /^✅ Згідно з даними SteamDB/);
});

test('завантаження йде сторінками з підтвердженням віку й не приймає неповного списку', async () => {
  const requests = [];
  const fetcher = async (url, options) => {
    requests.push({start: url.searchParams.get('start'), cookie: options.headers.Cookie});
    const start = Number(url.searchParams.get('start'));
    return Response.json({success: 1, total_count: 4, results_html: start === 0 ? page.results_html : page.results_html.replace('4305070', '777')});
  };
  const result = await fetchCuratorReviews({fetcher, pageSize: 3, now});
  assert.deepEqual(requests.map(request => request.start), ['0', '3']);
  assert.ok(requests.every(request => /birthtime=/.test(request.cookie)));
  assert.equal(result.total, 4);
  assert.equal(result.reviews.length, 6);
  assert.equal(curatorPageUrl(100, 50).searchParams.get('count'), '50');

  await assert.rejects(fetchCuratorReviews({fetcher: async () => new Response('', {status: 429}), now}), /HTTP 429/);
  await assert.rejects(fetchCuratorReviews({fetcher: async () => Response.json({success: 1, total_count: 5, results_html: '<div></div>'}), now}),
    /Порожня сторінка/);
});

test('у знімок потрапляють лише ігри каталогу; знімок проходить перевірку', () => {
  const reviews = parseCuratorReviews(page.results_html, now);
  const games = [{id: 'a', steam: {appId: 3109280}}, {id: 'b', steam: {appId: null}}, {id: 'c', steam: {appId: '1'}}];
  const snapshot = curatorSnapshot(games, {total: 655, reviews}, now.toISOString());
  assert.deepEqual(Object.keys(snapshot.entries), ['a']);
  assert.equal(snapshot.entries.a.sourceUrl, 'https://store.steampowered.com/app/3109280/?curator_clanid=45100494');
  assert.equal(curatorSnapshotSchema.safeParse(snapshot).success, true);
  assert.equal(curatorSnapshotSchema.safeParse({...snapshot, entries: {a: {...snapshot.entries.a, rating: 'liked'}}}).success, false);
});
