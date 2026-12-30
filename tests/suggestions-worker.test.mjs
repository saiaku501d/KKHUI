import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker, { handleApi, publicDays, suggestionRateLimits } from '../worker/index.js';
import { checkSuggestion, suggestionFields, suggestionNumber } from '../worker/suggestions.js';

/** Cloudflare D1's API over SQLite in memory: the Worker's own SQL runs as it is. */
function d1() {
  const db = new DatabaseSync(':memory:');
  const statement = (sql, params = []) => ({
    bind: (...values) => statement(sql, values),
    run: async () => { db.prepare(sql).run(...params); return { success: true }; },
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    exec: () => /^\s*(select|insert[\s\S]*returning)/i.test(sql) ? { results: db.prepare(sql).all(...params) } : (db.prepare(sql).run(...params), { results: [] }),
  });
  return { db, prepare: sql => statement(sql), batch: async statements => statements.map(item => item.exec()) };
}

const env = (extra = {}) => ({ SUGGESTIONS: d1(), TURNSTILE_SECRET: 'turnstile-secret', SUGGESTIONS_TOKEN: 'moderator-token', ...extra });
const site = 'https://khtyva-ihroteka.example.workers.dev';
const passing = async () => Response.json({ success: true });
const failing = async () => Response.json({ success: false });
const post = (body, headers = {}) => new Request(`${site}/api/suggestions`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.7', ...headers }, body: JSON.stringify(body),
});
const good = { gameId: 'game-cradle', changes: { engine: '  Unreal   Engine ', releaseStatus: 'cancelled' }, sourceUrl: 'https://store.example/cradle', comment: 'Видно в титрах', author: 'Тарас', turnstileToken: 'ok' };
const call = (request, environment, options = {}) => handleApi(request, environment, new URL(request.url), { fetcher: passing, ...options });

test('перевірка пропозиції: кілька полів одразу, лише відомі, значення зі списку, джерело https; підпис необов\'язковий', () => {
  assert.deepEqual(checkSuggestion(good).suggestion,
    { gameId: 'game-cradle', changes: { engine: 'Unreal Engine', releaseStatus: 'cancelled' }, sourceUrl: 'https://store.example/cradle', comment: 'Видно в титрах', author: 'Тарас' });
  assert.match(checkSuggestion({ ...good, changes: {} }).error, /хоча б одне поле/);
  assert.match(checkSuggestion({ ...good, changes: undefined }).error, /хоча б одне поле/);
  assert.match(checkSuggestion({ ...good, changes: { covers: 'x' } }).error, /не можна/);
  assert.match(checkSuggestion({ ...good, changes: { releaseStatus: 'not_collected' } }).error, /Статус релізу: оберіть/);
  assert.match(checkSuggestion({ ...good, changes: { originalTitle: '' } }).error, /Оригінальна назва: вкажіть/);
  assert.match(checkSuggestion({ ...good, changes: { engine: 5 } }).error, /Неправильне значення/);
  assert.equal(checkSuggestion({ ...good, changes: { title: '' } }).suggestion.changes.title, '', 'українську назву можна запропонувати прибрати');
  assert.equal(checkSuggestion({ ...good, author: '  ' }).suggestion.author, undefined, 'підпис необов\'язковий');
  assert.match(checkSuggestion({ ...good, author: 'https://spam.example' }).error, /без посилань/);
  assert.match(checkSuggestion({ ...good, sourceUrl: 'javascript:alert(1)' }).error, /https/);
  assert.match(checkSuggestion({ ...good, gameId: '../x' }).error, /Невідома гра/);
  assert.deepEqual(Object.keys(suggestionFields), ['title', 'originalTitle', 'titleTranslation', 'developerIds', 'engine', 'engineVersion', 'releaseStatus',
    'ukLocalization', 'ruLocalization', 'adultLevel', 'firstKnown', 'lastActivity', 'releaseMilestone', 'links', 'catalogDescription', 'sourceDescriptions']);
  assert.match(suggestionNumber(), /^[2-9A-HJ-NP-Z]{8}$/);
});

