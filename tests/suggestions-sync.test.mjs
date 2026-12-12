import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { reportDecisions, suggestionDecisions, suggestionSettings, suggestionToQueue, syncSuggestions } from '../scripts/suggestions-sync.mjs';
import { historyEntry } from '../scripts/edit-history.mjs';
import { suggestionFields } from '../worker/suggestions.js';
import { publicPendingEdits } from '../scripts/pending-edits.mjs';
import { historyDetail, pendingRows } from '../src/lib/edit-history.ts';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const game = {
  id: 'game-cradle', title: '', originalTitle: 'Cradle', engine: 'UNIGINE Engine', releaseStatus: 'released',
  localization: { uk: 'available', ru: 'unavailable' }, adultContent: { level: 'erotic', unconfirmed: true }, links: [],
};
const suggestion = (field, value, extra = {}) => ({ id: '7K2MXQ4P', createdAt: '2026-12-11T10:00:00.000Z', gameId: 'game-cradle', changes: { [field]: value }, author: 'Тарас', ...extra });

test('пропозиція стає правкою гри з походженням «community», підписом, номером і коментарем', () => {
  const { edit } = suggestionToQueue(suggestion('releaseStatus', 'cancelled', { comment: 'Закрито', sourceUrl: 'https://store.example/cradle' }), [game]);
  assert.deepEqual([edit.id, edit.origin, edit.kind, edit.recordId, edit.author, edit.ref, edit.comment, edit.sourceUrl],
    ['community:7K2MXQ4P', 'community', 'game', 'game-cradle', 'Тарас', '7K2MXQ4P', 'Закрито', 'https://store.example/cradle']);
  assert.deepEqual(edit.changes, [{ field: 'releaseStatus', before: 'released', after: 'cancelled' }]);
  const uk = suggestionToQueue(suggestion('ukLocalization', 'unavailable'), [game]).edit;
  assert.deepEqual(uk.changes, [{ field: 'localization.uk', before: 'available', after: 'unavailable' }]);
  const adult = suggestionToQueue(suggestion('adultLevel', 'explicit'), [game]).edit;
  assert.deepEqual(adult.changes, [{ field: 'adultContent', before: { level: 'erotic', unconfirmed: true }, after: { level: 'explicit' } }]);
  assert.deepEqual(suggestionToQueue(suggestion('engine', ''), [game]).edit.changes, [{ field: 'engine', before: 'UNIGINE Engine', after: null }]);
  assert.deepEqual(suggestionToQueue(suggestion('titleTranslation', 'Колиска'), [game]).edit.changes, [{ field: 'titleTranslation', after: 'Колиска' }]);
});

test('кілька полів однієї пропозиції — одна правка з усіма змінами; давній формат з одним полем теж читається', () => {
  const { edit } = suggestionToQueue({ ...suggestion('engine', 'Unity'), changes: { engine: 'Unity', releaseStatus: 'cancelled', title: '' } }, [game]);
  assert.deepEqual(edit.changes, [
    { field: 'releaseStatus', before: 'released', after: 'cancelled' },
    { field: 'engine', before: 'UNIGINE Engine', after: 'Unity' },
  ]);
  const legacy = suggestionToQueue({ id: 'AAAAAAAA', createdAt: '2026-12-11T10:00:00.000Z', gameId: 'game-cradle', field: 'engine', value: 'Godot' }, [game]);
  assert.deepEqual(legacy.edit.changes, [{ field: 'engine', before: 'UNIGINE Engine', after: 'Godot' }]);
});

test('без підпису — правка без автора', () => {
  const { edit } = suggestionToQueue({ ...suggestion('engine', 'Unity'), author: undefined }, [game]);
  assert.equal('author' in edit, false);
  assert.equal(historyEntry(edit, { changes: edit.changes, appliedAt: '2026-12-11T12:00:00.000Z' }).author, undefined);
});

