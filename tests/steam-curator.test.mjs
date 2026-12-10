import test from 'node:test';
import assert from 'node:assert/strict';
import page from './fixtures/steam-curator-page.json' with {type: 'json'};
import {retrying, curatorPageUrl, curatorSnapshot, curatorSnapshotSchema, fetchCuratorReviews, fetchStorePageReview, parseCuratorReviews,
  parseReviewDate, parseStorePageReview} from '../scripts/steam-curator-core.mjs';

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

// The block of a game's store page opened with ?curator_clanid=, as a signed-in user sees it.
const storeBlock = (props) => `<html><body><div class="game_area"></div>
<div data-featuretarget="referring-curator-review" data-props="${JSON.stringify(props).replaceAll('"', '&quot;')}"></div>
<script>g_steamID = "76561190000000000";</script></body></html>`;
const hentaiAngel = {recommendation: {appid: 2380590, clanid: 45100494, link_url: 'https://t.me/bloodgamedev/180?single', link_text: '',
  blurb: '❗️Згідно SteamDB, продається на росії ціною в 82 рублі 🔴 Вийшла після 24.02.2022 ⚠️Сумнівна позиція розробника',
  time_recommended: 1778696719, comment_count: 0, upvote_count: 0, accountid_creator: 892893209, recommendation_state: 1,
  received_compensation: 0, received_for_free: 0}};

test('відгук зі сторінки гри: тип, дата, текст і посилання на повну рецензію', () => {
  assert.deepEqual(parseStorePageReview(storeBlock(hentaiAngel), '2380590'), {
    appId: '2380590', rating: 'not_recommended', reviewedOn: '2026-05-13',
    text: '❗️Згідно SteamDB, продається на росії ціною в 82 рублі 🔴 Вийшла після 24.02.2022 ⚠️Сумнівна позиція розробника',
    reviewUrl: 'https://t.me/bloodgamedev/180?single', via: 'page',
  });
  const state = recommendation_state => parseStorePageReview(storeBlock({recommendation: {...hentaiAngel.recommendation, recommendation_state}}), '2380590')?.rating;
  assert.deepEqual([state(0), state(1), state(2), state(7)], ['recommended', 'not_recommended', 'informational', undefined]);
  // Another curator, another game or no block: no review.
  assert.equal(parseStorePageReview(storeBlock({recommendation: {...hentaiAngel.recommendation, clanid: 1}}), '2380590'), null);
  assert.equal(parseStorePageReview(storeBlock(hentaiAngel), '1'), null);
  assert.equal(parseStorePageReview('<div class="game_area"></div>', '2380590'), null);
  const noLink = parseStorePageReview(storeBlock({recommendation: {...hentaiAngel.recommendation, link_url: 'javascript:alert(1)'}}), '2380590');
  assert.equal(noLink.reviewUrl, undefined);
});

