import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasNews, onlyCheckDates, porcelainPaths, sortChanges, stepsFor, summaryMarkdown, syncSteps, telegramText } from '../scripts/sync-auto-core.mjs';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('кроки: на серверах — без DLsite, F95zone, пропозицій і черги; локально — усе', () => {
  const ci = stepsFor('ci').map(step => step.id);
  assert.ok(ci.includes('steam') && ci.includes('kuli') && ci.includes('links'));
  for (const id of ['ratings-dlsite', 'ratings-f95', 'suggestions', 'queue']) assert.ok(!ci.includes(id), id);
  assert.equal(stepsFor('local').length, syncSteps.length);
  assert.equal(new Set(syncSteps.map(step => step.id)).size, syncSteps.length);
  // Every step runs one of the project's scripts.
  for (const step of syncSteps) assert.ok(file(step.args[0]).length > 0, step.args[0]);
});

test('зміни: одразу на сайт, для черги, звіт, поза data/; лише дати перевірки — нічого нового', () => {
  const paths = porcelainPaths(' M data/external/kuli.json\n M data/external/steam.json\n?? data/reports/link-check.json\n M package.json\n');
  const changes = sortChanges(paths);
  assert.deepEqual(changes.direct, ['data/external/kuli.json']);
  assert.deepEqual(changes.queue, ['data/external/steam.json']);
  assert.deepEqual(changes.report, ['data/reports/link-check.json']);
  assert.deepEqual(changes.outside, ['package.json']);
  assert.equal(onlyCheckDates('--- a/x\n+++ b/x\n@@ -2 +2 @@\n-  "checkedAt": "2026-12-11T10:00:00Z",\n+  "checkedAt": "2026-12-15T10:00:00Z",\n'), true);
  assert.equal(onlyCheckDates('@@ -2 +2 @@\n-  "percent": 90,\n+  "percent": 91,\n'), false);
  assert.equal(onlyCheckDates(''), false);
  assert.equal(hasNews({ ...changes, datesOnly: ['data/external/kuli.json', 'data/external/steam.json', 'data/reports/link-check.json'] }), false);
  assert.equal(hasNews({ ...changes, datesOnly: ['data/external/kuli.json'] }), true);
});

test('підсумок: таблиця кроків, зміни, кандидати в «не працює», невдалі кроки й Telegram', () => {
  const run = {
    where: 'ci', startedAt: '2026-12-15T05:23:00Z',
    steps: [
      { id: 'steam', label: 'Steam', ok: true, ms: 120000, tail: [] },
      { id: 'news-itch', label: 'itch.io: девлоги', ok: false, optional: true, ms: 5000, tail: ['HTTP 429'] },
    ],
    changes: { direct: ['data/external/game-ratings.json'], queue: ['data/external/steam.json'], report: [], outside: [], datesOnly: ['data/external/steam.json'] },
    candidates: [{ url: 'https://gone.example/', note: 'HTTP 404', failures: 2, where: [{ kind: 'game', name: 'Гра', label: 'Сайт' }] }],
    checks: { 'Дані': 'success', 'Збірка': 'failure' },
  };
  const markdown = summaryMarkdown(run);
  assert.match(markdown, /\| Steam \| ✅ готово \| 2 хв \|/);
  assert.match(markdown, /⚠️ не вдалося \(очікувано на серверах\)/);
  assert.match(markdown, /Після злиття одразу на сайті: `data\/external\/game-ratings\.json`/);
  assert.match(markdown, /Лише дата перевірки: `data\/external\/steam\.json`/);
  assert.match(markdown, /https:\/\/gone\.example\/ — HTTP 404; Гра/);
  assert.match(markdown, /npm run sync:local/);
  assert.match(markdown, /- Збірка: ❌/);
  const note = telegramText(run, 'https://github.com/o/r/pull/1');
  assert.match(note, /Змінено файлів: 1 \(на сайт одразу: 1, для черги: 0\)/);
  assert.match(note, /Кандидатів у «не працює»: 1/);
  assert.match(note, /Не вдалося: itch\.io: девлоги/);
  assert.match(note, /Перевірки даних не пройшли/);
  assert.match(note, /pull\/1$/);
});