test('перевірка пропозиції: розробники за ID, дати з тим, що відбулося, і джерелом, російська локалізація', () => {
  const date = { date: ' 2024-05 ', kind: 'announcement', sourceUrl: 'https://store.example/game' };
  const changes = { developerIds: ['dev-a', 'dev-b'], firstKnown: date, releaseMilestone: '', ruLocalization: 'unavailable' };
  assert.deepEqual(checkSuggestion({ ...good, changes }).suggestion.changes,
    { ...changes, firstKnown: { ...date, date: '2024-05' } }, 'порожня дата — прибрати її');
  const error = extra => checkSuggestion({ ...good, changes: extra }).error;
  assert.match(error({ developerIds: [] }), /хоча б одного/);
  assert.match(error({ developerIds: ['dev-a', 'dev-a'] }), /різних/);
  assert.match(error({ developerIds: Array.from({ length: 11 }, (_, i) => `dev-${i}`) }), /до 10/);
  assert.match(error({ developerIds: ['../x'] }), /Неправильне значення/);
  assert.match(error({ developerIds: 'dev-a' }), /Неправильне значення/);
  assert.match(error({ firstKnown: { ...date, date: '2024-02-30' } }), /Перші відомості: дата/);
  assert.match(error({ firstKnown: { ...date, kind: 'full_release' } }), /оберіть, що саме відбулося/, 'вид події — лише свого рядка');
  assert.match(error({ lastActivity: { date: '2025', kind: 'devlog' } }), /потрібне джерело/);
  assert.match(error({ lastActivity: { date: '2025', kind: 'devlog', sourceUrl: 'http://dev.example' } }), /https/, 'джерела дат — лише https, як у каталозі');
  assert.match(error({ releaseMilestone: ['2025'] }), /Неправильне значення/);
  assert.match(error({ ruLocalization: 'not_collected' }), /Російська локалізація: оберіть/);
});

test('перевірка посилань: нові — лише за правилами посилань каталогу, наявні — позначка «не працює» чи «знову працює»', () => {
  const links = value => checkSuggestion({ ...good, changes: { links: value } });
  assert.deepEqual(links({ added: [{ url: ' https://dev.itch.io/game ', distribution: true }, { url: 'https://patreon.com/dev', distribution: 'yes' }],
    marked: [{ id: 'link-1', inactive: { since: '2026-11', note: ' Акаунт   видалено ' } }, { id: 'link-2', inactive: null }] }).suggestion.changes.links, {
    added: [{ url: 'https://dev.itch.io/game', distribution: true }, { url: 'https://patreon.com/dev', distribution: false }],
    marked: [{ id: 'link-1', inactive: { since: '2026-11', note: 'Акаунт видалено' } }, { id: 'link-2', inactive: null }],
  });
  for (const url of ['https://mega.nz/file/x', 'https://f95zone.to/threads/game.1/', 'https://game.ru/', 'https://x.torrent.example/', 'http://dev.example/', 'javascript:alert(1)'])
    assert.ok(links({ added: [{ url }] }).error, url);
  assert.match(links({}).error, /додайте посилання, позначте, підпишіть чи приберіть наявне/);
  assert.match(links({ added: Array.from({ length: 6 }, (_, i) => ({ url: `https://dev${i}.example/` })) }).error, /до 5 нових/);
  assert.match(links({ added: [{ url: 'https://dev.example/' }, { url: 'https://dev.example/' }] }).error, /уже є серед нових/);
  assert.match(links({ marked: [{ id: 'link-1', inactive: { since: 'грудень' } }] }).error, /з якого часу/);
  assert.match(links({ marked: [{ id: '../x', inactive: null }] }).error, /Неправильне значення/);
  assert.match(links({ marked: [{ id: 'a', inactive: null }, { id: 'a', inactive: null }] }).error, /Неправильне значення/);
});

test('перевірка описів: опис каталогу — українською, описи з джерел — не російською, розміри', () => {
  const check = changes => checkSuggestion({ ...good, changes });
  assert.equal(check({ catalogDescription: 'Перший абзац.  \r\n\r\n\r\n\r\nДругий абзац про гру й її світ.' }).suggestion.changes.catalogDescription,
    'Перший абзац.\n\nДругий абзац про гру й її світ.', 'рядки — як у каталозі, не більше одного порожнього');
  assert.match(check({ catalogDescription: 'A quest about a mechanical girl.' }).error, /лише українською/);
  assert.match(check({ catalogDescription: '   ' }).error, /напишіть текст/);
  assert.match(check({ catalogDescription: 'Гра. '.repeat(1700) }).error, /не довше 8000/);
  assert.deepEqual(check({ sourceDescriptions: [{ linkId: 'link-1', text: ' A quest. ' }, { linkId: 'link-2', text: 'Квест.' }] }).suggestion.changes.sourceDescriptions,
    [{ linkId: 'link-1', text: 'A quest.' }, { linkId: 'link-2', text: 'Квест.' }]);
  assert.match(check({ sourceDescriptions: [{ linkId: 'link-1', text: 'Это квест про ёжика, который ищет друзей.' }] }).error, /російськомовні тексти не додаються/);
  assert.match(check({ sourceDescriptions: [] }).error, /від 1 до 3/);
  assert.match(check({ sourceDescriptions: [1, 2, 3, 4].map(i => ({ linkId: `l${i}`, text: 'x' })) }).error, /від 1 до 3/);
  assert.match(check({ sourceDescriptions: [{ linkId: 'a', text: 'x' }, { linkId: 'a', text: 'y' }] }).error, /Неправильне значення/);
});