test('сторінка гри читається від імені акаунта; недійсний вхід зупиняє оновлення', async () => {
  const session = '76561190000000000%7C%7CeyJhbGciOiJFZERTQSJ9.test';
  let request;
  const page = html => async (url, options) => { request = {url: String(url), options}; return new Response(html, {status: 200}); };
  const review = await fetchStorePageReview('2380590', {session, fetcher: page(storeBlock(hentaiAngel))});
  assert.equal(review.rating, 'not_recommended');
  assert.equal(request.url, 'https://store.steampowered.com/app/2380590/?curator_clanid=45100494');
  assert.match(request.options.headers.Cookie, new RegExp(`^steamLoginSecure=${session.replaceAll('|', '\\|')};`));
  assert.equal(request.options.redirect, 'manual');
  assert.equal(await fetchStorePageReview('2380590', {session, fetcher: page('<script>g_steamID = "7656";</script>')}), null);
  await assert.rejects(fetchStorePageReview('2380590', {session, fetcher: page('<script>g_steamID = false;</script>')}), /не впізнав вхід/);
  const redirect = location => new Response(null, {status: 302, headers: {Location: location}});
  await assert.rejects(fetchStorePageReview('2380590', {session, fetcher: async () => redirect('https://store.steampowered.com/agecheck/app/2380590/')}),
    /agecheck.*Онови STEAM_LOGIN_SECURE/);
  await assert.rejects(fetchStorePageReview('2380590', {session, fetcher: async () => redirect('https://store.steampowered.com/login/?redir=app')}),
    /login/);
  // The store first adds the game's name to the address; the review is on that page.
  const visited = [];
  const named = async url => {
    visited.push(String(url));
    return visited.length === 1 ? redirect('/app/2380590/Hentai_Angel_Smite_the_Nazis/?curator_clanid=45100494')
      : new Response(storeBlock(hentaiAngel), {status: 200});
  };
  assert.equal((await fetchStorePageReview('2380590', {session, fetcher: named})).rating, 'not_recommended');
  assert.equal(visited[1], 'https://store.steampowered.com/app/2380590/Hentai_Angel_Smite_the_Nazis/?curator_clanid=45100494');
  // A removed game leads to the store's main page: no review, not a login problem.
  assert.equal(await fetchStorePageReview('2380590', {session, fetcher: async () => redirect('https://store.steampowered.com/')}), null);
  await assert.rejects(fetchStorePageReview('2380590', {session, fetcher: async () => redirect('/app/2380590/Loop/')}),
    /по колу: \/app\/2380590\/\?curator_clanid=45100494 → \/app\/2380590\/Loop\/.*Cookie, які ставив Steam: немає/);
  // Steam sets a cookie while redirecting and expects it back, as a browser would send it.
  const cookies = [];
  const withCookie = async (url, options) => {
    cookies.push(options.headers.Cookie);
    if (cookies.length === 1) {
      const response = redirect('/app/2380590/?curator_clanid=45100494');
      response.headers.append('Set-Cookie', 'sessionid=abc123; Path=/; Secure');
      response.headers.append('Set-Cookie', 'other=1; Domain=steamcommunity.com');
      return response;
    }
    return new Response(storeBlock(hentaiAngel), {status: 200});
  };
  assert.equal((await fetchStorePageReview('2380590', {session, fetcher: withCookie})).rating, 'not_recommended');
  assert.match(cookies[1], /; sessionid=abc123$/);
  assert.doesNotMatch(cookies[1], /other=1/);
  await assert.rejects(fetchStorePageReview('2380590', {session: 'abc; other=1', fetcher: page('')}), /неправильний формат/);
});

test('у знімку відгук зі сторінки гри йде після списку й має посилання на повну рецензію', () => {
  const fromPage = parseStorePageReview(storeBlock(hentaiAngel), '2380590');
  const snapshot = curatorSnapshot([{id: 'angel', steam: {appId: '2380590'}}], {total: 654, reviews: [fromPage]}, now.toISOString());
  assert.equal(snapshot.entries.angel.via, 'page');
  assert.equal(snapshot.entries.angel.reviewUrl, 'https://t.me/bloodgamedev/180?single');
  assert.equal(snapshot.entries.angel.sourceUrl, 'https://store.steampowered.com/app/2380590/?curator_clanid=45100494');
  assert.equal(curatorSnapshotSchema.safeParse(snapshot).success, true);
});

test('тимчасові збої Steam (502, 503, обрив) повторюються з паузами; решта відповідей — ні', async () => {
  const waits = [];
  const sleep = async ms => { waits.push(ms); };
  const answers = [new Response('', {status: 502}), new Error('socket hang up'), new Response('ok', {status: 200})];
  const seen = [];
  const fetcher = retrying(async (url, options) => {
    seen.push(options.signal);
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return next;
  }, {delays: [5, 15, 45], sleep});
  const first = {signal: AbortSignal.timeout(20000)};
  assert.equal(await (await fetcher('https://store.steampowered.com/app/1/', first)).text(), 'ok');
  assert.deepEqual(waits, [5, 15]);
  assert.equal(seen[0], first.signal);
  assert.notEqual(seen[1], first.signal, 'повтор — з новим тайм-аутом');

  // A page that is not there is an answer, not a failure: no retry.
  waits.length = 0;
  const notFound = retrying(async () => new Response('', {status: 404}), {delays: [5], sleep});
  assert.equal((await notFound('https://store.steampowered.com/app/2/')).status, 404);
  assert.deepEqual(waits, []);

  // When every try fails, the last answer or error comes back.
  const down = retrying(async () => new Response('', {status: 503}), {delays: [1, 1], sleep});
  assert.equal((await down('https://store.steampowered.com/app/3/')).status, 503);
  const dropped = retrying(async () => { throw new Error('ECONNRESET'); }, {delays: [1], sleep});
  await assert.rejects(dropped('https://store.steampowered.com/app/4/'), /ECONNRESET/);
});
