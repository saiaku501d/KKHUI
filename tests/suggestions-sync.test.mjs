import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { suggestionSettings, suggestionToQueue, syncSuggestions } from '../scripts/suggestions-sync.mjs';
import { historyEntry } from '../scripts/edit-history.mjs';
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

test('публічно: на перевірці — номер без підпису; після прийняття — підпис в історії', () => {
  const { edit } = suggestionToQueue(suggestion('engine', 'Unreal Engine', { comment: 'Приватний коментар' }), [game]);
  const pending = publicPendingEdits([{ id: edit.id, origin: 'catalog_community', status: 'needs_review', edit, observedAt: edit.observedAt }]);
  assert.deepEqual([pending[0].origin, pending[0].ref], ['community', '7K2MXQ4P']);
  assert.doesNotMatch(JSON.stringify(pending), /Тарас|Unreal|Приватний/);
  assert.deepEqual(pendingRows('game', 'game-cradle', pending).map(row => [row.origin, row.detail]), [['Пропозиція відвідувача', '№ 7K2MXQ4P']]);
  const entry = historyEntry(edit, { changes: edit.changes, appliedAt: '2026-12-11T12:00:00.000Z' });
  assert.equal(entry.author, 'Тарас');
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
  assert.match(form, /\{fields\.map\(field => \(\s*<div class="field" data-suggest-field=\{field\.key\}/);
  assert.doesNotMatch(form, /data-field>/, 'немає центрального вибору поля');
  assert.doesNotMatch(form, /name="author"[^>]*required/);
});

test('«Скинути рішення» лишає пропозицію відвідувача в черзі (її ніхто не відновить)', () => {
  assert.match(file('scripts/catalog-edits.mjs'), /if \(\["editor", "community"\]\.includes\(edit\.origin\) \|\| edit\.kind === "steamDescription"\) store\.entries\[edit\.id\] = \{edit\};/);
});