test('розробники, дати й російська локалізація стають полями правки; повний реліз задає рік; невідомий розробник — повідомлення', () => {
  const developers = [{ id: 'dev-a', name: 'Студія А' }, { id: 'dev-b', name: 'Студія Б' }];
  const full = { ...game, developerIds: ['dev-a'], year: 2023, dates: { firstKnown: { date: '2022', kind: 'announcement' } } };
  const release = { date: '2025-03-01', kind: 'full_release', sourceUrl: 'https://store.example/game' };
  const { edit } = suggestionToQueue({ ...suggestion('developerIds', ['dev-a', 'dev-b']),
    changes: { developerIds: ['dev-a', 'dev-b'], releaseMilestone: release, firstKnown: '', ruLocalization: 'available' } }, [full], developers);
  assert.deepEqual(Object.fromEntries(edit.changes.map(change => [change.field, change.after])), {
    developerIds: ['dev-a', 'dev-b'], year: 2025, 'dates.firstKnown': undefined, 'dates.releaseMilestone': release, 'localization.ru': 'available',
  });
  const unknown = suggestionToQueue({ ...suggestion('developerIds', ['dev-a', 'dev-gone']) }, [full], developers);
  assert.equal(unknown.edit, undefined);
  assert.match(unknown.message.message, /Розробники: Студія А, dev-gone \(немає в каталозі\)/);
  assert.match(unknown.message.message, /Розробника немає в каталозі/);
  const dated = suggestionToQueue({ ...suggestion('lastActivity', { date: '2025-01', kind: 'devlog', sourceUrl: 'https://dev.example/log' }), gameId: 'game-gone' }, [full], developers);
  assert.match(dated.message.message, /Остання підтверджена активність: 2025-01, Devlog про розробку — https:\/\/dev\.example\/log/);
});

test('пропозиція без змін чи до невідомої гри — повідомлення в черзі, а не правка', () => {
  const same = suggestionToQueue(suggestion('releaseStatus', 'released', { comment: 'Перевірте' }), [game]);
  assert.equal(same.edit, undefined);
  assert.equal(same.message.type, 'correction');
  assert.match(same.message.message, /Підпис: Тарас[\s\S]*Статус релізу: released[\s\S]*вже так[\s\S]*Перевірте/);
  assert.match(suggestionToQueue({ ...suggestion('engine', 'Unity'), gameId: 'game-gone' }, [game]).message.message, /не знайдено/);
});

test('збір: правки в чергу, повідомлення у вхідні, потім позначка «взято»; без налаштувань — вимкнено', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'kkhui-suggestions-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const calls = [];
  const fetcher = async (url, options = {}) => {
    calls.push([url, options.method ?? 'GET', options.headers?.authorization]);
    if (url.endsWith('/api/suggestions')) return Response.json({ suggestions: [suggestion('engine', 'Unreal Engine'), { ...suggestion('releaseStatus', 'released'), id: '8M3NYR5Q' }] });
    return Response.json({ taken: JSON.parse(options.body).ids.length });
  };
  let queued;
  const result = await syncSuggestions({
    settings: { base: 'https://site.example', token: 'secret' }, fetcher, games: [game],
    queue: async edits => { queued = [...edits.values()]; }, inbox: join(dir, 'inbox.json'),
  });
  assert.deepEqual(result, { taken: 2, edits: 1, messages: 1 });
  assert.deepEqual(queued.map(edit => edit.id), ['community:7K2MXQ4P']);
  assert.deepEqual(JSON.parse(await readFile(join(dir, 'inbox.json'), 'utf8')).map(item => item.id), ['8M3NYR5Q']);
  assert.deepEqual(calls, [['https://site.example/api/suggestions', 'GET', 'Bearer secret'], ['https://site.example/api/suggestions/taken', 'POST', 'Bearer secret']]);
  assert.equal(suggestionSettings({}), null);
  assert.deepEqual(suggestionSettings({ SUGGESTIONS_URL: 'https://site.example/', SUGGESTIONS_TOKEN: ' t ' }), { base: 'https://site.example', token: 't' });
  assert.throws(() => suggestionSettings({ SUGGESTIONS_URL: 'http://site.example', SUGGESTIONS_TOKEN: 't' }), /SUGGESTIONS_URL/);
  await assert.rejects(syncSuggestions({ settings: { base: 'https://site.example', token: 'bad' }, fetcher: async () => new Response('', { status: 401 }), games: [game] }), /SUGGESTIONS_TOKEN/);
});