test('API: пропозиція з описами вміщується (до 48 000 символів), більша — 413', async () => {
  const environment = env();
  const long = 'Гра про пригоди. '.repeat(460);
  const ok = await call(post({ ...good, changes: { catalogDescription: long, sourceDescriptions: [{ linkId: 'l1', text: long }, { linkId: 'l2', text: long }] } }), environment);
  assert.equal(ok.status, 201);
  assert.equal((await call(post({ ...good, comment: 'x'.repeat(50000) }), environment)).status, 413);
});

test('нова гра: адреса за правилами посилань, підтвердження, що розробник з України, обов\'язкове; публічно — лише платформа', async () => {
  const game = { kind: 'game', url: ' https://store.steampowered.com/app/123456/New/ ', proof: 'Країна в профілі Steam: Україна', comment: 'Вийшла вчора', author: 'Тарас' };
  assert.deepEqual(checkSuggestion(game).suggestion,
    { kind: 'game', url: 'https://store.steampowered.com/app/123456/New/', proof: 'Країна в профілі Steam: Україна', comment: 'Вийшла вчора', author: 'Тарас' });
  assert.match(checkSuggestion({ ...game, proof: '' }).error, /підтвердження, що розробник з України/);
  assert.match(checkSuggestion({ ...game, url: 'https://mega.nz/file/x' }).error, /Адреса гри: Файлообмінники/);
  assert.match(checkSuggestion({ ...game, url: 'https://f95zone.to/threads/x.1/' }).error, /Адреса гри/);
  assert.match(checkSuggestion({ ...game, proof: 'x'.repeat(1001) }).error, /не довше 1000/);
  const environment = env();
  const { id } = await (await call(post({ ...game, turnstileToken: 'ok' }), environment)).json();
  const listed = (await (await call(new Request(`${site}/api/suggestions/public`), environment)).json()).suggestions;
  assert.deepEqual(listed.map(item => ({ ...item, createdAt: undefined })), [{ ref: id, kind: 'game', platform: 'steam', fields: [], status: 'new', createdAt: undefined }]);
  assert.doesNotMatch(JSON.stringify(listed), /123456|Україна|вчора|Тарас/, 'ні адреси, ні підтвердження, ні підпису');
  const { suggestionNote } = await import('../worker/telegram.js');
  assert.equal(suggestionNote({ id, suggestion: checkSuggestion(game).suggestion, origin: site }), `Нова гра ${id}: Steam\nПідпис: Тарас\nЄ коментар\n${site}/edits/?ref=${id}`);
});

test('правка розробника: назва, країна, тип, посилання, опис і описи з джерел; воєнний контекст і аватар — ні', async () => {
  const { developerSuggestionFields } = await import('../worker/suggestions.js');
  assert.deepEqual(Object.keys(developerSuggestionFields), ['name', 'aliases', 'country', 'type', 'links', 'about', 'sourceDescriptions']);
  const input = { kind: 'developer', developerId: 'Voytsik-003', changes: { country: 'Україна', type: 'studio', about: 'Студія з Києва.' }, author: 'Тарас' };
  assert.deepEqual(checkSuggestion(input).suggestion, { kind: 'developer', developerId: 'Voytsik-003', changes: input.changes, author: 'Тарас' });
  const error = changes => checkSuggestion({ ...input, changes }).error;
  assert.match(error({ war: 'military' }), /не можна/);
  assert.match(error({ avatar: '/avatars/x.png' }), /не можна/);
  assert.match(error({ type: 'unknown' }), /Тип: оберіть/);
  assert.match(error({ name: '' }), /Назва: вкажіть/);
  assert.match(error({ about: 'An indie studio.' }), /лише українською/);
  assert.match(error({ about: 'Студія. '.repeat(700) }), /не довше 5000/);
  assert.match(checkSuggestion({ ...input, developerId: '../x' }).error, /Невідомий розробник/);
  const environment = env();
  const { id } = await (await call(post({ ...input, subjectTitle: 'Voytsik', turnstileToken: 'ok' }), environment)).json();
  const [listed] = (await (await call(new Request(`${site}/api/suggestions/public`), environment)).json()).suggestions;
  assert.deepEqual({ ...listed, createdAt: undefined }, { ref: id, kind: 'developer', developerId: 'Voytsik-003', fields: ['country', 'type', 'about'], status: 'new', createdAt: undefined });
  const { suggestionNote } = await import('../worker/telegram.js');
  assert.equal(suggestionNote({ id, suggestion: checkSuggestion(input).suggestion, title: 'Voytsik', origin: site }),
    `Нова пропозиція ${id}\nРозробник: Voytsik (Voytsik-003)\nПоля: Країна, Тип, Опис каталогу\nПідпис: Тарас\n${site}/edits/?ref=${id}`);
});

