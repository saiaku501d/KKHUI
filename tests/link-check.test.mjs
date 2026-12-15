import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPlan, checkTargets, classify, deadCandidates, linkTargets, nextState } from '../scripts/link-check-core.mjs';

test('що перевіряється: сторінки, запрошення Discord через API; сайти без надійної відповіді пропускаються', () => {
  assert.deepEqual(checkPlan('https://store.steampowered.com/app/1/'), { kind: 'page', request: 'https://store.steampowered.com/app/1/' });
  assert.deepEqual(checkPlan('https://discord.gg/abc'), { kind: 'discord-invite', request: 'https://discord.com/api/v10/invites/abc' });
  assert.equal(checkPlan('https://discord.com/invite/abc').kind, 'discord-invite');
  for (const url of ['https://x.com/dev', 'https://www.instagram.com/dev', 'https://t.me/dev', 'https://bsky.app/profile/dev',
    'https://f95zone.to/threads/1/', 'https://vk.ru/dev', 'https://discord.com/users/1', 'mailto:a@b.c'])
    assert.ok(checkPlan(url).skip, url);
});

test('відповіді: 404 і неіснуючий домен — не працює; 403, 429, 5xx, тайм-аут — невідомо; Steam на головну — не працює', () => {
  const page = { kind: 'page', request: 'https://example.com/a' };
  assert.equal(classify(page, { status: 200 }).result, 'ok');
  assert.equal(classify(page, { status: 301 }).result, 'ok');
  assert.equal(classify(page, { status: 404 }).result, 'dead');
  assert.equal(classify(page, { status: 410 }).result, 'dead');
  for (const status of [401, 403, 429, 500, 503]) assert.equal(classify(page, { status }).result, 'unsure', String(status));
  assert.equal(classify(page, { error: { cause: { code: 'ENOTFOUND' } } }).result, 'dead');
  assert.equal(classify(page, { error: { name: 'TimeoutError' } }).result, 'unsure');
  assert.equal(classify(page, { error: { code: 'ECONNRESET' } }).result, 'unsure');
  const steam = { kind: 'page', request: 'https://store.steampowered.com/app/1/Game/' };
  assert.equal(classify(steam, { status: 200, finalUrl: 'https://store.steampowered.com/' }).result, 'dead');
  assert.equal(classify(steam, { status: 200, finalUrl: 'https://store.steampowered.com/agecheck/app/1/' }).result, 'ok');
  const invite = { kind: 'discord-invite', request: 'https://discord.com/api/v10/invites/abc' };
  assert.equal(classify(invite, { status: 404 }).result, 'dead');
  assert.equal(classify(invite, { status: 200 }).result, 'ok');
  assert.equal(classify(invite, { status: 429 }).result, 'unsure');
});

test('кандидат у «не працює» — лише після двох невдач поспіль', () => {
  const dead = { result: 'dead', note: 'HTTP 404' };
  const first = nextState(undefined, dead, '2026-12-15');
  assert.deepEqual(first, { result: 'dead', note: 'HTTP 404', failures: 1, since: '2026-12-15' });
  const second = nextState(first, dead, '2026-12-18');
  assert.deepEqual(second, { result: 'dead', note: 'HTTP 404', failures: 2, since: '2026-12-15' });
  assert.deepEqual(nextState(second, { result: 'ok' }, '2026-12-22'), { result: 'ok', failures: 0, since: '2026-12-22' });
  // An unsure answer does not count, and resets the run.
  assert.equal(nextState(first, { result: 'unsure', note: 'HTTP 503' }, '2026-12-18').failures, 0);
  assert.deepEqual(deadCandidates({ a: first, b: second }).map(item => item.url), ['b']);
});

test('що потрапляє в перевірку: публічні робочі посилання й матеріали, кожна адреса раз', () => {
  const games = [{ id: 'g', title: 'Гра', links: [
    { url: 'https://a.example/', label: 'A', public: true },
    { url: 'https://hidden.example/', public: false },
    { url: 'https://dead.example/', public: true, inactive: { since: '2026' } },
  ] }];
  const developers = [{ id: 'd', name: 'Студія', links: [{ url: 'https://a.example/', label: 'A', public: true }] }];
  const materials = [{ id: 'm', gameId: 'g', url: 'https://video.example/', title: 'Огляд' }];
  const targets = linkTargets(games, developers, materials);
  assert.deepEqual(targets.map(item => item.url), ['https://a.example/', 'https://video.example/']);
  assert.deepEqual(targets[0].where.map(place => place.kind), ['game', 'developer']);
  assert.equal(targets[1].where[0].name, 'Гра');
});

test('перевірка: по одному запиту на сайт із паузою, пропущені — без запитів', async () => {
  const requested = [];
  const pauses = [];
  const fetcher = async url => { requested.push(url); return { status: url.includes('gone') ? 404 : 200, url, body: null }; };
  const results = await checkTargets(
    [{ url: 'https://a.example/1' }, { url: 'https://a.example/gone' }, { url: 'https://x.com/dev' }, { url: 'https://b.example/' }],
    { fetcher, pause: async ms => { pauses.push(ms); }, gap: 10 },
  );
  assert.equal(requested.length, 3);
  assert.deepEqual(pauses, [10]);
  assert.equal(results.get('https://a.example/gone').result, 'dead');
  assert.equal(results.get('https://x.com/dev').result, 'skipped');
  assert.equal(results.get('https://b.example/').result, 'ok');
});

test('запуск, де не відкрилася третина посилань і більше, не враховується', async () => {
  const { guardRun } = await import('../scripts/link-check-core.mjs');
  const many = new Map([...Array(10)].map((_, index) => [`u${index}`, index < 6 ? { result: 'dead', note: 'Домену не існує' } : { result: 'ok' }]));
  const guarded = guardRun(many);
  assert.equal(guarded.broken, true);
  assert.equal(guarded.results.get('u0').result, 'unsure');
  assert.equal(guarded.results.get('u9').result, 'ok');
  const few = new Map([...Array(20)].map((_, index) => [`u${index}`, index < 2 ? { result: 'dead' } : { result: 'ok' }]));
  assert.equal(guardRun(few).broken, false);
  assert.equal(guardRun(few).results.get('u0').result, 'dead');
});