test('рішення модератора передаються сайту: лише нові, а скинуте — назад «на перевірці»', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'kkhui-decisions-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const edits = { entries: {
    'community:7K2MXQ4P': { edit: { origin: 'community', ref: '7K2MXQ4P' }, decision: { verdict: 'accepted' } },
    'community:8M3NYR5Q': { edit: { origin: 'community', ref: '8M3NYR5Q' }, decision: { verdict: 'applying' } },
    'editor:x': { edit: { origin: 'editor' }, decision: { verdict: 'rejected' } },
  } };
  const messages = { decisions: { 'community:9P4QZS6R': { verdict: 'rejected' }, 'steam:1': { verdict: 'accepted' } } };
  assert.deepEqual(suggestionDecisions(edits, messages), { '7K2MXQ4P': 'accepted', '9P4QZS6R': 'rejected' });

  const files = { 'data/review/catalog-edits.json': edits, 'data/review/queue-decisions.json': messages };
  const read = async path => JSON.stringify(files[path]);
  const sent = [];
  const fetcher = async (url, options) => { sent.push([url, options.headers.authorization, JSON.parse(options.body).decisions]); return Response.json({}); };
  const settings = { base: 'https://site.example', token: 'secret' };
  const reported = join(dir, 'reported.json');
  assert.equal(await reportDecisions({ settings, fetcher, read, reported }), 2);
  assert.deepEqual(sent, [['https://site.example/api/suggestions/decided', 'Bearer secret', [{ id: '7K2MXQ4P', status: 'accepted' }, { id: '9P4QZS6R', status: 'rejected' }]]]);
  assert.equal(await reportDecisions({ settings, fetcher, read, reported }), 0, 'вже передане не повторюється');
  delete messages.decisions['community:9P4QZS6R'];
  assert.equal(await reportDecisions({ settings, fetcher, read, reported }), 1);
  assert.deepEqual(sent.at(-1)[2], [{ id: '9P4QZS6R', status: 'taken' }]);
  assert.deepEqual(JSON.parse(await readFile(reported, 'utf8')), { '7K2MXQ4P': 'accepted', '9P4QZS6R': 'taken' });
  await writeFile(reported, '{}');
  await assert.rejects(reportDecisions({ settings, fetcher: async () => new Response('', { status: 500 }), read, reported }), /HTTP 500/);
  assert.deepEqual(JSON.parse(await readFile(reported, 'utf8')), {}, 'невдале передавання не позначено');
  assert.match(file('scripts/editor-panel.mjs'), /await syncSuggestions\(\{ settings \}\);[\s\S]*await reportDecisions\(\{ settings \}\);/);
});