test('новина: гра й допис Telegram-каналу; публічно — лише гра; у Telegram — «Нова новина»', async () => {
  const input = { kind: 'news', gameId: 'game-cradle', url: 'https://t.me/s/DevChannel/497/', comment: 'Реліз', author: 'Тарас' };
  assert.deepEqual(checkSuggestion(input).suggestion, { kind: 'news', gameId: 'game-cradle', url: 'https://t.me/DevChannel/497', comment: 'Реліз', author: 'Тарас' });
  for (const url of ['https://t.me/DevChannel', 'https://example.org/DevChannel/497', 'http://t.me/DevChannel/497', 'https://t.me/joinchat/abc'])
    assert.match(checkSuggestion({ ...input, url }).error, /https:\/\/t\.me\/канал\/123/, url);
  assert.match(checkSuggestion({ ...input, gameId: '../x' }).error, /Невідома гра/);
  const environment = env();
  const { id } = await (await call(post({ ...input, subjectTitle: 'Cradle', turnstileToken: 'ok' }), environment)).json();
  const [listed] = (await (await call(new Request(`${site}/api/suggestions/public`), environment)).json()).suggestions;
  assert.deepEqual({ ...listed, createdAt: undefined }, { ref: id, kind: 'news', gameId: 'game-cradle', fields: [], status: 'new', createdAt: undefined });
  assert.doesNotMatch(JSON.stringify(listed), /DevChannel/);
  const { suggestionNote } = await import('../worker/telegram.js');
  assert.equal(suggestionNote({ id, suggestion: checkSuggestion(input).suggestion, title: 'Cradle', origin: site }),
    `Нова новина ${id}: Cradle (game-cradle)\nПідпис: Тарас\nЄ коментар\n${site}/edits/?ref=${id}`);
});

test('твердження й оскарження: одне джерело, опис, дата; автоматичних тверджень відвідувач не додає; публічно — лише що є', async () => {
  const claim = { kind: 'claim', subjectKind: 'developer', subjectId: 'Voytsik-003', reason: 'anti_ukrainian_stance', sourceUrl: 'https://f95zone.to/threads/x.1/post-2',
    description: 'Розробник написав у своїй темі…', observedOn: '2026-12-01', author: 'Тарас' };
  assert.deepEqual(checkSuggestion(claim).suggestion, { ...claim }, 'критичне — з одним джерелом, як усе інше; допис на форумі — можна');
  const error = extra => checkSuggestion({ ...claim, ...extra }).error;
  assert.match(error({ reason: 'ru_region_available' }), /Оберіть твердження/);
  assert.match(error({ reason: 'curator_negative' }), /Оберіть твердження/);
  assert.match(error({ sourceUrl: '' }), /Джерело/);
  assert.match(error({ sourceUrl: 'https://vk.ru/x' }), /Російські/);
  assert.match(error({ description: 'Погано' }), /Опишіть/);
  assert.match(error({ observedOn: '2999-01-01' }), /не пізніше сьогодні/);
  assert.match(error({ subjectKind: 'studio' }), /Невідомий запис/);
  const dispute = { kind: 'dispute', subjectKind: 'game', subjectId: 'game-cradle', reason: 'ru_localization', statement: 'Російська  локалізація після 24.02',
    text: 'Російську прибрали в оновленні 1.2.' };
  assert.deepEqual(checkSuggestion(dispute).suggestion, { ...dispute, statement: 'Російська локалізація після 24.02' }, 'оскаржити можна й автоматичне');
  assert.match(checkSuggestion({ ...dispute, text: 'Ні' }).error, /Поясніть/);
  const environment = env();
  for (const input of [claim, dispute]) await call(post({ ...input, turnstileToken: 'ok' }), environment);
  const listed = (await (await call(new Request(`${site}/api/suggestions/public`), environment)).json()).suggestions;
  assert.deepEqual(listed.map(item => [item.kind, item.subjectKind, item.subjectId, item.fields]).toSorted(),
    [['claim', 'developer', 'Voytsik-003', []], ['dispute', 'game', 'game-cradle', []]]);
  assert.doesNotMatch(JSON.stringify(listed), /anti_ukrainian|f95zone|Розробник написав|прибрали|Тарас/, 'ні типу, ні тексту, ні джерела');
  const { suggestionNote } = await import('../worker/telegram.js');
  assert.match(suggestionNote({ id: 'X', suggestion: checkSuggestion(claim).suggestion, title: 'Voytsik', origin: site }), /^Нове твердження X: Voytsik\n/);
  assert.match(suggestionNote({ id: 'X', suggestion: checkSuggestion(dispute).suggestion, title: 'Cradle', origin: site }), /^Оскарження твердження X: Cradle\n/);
});