test('розклад на GitHub: пн і чт, лише data/ у гілці sync/sources, без злиття в main, Telegram із секретів', () => {
  const workflow = file('.github/workflows/sync-sources.yml');
  assert.match(workflow, /cron: '23 6 \* \* 1,4'/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /node scripts\/sync-auto\.mjs --ci --json/);
  assert.match(workflow, /BRANCH: sync\/sources/);
  assert.match(workflow, /git add -- data\n/);
  assert.match(workflow, /gh pr create --base main/);
  assert.doesNotMatch(workflow, /gh pr merge|git push[^\n]*\bmain\b/);
  // Secrets reach only the step that sends, through its environment.
  assert.equal(workflow.match(/secrets\./g).length, 4);
  assert.match(workflow, /SUGGESTIONS_TOKEN: \$\{\{ secrets\.SUGGESTIONS_TOKEN \}\}/);
  assert.match(workflow, /node scripts\/sync-stamp\.mjs/);
  assert.match(workflow, /TELEGRAM_BOT_TOKEN: \$\{\{ secrets\.TELEGRAM_BOT_TOKEN \}\}/);
  // Values of steps go to the scripts through the environment, not into the script text.
  assert.doesNotMatch(workflow, /run: [^\n]*\$\{\{/);
  assert.match(file('package.json'), /"sync:local": "node scripts\/sync-auto\.mjs --local"/);
});

test('час перевірки на сайт: лише з адресою й ключем, час — сайту', async () => {
  const { stampSync } = await import('../scripts/sync-stamp.mjs');
  const calls = [];
  const fetcher = async (url, init) => { calls.push({ url, init }); return Response.json({ checkedAt: '2026-12-15T06:31:00.000Z' }); };
  assert.equal(await stampSync({}, fetcher), null);
  assert.equal(calls.length, 0);
  assert.equal(await stampSync({ SUGGESTIONS_URL: 'https://site.example/', SUGGESTIONS_TOKEN: 't' }, fetcher), '2026-12-15T06:31:00.000Z');
  assert.equal(calls[0].url, 'https://site.example/api/sync-status');
  assert.equal(calls[0].init.headers.authorization, 'Bearer t');
  assert.equal(calls[0].init.body, undefined);
  await assert.rejects(stampSync({ SUGGESTIONS_URL: 'https://site.example', SUGGESTIONS_TOKEN: 't' }, async () => new Response('', { status: 401 })), /SUGGESTIONS_TOKEN/);
});

test('«Долучитися»: час перевірки джерел — зі збірки одразу, новіший від Worker\'а його замінює', () => {
  const page = file('src/pages/edits/index.astro');
  // Shown with the page, not after the script: nothing to break it.
  assert.match(page, /<div class="sync-status" data-sync-status data-checked-at=\{builtCheckedAt\}>\s*<dt>Перевірка джерел<\/dt><dd><time datetime=\{builtCheckedAt\}>\{momentOf\(builtCheckedAt\)\}<\/time><\/dd>/);
  assert.match(page, /fetch\('\/api\/sync-status'/);
  assert.match(page, /latest! <= built\) return;/);
  // A browser that knows Kyiv only as «Europe/Kiev».
  assert.match(page, /for \(const timeZone of \['Europe\/Kyiv', 'Europe\/Kiev'\]\)/);
});

test('«Долучитися»: прийняті повідомлення (твердження, матеріали, нові ігри…) й відхилене — в історії, не в «На перевірці»', () => {
  const page = file('src/pages/edits/index.astro');
  assert.match(page, /const messageKinds = new Set\(\['game', 'new_developer', 'news', 'claim', 'dispute', 'material'\]\);/);
  assert.match(page, /item\.status === 'rejected' \|\| \(item\.status === 'accepted' && messageKinds\.has\(item\.kind \?\? ''\)\)/);
  assert.match(page, /for \(const item of fresh\.filter\(isDecided\)\) \{/);
  assert.match(page, /decision: item\.status === 'rejected' \? 'rejected' : 'accepted'/);
  // An accepted edit still waits for the site's update; an accepted message does not.
  assert.match(page, /\? \{ label: 'Прийнято', tone: 'accepted' \}/);
});