test('сторінка «Правки» підтягує свіжі пропозиції з Worker\'а й шукає свою за номером', () => {
  const page = file('src/pages/edits/index.astro');
  assert.match(page, /fetch\('\/api\/suggestions\/public'/);
  assert.match(page, /<script is:inline type="application\/json" data-live-suggestions/);
  assert.match(page, /data-ref=\{edit\.ref\}/);
  assert.match(page, /data-ref=\{entry\.ref\}/);
  assert.match(page, /new URLSearchParams\(location\.search\)\.get\('ref'\)/);
  assert.doesNotMatch(page, /<script>\s*import/, 'дані історії не потрапляють у скрипт сторінки');
  assert.match(file('src/pages/games/[slug]/suggest.astro'), /href: `\/edits\/\?ref=\$\{encodeURIComponent\(answer\.id\)\}`/);
});

test('публічно: на перевірці — номер без підпису; після прийняття — підпис в історії', () => {
  const { edit } = suggestionToQueue(suggestion('engine', 'Unreal Engine', { comment: 'Приватний коментар' }), [game]);
  const pending = publicPendingEdits([{ id: edit.id, origin: 'catalog_community', status: 'needs_review', edit, observedAt: edit.observedAt }]);
  assert.deepEqual([pending[0].origin, pending[0].ref], ['community', '7K2MXQ4P']);
  assert.doesNotMatch(JSON.stringify(pending), /Тарас|Unreal|Приватний/);
  assert.deepEqual(pendingRows('game', 'game-cradle', pending).map(row => [row.origin, row.detail]), [['Пропозиція відвідувача', '№ 7K2MXQ4P']]);
  const entry = historyEntry(edit, { changes: edit.changes, appliedAt: '2026-12-11T12:00:00.000Z' });
  assert.equal(entry.author, 'Тарас');
  assert.equal(entry.ref, '7K2MXQ4P', 'номер лишається в історії: за ним пропозицію знайде її автор');
  assert.doesNotMatch(JSON.stringify(entry), /Приватний/);
  assert.equal(historyDetail(entry), 'Тарас');
  assert.match(file('src/pages/edits/[id].astro'), /\{entry\.author && <div><dt>Автор пропозиції<\/dt><dd>\{entry\.author\}<\/dd><\/div>\}/);
  assert.match(file('scripts/editor-panel.mjs'), /async function queueItems\(\) \{\s*await takeSuggestions\(\);/);
});

test('сторінка гри веде на форму пропозиції; форма — з Turnstile і без індексації', () => {
  assert.match(file('src/pages/games/[slug]/index.astro'), /suggestHref=\{`\/games\/\$\{game\.slug\}\/suggest\/`\}/);
  const form = file('src/pages/games/[slug]/suggest.astro');
  assert.match(form, /class="cf-turnstile" data-sitekey=\{siteKey\}/);
  assert.match(form, /const turnstileSiteKey = '0x4AAAAAAGrBiC1VJ2BZsdT0';/);
  assert.match(form, /noindex>/);
  assert.match(form, /fetch\('\/api\/suggestions'/);
  assert.match(form, /name="website"/);
  assert.match(form, /import \{ textDiff \} from '\.\.\/\.\.\/\.\.\/\.\.\/scripts\/text-diff\.mjs';/);
  assert.match(form, /<label for="author">Підпис <span>\(необов'язково\)<\/span><\/label>/);
  assert.match(form, /\{group\.fields\.map\(field => \(\s*<div class="field" data-suggest-field=\{field\.key\}/);
  assert.match(form, /<details class="group" data-group=\{group\.key\}>/, 'поля — у згортуваних блоках');
  const grouped = [...form.slice(form.indexOf('const fieldGroups'), form.indexOf('const groups =')).matchAll(/keys: \[([^\]]*)\]/g)]
    .flatMap(([, keys]) => [...keys.matchAll(/'(\w+)'/g)].map(([, key]) => key));
  assert.deepEqual(grouped.toSorted(), Object.keys(suggestionFields).toSorted(), 'кожне поле — рівно в одному блоці');
  assert.doesNotMatch(form, /name="sourceUrl"/, 'джерела — у коментарі, окремого поля немає');
  assert.doesNotMatch(form, /data-field>/, 'немає центрального вибору поля');
  assert.doesNotMatch(form, /name="author"[^>]*required/);
  assert.match(form, /<datalist id="developer-options">/);
  assert.match(form, /data-date-part="sourceUrl"/);
  assert.match(form, /import \{ checkSuggestion \} from '\.\.\/\.\.\/\.\.\/\.\.\/worker\/suggestions\.js';/, 'форма перевіряє тими самими правилами, що й Worker');
});

test('«Скинути рішення» лишає пропозицію відвідувача в черзі (її ніхто не відновить)', () => {
  assert.match(file('scripts/catalog-edits.mjs'), /if \(\["editor", "community"\]\.includes\(edit\.origin\) \|\| edit\.kind === "steamDescription"\) store\.entries\[edit\.id\] = \{edit\};/);
});