test('автоматичні твердження у Worker\'і — ті самі, що позначені «перевірений факт» у редакторі тверджень', async () => {
  const { automaticClaimReasons } = await import('../worker/suggestions.js');
  const { standardRules } = await import('../scripts/warning-claims-core.mjs');
  assert.deepEqual([...automaticClaimReasons].sort(), Object.entries(standardRules).filter(([, rule]) => rule.verifiedFact).map(([id]) => id).sort());
});

test('псевдоніми й опис з нового посилання тієї самої пропозиції', () => {
  const base = { kind: 'developer', developerId: 'Voytsik-003' };
  const aliases = changes => checkSuggestion({ ...base, changes: { aliases: changes } });
  assert.deepEqual(aliases({ added: [{ name: ' Ze  gamez ', sourceUrl: 'https://www.patreon.com/cw/zegamez' }], removed: ['Old'] }).suggestion.changes.aliases,
    { added: [{ name: 'Ze gamez', sourceUrl: 'https://www.patreon.com/cw/zegamez' }], removed: ['Old'] });
  assert.match(aliases({ added: [{ name: 'X' }], removed: [] }).error, /потрібна сторінка, де видно це ім'я/);
  assert.match(aliases({ added: [{ name: 'https://spam.example', sourceUrl: 'https://x.example' }], removed: [] }).error, /без посилань/);
  assert.match(aliases({ added: [], removed: [] }).error, /хоча б одне/);
  const patreon = 'https://www.patreon.com/cw/dev';
  const changes = { links: { added: [{ url: patreon }] }, sourceDescriptions: [{ url: patreon, text: 'About the studio.' }] };
  assert.deepEqual(checkSuggestion({ ...base, changes }).suggestion.changes.sourceDescriptions, [{ url: patreon, text: 'About the studio.' }]);
  assert.match(checkSuggestion({ ...base, changes: { sourceDescriptions: changes.sourceDescriptions } }).error, /додайте його в блоці «Посилання»/);
  assert.equal(checkSuggestion({ gameId: 'game-cradle', changes }).error, undefined, 'для гри так само');
});

test('матеріал: запис і адреса за правилами матеріалів; публічно — лише що є', async () => {
  const material = { kind: 'material', subjectKind: 'game', subjectId: 'game-cradle', url: 'https://www.youtube.com/watch?v=abcdefghijk', comment: 'Огляд', author: 'Тарас' };
  assert.deepEqual(checkSuggestion(material).suggestion, material);
  assert.equal(checkSuggestion({ ...material, url: 'https://f95zone.to/threads/fanart.1/' }).error, undefined, 'тема без завантажень — ресурс, перевіряє модератор');
  for (const url of ['https://mega.nz/x', 'https://game.ru/review', 'https://x.torrent.example/', 'http://blog.example/review'])
    assert.ok(checkSuggestion({ ...material, url }).error, url);
  assert.match(checkSuggestion({ ...material, subjectKind: 'studio' }).error, /Невідомий запис/);
  const environment = env();
  const { id } = await (await call(post({ ...material, subjectTitle: 'Cradle', turnstileToken: 'ok' }), environment)).json();
  const [listed] = (await (await call(new Request(`${site}/api/suggestions/public`), environment)).json()).suggestions;
  assert.deepEqual({ ...listed, createdAt: undefined }, { ref: id, kind: 'material', subjectKind: 'game', subjectId: 'game-cradle', fields: [], status: 'new', createdAt: undefined });
  const { suggestionNote } = await import('../worker/telegram.js');
  assert.match(suggestionNote({ id, suggestion: material, title: 'Cradle', origin: site }), new RegExp(`^Новий матеріал ${id}: Cradle\\n`));
});

test('новий розробник: назва, сторінка й підтвердження, що з України; публічно — лише майданчик', async () => {
  const input = { kind: 'new_developer', name: ' Нова  Студія ', url: 'https://newstudio.itch.io', proof: 'Країна в профілі — Україна', author: 'Тарас' };
  assert.deepEqual(checkSuggestion(input).suggestion, { ...input, name: 'Нова Студія' });
  assert.equal(checkSuggestion({ ...input, url: 'https://f95zone.to/members/newstudio.1/' }).error, undefined, 'профіль на форумі — сторінка розробника');
  assert.match(checkSuggestion({ ...input, proof: '' }).error, /підтвердження, що розробник з України/);
  assert.match(checkSuggestion({ ...input, name: '' }).error, /Назва розробника/);
  assert.match(checkSuggestion({ ...input, url: 'https://mega.nz/x' }).error, /Сторінка розробника/);
  const environment = env();
  const { id } = await (await call(post({ ...input, turnstileToken: 'ok' }), environment)).json();
  const [listed] = (await (await call(new Request(`${site}/api/suggestions/public`), environment)).json()).suggestions;
  assert.deepEqual({ ...listed, createdAt: undefined }, { ref: id, kind: 'new_developer', platform: 'itch', fields: [], status: 'new', createdAt: undefined });
  assert.doesNotMatch(JSON.stringify(listed), /Студія|newstudio|Україна|Тарас/);
  const { suggestionNote } = await import('../worker/telegram.js');
  assert.match(suggestionNote({ id, suggestion: checkSuggestion(input).suggestion, origin: site }), new RegExp(`^Новий розробник ${id}: Нова Студія \\(itch\\.io\\)\\n`));
});

test('посилання: нове може бути одразу «вже не працює»; помилкове наявне можна прибрати', () => {
  const links = value => checkSuggestion({ gameId: 'game-cradle', changes: { links: value } });
  assert.deepEqual(links({ added: [{ url: 'https://www.virtualgirlfriend.uk/', inactive: { since: '2025', note: ' Сайт  закрито ' } }] }).suggestion.changes.links,
    { added: [{ url: 'https://www.virtualgirlfriend.uk/', distribution: false, inactive: { since: '2025', note: 'Сайт закрито' } }], marked: [] });
  assert.match(links({ added: [{ url: 'https://x.example/', inactive: { since: 'колись' } }] }).error, /з якого часу/);
  assert.deepEqual(links({ removed: ['link-1'] }).suggestion.changes.links, { added: [], marked: [], removed: ['link-1'] });
  assert.match(links({ marked: [{ id: 'link-1', inactive: null }], removed: ['link-1'] }).error, /Неправильне значення/, 'або позначити, або прибрати');
  assert.match(links({ removed: ['../x'] }).error, /Неправильне значення/);
});

test('підписи посилань: нове — з власним підписом, наявне — перейменувати; без адрес і не порожній', () => {
  const links = value => checkSuggestion({ gameId: 'game-cradle', changes: { links: value } });
  assert.deepEqual(links({ added: [{ url: 'https://discord.gg/abc', label: ' Discord ·  сервер ' }], relabeled: [{ id: 'link-1', label: 'Discord · профіль' }] }).suggestion.changes.links,
    { added: [{ url: 'https://discord.gg/abc', distribution: false, label: 'Discord · сервер' }], marked: [], relabeled: [{ id: 'link-1', label: 'Discord · профіль' }] });
  assert.match(links({ relabeled: [{ id: 'link-1', label: ' ' }] }).error, /не може бути порожнім/);
  assert.match(links({ relabeled: [{ id: 'link-1', label: 'www.spam.example' }] }).error, /без адрес/);
  assert.match(links({ relabeled: [{ id: 'link-1', label: 'X' }], removed: ['link-1'] }).error, /Неправильне значення/, 'прибране не перейменовують');
});

test('API: пропозиція зберігається з номером; IP не зберігається; модератор забирає й позначає взятими', async () => {
  const environment = env();
  const created = await call(post(good), environment, { now: new Date('2026-12-11T10:00:00Z') });
  assert.equal(created.status, 201);
  const { id } = await created.json();
  assert.match(id, /^[0-9A-Z]{8}$/);
  const stored = environment.SUGGESTIONS.db.prepare('SELECT * FROM suggestions').all();
  assert.equal(stored.length, 1);
  assert.doesNotMatch(JSON.stringify(stored), /203\.0\.113\.7|turnstile/, 'ні IP, ні токена перевірки в базі');
  assert.doesNotMatch(JSON.stringify(environment.SUGGESTIONS.db.prepare('SELECT * FROM rate_limits').all()), /203\.0\.113\.7/);

  const unauthorised = await call(new Request(`${site}/api/suggestions`), environment);
  assert.equal(unauthorised.status, 401);
  const auth = { authorization: 'Bearer moderator-token' };
  const list = await (await call(new Request(`${site}/api/suggestions`, { headers: auth }), environment)).json();
  assert.deepEqual(list.suggestions, [{ id, createdAt: '2026-12-11T10:00:00.000Z', ...checkSuggestion(good).suggestion }]);
  const taken = await call(new Request(`${site}/api/suggestions/taken`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ ids: [id] }) }), environment);
  assert.deepEqual(await taken.json(), { taken: 1 });
  assert.deepEqual((await (await call(new Request(`${site}/api/suggestions`, { headers: auth }), environment)).json()).suggestions, []);
});

