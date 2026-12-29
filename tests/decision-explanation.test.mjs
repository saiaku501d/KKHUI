import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanExplanation, explanationLimit } from '../scripts/decision-explanation.mjs';
import { entriesFromQueue, historyEntry } from '../scripts/edit-history.mjs';
import { reportDecisions, suggestionReasons } from '../scripts/suggestions-sync.mjs';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('пояснення рішення: охайний текст до 500 символів, у записі історії — так, примітка — ні', () => {
  assert.equal(explanationLimit, 500);
  assert.equal(cleanExplanation('  Назву\r\n\r\n  уточнено   за  титрами. \n'), 'Назву\nуточнено за титрами.');
  assert.equal(cleanExplanation(undefined), '');
  const edit = { id: 'community:7K2MXQ4P', kind: 'game', recordId: 'g', origin: 'community', ref: '7K2MXQ4P' };
  const changes = [{ field: 'title', before: 'A', after: 'B' }];
  assert.equal(historyEntry(edit, { changes, appliedAt: '2026-12-29T10:00:00.000Z', explanation: 'Назву уточнено.' }).explanation, 'Назву уточнено.');
  assert.equal(Object.hasOwn(historyEntry(edit, { changes, appliedAt: '2026-12-29T10:00:00.000Z' }), 'explanation'), false);
  const [entry] = entriesFromQueue({ entries: { [edit.id]: { edit, decision: {
    verdict: 'accepted', decidedAt: '2026-12-29T10:00:00.000Z', changes, note: 'для себе', explanation: 'Назву уточнено.' } } } });
  assert.equal(entry.explanation, 'Назву уточнено.');
  assert.doesNotMatch(JSON.stringify(entry), /для себе/);
  assert.match(file('scripts/validate-data.mjs'), /explanation: z\.string\(\)\.trim\(\)\.min\(1\)\.max\(explanationLimit\)\.optional\(\)/);
});

test('пояснення до пропозицій відвідувачів передаються сайту разом із рішенням; старому Worker — знову, коли оновиться', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'kkhui-reasons-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const edits = { entries: {
    'community:7K2MXQ4P': { edit: { origin: 'community', ref: '7K2MXQ4P' }, decision: { verdict: 'accepted', explanation: 'Назву уточнено.', note: 'для себе' } },
    'community:7K2MXQ4P:description': { edit: { origin: 'community', ref: '7K2MXQ4P' }, decision: { verdict: 'rejected', explanation: 'Опис з чужого сайту.' } },
    'community:8M3NYR5Q': { edit: { origin: 'community', ref: '8M3NYR5Q' }, decision: { verdict: 'applying', explanation: 'Ще застосовується.' } },
  } };
  const messages = { decisions: { 'community:9P4QZS6R': { verdict: 'rejected', explanation: 'Дубль № 7K2MXQ4P.' }, 'steam:1': { verdict: 'accepted', explanation: 'x' } } };
  assert.deepEqual(suggestionReasons(edits, messages), { '7K2MXQ4P': 'Назву уточнено.\nОпис з чужого сайту.', '9P4QZS6R': 'Дубль № 7K2MXQ4P.' });

  const files = { 'data/review/catalog-edits.json': edits, 'data/review/queue-decisions.json': messages };
  const read = async path => JSON.stringify(files[path]);
  const settings = { base: 'https://site.example', token: 'secret' };
  const reported = join(dir, 'reported.json');
  const sent = [];
  const worker = reasons => async (url, options) => { sent.push(JSON.parse(options.body).decisions); return Response.json(reasons ? { decided: 1, reasons: true } : { decided: 1 }); };

  // A Worker that does not keep explanations yet: the statuses stay told, the explanations are told again later.
  assert.equal(await reportDecisions({ settings, fetcher: worker(false), read, reported }), 2);
  assert.deepEqual(sent.at(-1), [{ id: '7K2MXQ4P', status: 'accepted', reason: 'Назву уточнено.\nОпис з чужого сайту.' }, { id: '9P4QZS6R', status: 'rejected', reason: 'Дубль № 7K2MXQ4P.' }]);
  assert.deepEqual(JSON.parse(await readFile(reported, 'utf8')), { '7K2MXQ4P': 'accepted', '9P4QZS6R': 'rejected' });
  assert.equal(await reportDecisions({ settings, fetcher: worker(true), read, reported }), 2);
  assert.deepEqual(JSON.parse(await readFile(reported, 'utf8')), {
    '7K2MXQ4P': { status: 'accepted', reason: 'Назву уточнено.\nОпис з чужого сайту.' }, '9P4QZS6R': { status: 'rejected', reason: 'Дубль № 7K2MXQ4P.' } });
  assert.equal(await reportDecisions({ settings, fetcher: worker(true), read, reported }), 0, 'вже передане не повторюється');
  // A changed explanation is told again; a removed one — as a decision without one; a reset — «на перевірці».
  messages.decisions['community:9P4QZS6R'].explanation = 'Дубль.';
  delete edits.entries['community:7K2MXQ4P:description'];
  delete edits.entries['community:7K2MXQ4P'].decision.explanation;
  assert.equal(await reportDecisions({ settings, fetcher: worker(true), read, reported }), 2);
  assert.deepEqual(sent.at(-1), [{ id: '7K2MXQ4P', status: 'accepted' }, { id: '9P4QZS6R', status: 'rejected', reason: 'Дубль.' }]);
  delete messages.decisions['community:9P4QZS6R'];
  assert.equal(await reportDecisions({ settings, fetcher: worker(true), read, reported }), 1);
  assert.deepEqual(sent.at(-1), [{ id: '9P4QZS6R', status: 'taken' }]);
});

test('панель: «Пояснення для сайту» окремо від примітки; сайт показує пояснення в історії й біля пропозицій', () => {
  const panel = file('scripts/editor-panel.mjs');
  assert.match(panel, /<label for="explanation">Пояснення для сайту \(публічне, необов'язково\)<\/label>/);
  assert.match(panel, /\$\{item\.id\.startsWith\("community:"\) \? explanationField\(item\) : ""\}/, 'повідомлення відвідувачів');
  assert.match(panel, /<label for="note">Примітка для себе \(не публікується\)<\/label><textarea id="note" name="note" maxlength="500"><\/textarea>\n      \$\{explanationField\(item\)\}/, 'правки');
  assert.match(panel, /decideCatalogEdit\(item\.edit,action,note,form,action === "reset" \? "" : explanation,\{mine: form\.get\("mine"\) === "1"\}\)/);
  assert.match(panel, /`--explanation=\$\{explanation\}`/);
  assert.match(file('scripts/review-queue.mjs'), /\.\.\.\(explanation \? \{ explanation \} : \{\}\),/);
  assert.match(file('src/components/EditHistory.astro'), /\{row\.explanation && <span class="explanation">Пояснення модератора: \{row\.explanation\}<\/span>\}/);
  assert.match(file('src/pages/edits/[id].astro'), /<h2 id="explanation-title" class="side-title">Пояснення модератора<\/h2>/);
  const edits = file('src/pages/edits/index.astro');
  // On «Долучитися» the explanation is on the edit's own page, not in its row; a row from the Worker (no page yet) keeps it.
  assert.doesNotMatch(edits, /\{entry\.explanation && <span class="explanation">/);
  assert.match(edits, /if \(item\.reason\) li\.append\(make\('span', \{ className: 'explanation', textContent: `Пояснення модератора: \$\{item\.reason\}` \}\)\);/);
});

test('дата подання: записується в історію; «npm run history:import» доповнює нею вже прийняті правки', async () => {
  const { mergeHistory, submittedAtOf } = await import('../scripts/edit-history.mjs');
  const edit = { id: 'community:7K2MXQ4P', kind: 'game', recordId: 'g', origin: 'community', ref: '7K2MXQ4P', observedAt: '2026-12-29T10:03:53.254Z' };
  const changes = [{ field: 'title', before: 'A', after: 'B' }];
  const entry = historyEntry(edit, { changes, appliedAt: '2026-12-29T14:58:26.092Z' });
  assert.equal(entry.submittedAt, '2026-12-29T10:03:53.254Z');
  assert.equal(historyEntry({ ...edit, observedAt: undefined }, { changes, appliedAt: '2026-12-29T14:58:26.092Z' }).submittedAt, undefined);
  assert.equal(historyEntry(edit, { changes, appliedAt: '2026-12-29T10:03:53.254Z' }).submittedAt, undefined, 'той самий час — не повторюється');
  assert.equal(submittedAtOf({ observedAt: 'not a date' }), undefined);
  // An entry already in the history takes the time it was made from the same application read again.
  const { submittedAt, ...old } = entry;
  const merged = mergeHistory([old], [entry]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].submittedAt, submittedAt);
  assert.match(file('scripts/validate-data.mjs'), /submittedAt: z\.iso\.datetime\(\)\.optional\(\),/);
});

test('«прийнято зі змінами» й «це моя правка»: позначка в історії, галочка в панелі, фільтр і статус на сайті', async () => {
  const { adjustedChanges } = await import('../scripts/catalog-edits.mjs');
  const proposed = [{ field: 'title', before: 'A', after: 'B' }];
  assert.equal(adjustedChanges(proposed, [{ field: 'title', before: 'A', after: 'B' }]), false);
  assert.equal(adjustedChanges([{ field: 'title', before: 'A', after: 'C' }], proposed), true);
  assert.equal(adjustedChanges([{ field: 'title', before: 'A', after: 'B', extra: undefined }], proposed), false, 'порожні властивості — не зміна');
  const edit = { id: 'community:7K2MXQ4P', kind: 'game', recordId: 'g', origin: 'community', ref: '7K2MXQ4P' };
  const changes = [{ field: 'title', before: 'A', after: 'C' }];
  const adjusted = historyEntry(edit, { changes, appliedAt: '2026-12-29T10:00:00.000Z', adjusted: true });
  assert.deepEqual([adjusted.origin, adjusted.adjusted], ['community', true]);
  const mine = historyEntry(edit, { changes, appliedAt: '2026-12-29T10:00:00.000Z', mine: true });
  assert.deepEqual([mine.origin, mine.ref, mine.adjusted], ['editor', '7K2MXQ4P', undefined], 'моя правка — редакторська, номер лишається');
  const [fromQueue] = entriesFromQueue({ entries: { [edit.id]: { edit, decision: { verdict: 'accepted', decidedAt: '2026-12-29T10:00:00.000Z', changes, mine: true } } } });
  assert.equal(fromQueue.origin, 'editor');
  // The decision: the editor's own edit is never «changed»; the box only for a visitor's suggestion.
  const core = file('scripts/catalog-edits.mjs');
  assert.match(core, /const own = mine \|\| \(previous\?\.verdict === "applying" && previous\.mine\) \|\| edit\.origin === "editor";/);
  assert.match(core, /const adjusted = !own && adjustedChanges\(proposed, edit\.changes\);/);
  const panel = file('scripts/editor-panel.mjs');
  assert.match(panel, /\$\{edit\.origin === "community" \? `<label class="check"><input type="checkbox" name="mine" value="1"> Це моя правка/);
  assert.match(panel, /\{mine: form\.get\("mine"\) === "1"\}/);
  assert.match(file('scripts/review-queue.mjs'), /const mine = args\.includes\("--mine"\);/);
  const edits = file('src/pages/edits/index.astro');
  assert.match(edits, /\{ value: 'adjusted', label: 'Прийнято зі змінами', count: applied\.filter\(entry => entry\.adjusted\)\.length \}/);
  assert.match(edits, /const decisionOf = \(item: Decided\) => item\.rejected \? 'rejected' : item\.entry\.adjusted \? 'adjusted' : 'accepted';/);
  assert.match(file('src/pages/edits/[id].astro'), /const status = rejected \? 'rejected' : entry\?\.adjusted \? 'adjusted' : 'applied';/);
  assert.match(file('scripts/validate-data.mjs'), /adjusted: z\.literal\(true\)\.optional\(\),/);
});

test('пропозиції, надіслані редактором через публічну форму, — редакторські; відвідувача лише одна', () => {
  const history = JSON.parse(file('src/data/edit-history.json'));
  assert.deepEqual(history.filter(entry => entry.origin === 'community').map(entry => entry.ref).sort(), ['AN7SSVCM']);
  assert.equal(history.filter(entry => entry.origin === 'editor' && entry.ref).length, 12);
});