test('API: публічний перелік — номер, гра, назви полів і стан, без значень і підпису; модератор передає рішення', async () => {
  const environment = env();
  const at = date => ({ now: new Date(date) });
  const old = (await (await call(post(good), environment, at('2026-10-01T10:00:00Z'))).json()).id;
  const first = (await (await call(post(good), environment, at('2026-12-11T10:00:00Z'))).json()).id;
  const second = (await (await call(post({ ...good, changes: { title: 'Колиска' } }), environment, at('2026-12-11T11:00:00Z'))).json()).id;
  const publicList = async () => {
    const response = await call(new Request(`${site}/api/suggestions/public`), environment, at('2026-12-11T12:00:00Z'));
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control'), /public, max-age=30/);
    return (await response.json()).suggestions;
  };
  const listed = await publicList();
  assert.deepEqual(listed, [
    { ref: second, gameId: 'game-cradle', fields: ['title'], status: 'new', createdAt: '2026-12-11T11:00:00.000Z' },
    { ref: first, gameId: 'game-cradle', fields: ['engine', 'releaseStatus'], status: 'new', createdAt: '2026-12-11T10:00:00.000Z' },
  ], `старші за ${publicDays} днів не показано`);
  assert.ok(!listed.some(item => item.ref === old));
  assert.doesNotMatch(JSON.stringify(listed), /Тарас|Unreal|титрах|store\.example|Колиска/);

  const auth = { authorization: 'Bearer moderator-token', 'content-type': 'application/json' };
  const decide = (decisions, headers = auth) => call(new Request(`${site}/api/suggestions/decided`, { method: 'POST', headers, body: JSON.stringify({ decisions }) }), environment);
  assert.equal((await decide([{ id: first, status: 'accepted' }], { 'content-type': 'application/json' })).status, 401);
  assert.equal((await decide([{ id: first, status: 'new' }])).status, 400);
  assert.equal((await decide([{ id: 'bad', status: 'accepted' }])).status, 400);
  // Not taken yet: a decision does not skip the moderator's pull.
  await decide([{ id: first, status: 'accepted' }]);
  assert.equal((await publicList()).find(item => item.ref === first).status, 'new');
  await call(new Request(`${site}/api/suggestions/taken`, { method: 'POST', headers: auth, body: JSON.stringify({ ids: [first, second] }) }), environment);
  assert.deepEqual(await (await decide([{ id: first, status: 'accepted' }, { id: second, status: 'rejected', reason: '  Назва вже\r\nє   в каталозі. ' }])).json(),
    { decided: 2, reasons: true });
  assert.deepEqual((await publicList()).map(item => item.status), ['rejected', 'accepted']);
  // The moderator's public explanation of a decision: with the decision, tidied; none for the other.
  assert.deepEqual((await publicList()).map(item => item.reason), ['Назва вже\nє в каталозі.', undefined]);
  assert.equal((await decide([{ id: first, status: 'accepted', reason: 'x'.repeat(501) }])).status, 400);
  assert.equal((await decide([{ id: first, status: 'accepted', reason: 5 }])).status, 400);
  await decide([{ id: second, status: 'taken' }]);
  assert.equal((await publicList())[0].status, 'taken', 'скинуте рішення — знову на перевірці');
  assert.equal((await publicList())[0].reason, undefined, '…і без пояснення');
  await decide([{ id: second, status: 'rejected', reason: 'Дубль' }]);
  await decide([{ id: second, status: 'rejected' }]);
  assert.equal((await publicList())[0].reason, undefined, 'рішення без пояснення прибирає старе');
});

test('API: Turnstile, пастка для ботів, обмеження частоти, помилки форми й відсутні налаштування', async () => {
  const environment = env();
  const refused = await call(post(good), environment, { fetcher: async () => Response.json({ success: false, 'error-codes': ['invalid-input-secret'] }) });
  assert.equal(refused.status, 403);
  assert.match((await refused.json()).error, /код: invalid-input-secret/, 'код Cloudflare допомагає знайти хибне налаштування');
  assert.equal((await call(post(good), environment, { fetcher: failing })).status, 403);
  const bot = await call(post({ ...good, website: 'http://spam' }), environment);
  assert.equal(bot.status, 201, 'бот бачить звичайну відповідь…');
  assert.equal(environment.SUGGESTIONS.db.prepare("SELECT name FROM sqlite_master WHERE name = 'suggestions'").all().length, 0, '…але нічого не збережено');
  const invalid = await call(post({ ...good, changes: { covers: 'x' } }), environment);
  assert.equal(invalid.status, 400);
  assert.match((await invalid.json()).error, /не можна/);
  const now = new Date('2026-12-11T10:00:00Z');
  for (let i = 0; i < suggestionRateLimits.hour; i++) assert.equal((await call(post(good), environment, { now })).status, 201);
  assert.equal((await call(post(good), environment, { now })).status, 429);
  assert.equal((await call(post(good, { 'cf-connecting-ip': '198.51.100.1' }), environment, { now })).status, 201, 'інший відвідувач — свій ліміт');
  assert.equal((await call(post(good), { SUGGESTIONS: d1() })).status, 503, 'без секретів — тимчасово недоступно');
  assert.equal((await call(post(good), {})).status, 503);
  const wrongType = new Request(`${site}/api/suggestions`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
  assert.equal((await call(wrongType, environment)).status, 415);
});

test('Worker: /api/ через код, сторінки — статичні; налаштування D1 у wrangler.jsonc', async () => {
  const response = await worker.fetch(new Request(`${site}/api/unknown`), env());
  assert.equal(response.status, 404);
  const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  assert.deepEqual(config.assets.run_worker_first, ['/images/*', '/api/*']);
  assert.deepEqual(config.d1_databases, [{ binding: 'SUGGESTIONS', database_name: 'khtyva-ihroteka-suggestions', database_id: '34d5fa38-671c-451e-8238-0ce2d12e0543' }]);
});

test('сповіщення в Telegram: номер, гра, назви полів — без значень і коментаря; без секретів не надсилається', async () => {
  const { gameTitleHint, suggestionNote } = await import('../worker/telegram.js');
  assert.equal(gameTitleHint(' Cradle\n'), 'Cradle');
  assert.equal(gameTitleHint('Купи тут https://spam.example'), '', 'адрес у назві не пропускаємо');
  const telegram = [];
  const fetcher = async (target, options = {}) => {
    if (String(target).startsWith('https://api.telegram.org/')) { telegram.push({ target: String(target), body: JSON.parse(options.body) }); return Response.json({ ok: true }); }
    return Response.json({ success: true });
  };
  const pending = [];
  const waitUntil = promise => pending.push(promise);
  // Without the secrets: stored, nothing sent.
  await call(post({ ...good, gameTitle: 'Cradle' }), env(), { fetcher, waitUntil });
  await Promise.all(pending);
  assert.equal(telegram.length, 0);
  const environment = env({ TELEGRAM_BOT_TOKEN: '123:abc', TELEGRAM_CHAT_ID: '-1001', TELEGRAM_THREAD_ID: '7' });
  const created = await call(post({ ...good, gameTitle: 'Cradle' }), environment, { fetcher, waitUntil });
  const { id } = await created.json();
  await Promise.all(pending);
  assert.equal(telegram.length, 1);
  assert.equal(telegram[0].target, 'https://api.telegram.org/bot123:abc/sendMessage');
  assert.deepEqual({ ...telegram[0].body, text: undefined }, { chat_id: '-1001', message_thread_id: 7, link_preview_options: { is_disabled: true }, text: undefined });
  assert.equal(telegram[0].body.text, `Нова пропозиція ${id}\nCradle (game-cradle)\nПоля: Рушій, Статус релізу\nПідпис: Тарас\nЄ коментар\n${site}/edits/?ref=${id}`);
  assert.doesNotMatch(telegram[0].body.text, /Unreal|титрах|store\.example/, 'значень, коментаря й джерела в сповіщенні немає');
  // Telegram refusing does not touch the suggestion.
  const refusing = async (target) => String(target).startsWith('https://api.telegram.org/') ? Response.json({ ok: false, description: 'chat not found' }, { status: 400 }) : Response.json({ success: true });
  assert.equal((await call(post(good), environment, { fetcher: refusing, waitUntil })).status, 201);
  assert.deepEqual(await Promise.all(pending.splice(0)), [false, true, false]);
});

test('API: час останньої перевірки джерел — записує лише модератор, читає будь-хто', async () => {
  const environment = env();
  const at = (method, headers = {}) => new Request(`${site}/api/sync-status`, { method, headers });
  assert.deepEqual(await (await call(at('GET'), environment)).json(), { checkedAt: null });
  assert.equal((await call(at('POST'), environment)).status, 401);
  assert.equal((await call(at('POST', { authorization: 'Bearer wrong' }), environment)).status, 401);
  const now = new Date('2026-12-15T06:31:00.000Z');
  const saved = await call(at('POST', { authorization: 'Bearer moderator-token' }), environment, { now });
  assert.deepEqual(await saved.json(), { checkedAt: '2026-12-15T06:31:00.000Z' });
  await call(at('POST', { authorization: 'Bearer moderator-token' }), environment, { now: new Date('2026-12-18T06:30:00.000Z') });
  assert.deepEqual(await (await call(at('GET'), environment)).json(), { checkedAt: '2026-12-18T06:30:00.000Z' });
  assert.equal(environment.SUGGESTIONS.db.prepare('SELECT * FROM sync_status').all().length, 1);
});
