import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { reportDecisions, suggestionDecisions, suggestionSettings, suggestionToQueue, syncSuggestions } from '../scripts/suggestions-sync.mjs';
import { historyEntry } from '../scripts/edit-history.mjs';
import { developerSuggestionFields, suggestionFields } from '../worker/suggestions.js';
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
  assert.match(unknown.message.message, /Основні розробники: Студія А, dev-gone \(немає в каталозі\)/);
  assert.match(unknown.message.message, /Розробника немає в каталозі/);
  const dated = suggestionToQueue({ ...suggestion('lastActivity', { date: '2025-01', kind: 'devlog', sourceUrl: 'https://dev.example/log' }), gameId: 'game-gone' }, [full], developers);
  assert.match(dated.message.message, /Остання активність: 2025-01, Devlog про розробку — https:\/\/dev\.example\/log/);
});

test('посилання: нові з платформою за адресою, наявні — позначка; приховані не чіпаються; Steam AppID з нової сторінки', () => {
  const links = [
    { id: 'link-itch', platform: 'itch', label: 'itch.io', url: 'https://dev.itch.io/game', roles: ['distribution'], public: true },
    { id: 'link-site', platform: 'website', label: 'Сайт', url: 'https://dev.example/', roles: ['official'], public: true, inactive: { since: '2025' } },
    { id: 'link-hidden', platform: 'patreon', label: 'Patreon', url: 'https://patreon.com/dev', roles: ['support'], public: false },
  ];
  const full = { ...game, links, steam: { appId: null, listingStatus: 'not_collected' } };
  const value = { added: [{ url: 'https://store.steampowered.com/app/123456/Cradle/', distribution: true }, { url: 'https://DEV.itch.io/game/', distribution: false }],
    marked: [{ id: 'link-itch', inactive: { since: '2026-11', note: 'Сторінку прибрано' } }, { id: 'link-site', inactive: null }, { id: 'link-hidden', inactive: { since: '2026' } }] };
  const { edit } = suggestionToQueue({ ...suggestion('links', value) }, [full], []);
  const after = Object.fromEntries(edit.changes.map(change => [change.field, change.after]));
  assert.deepEqual(after.links.map(link => [link.id, link.inactive ?? null]), [
    ['link-itch', { since: '2026-11', note: 'Сторінку прибрано' }], ['link-site', null], ['link-hidden', null], [after.links[3].id, null],
  ], 'та сама сторінка itch.io не додається вдруге; прихованого посилання відвідувач не позначає');
  assert.deepEqual(after.links[3], { id: after.links[3].id, platform: 'steam', label: 'Steam', url: 'https://store.steampowered.com/app/123456/Cradle/', roles: ['distribution'], public: true });
  assert.match(after.links[3].id, /^link-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.equal(suggestionToQueue({ ...suggestion('links', value) }, [full], []).edit.changes[0].after[3].id, after.links[3].id, 'той самий номер — той самий ID');
  assert.deepEqual(after.steam, { appId: '123456', listingStatus: 'unknown' }, 'як у редакторі: AppID — з нової сторінки Steam');
  const message = suggestionToQueue({ ...suggestion('links', value), gameId: 'game-gone' }, [full], []).message.message;
  assert.match(message, /Посилання: \+ https:\/\/store\.steampowered\.com\/app\/123456\/Cradle\/ \(тут можна отримати гру\); \+ https:\/\/DEV\.itch\.io\/game\/; link-itch: не працює з листопада 2026, Сторінку прибрано; link-site: знову працює/);
});

test('описи: опис каталогу — окрема правка з тим самим номером; описи з джерел — у правці гри за правилами джерел', () => {
  const developers = [{ id: 'dev-a', name: 'Студія А', links: [{ id: 'dev-patreon', platform: 'patreon', label: 'Patreon', url: 'https://patreon.com/a', roles: ['support'], public: true }] }];
  const full = { ...game, developerIds: ['dev-a'], steam: { appId: 1 }, links: [
    { id: 'steam', platform: 'steam', label: 'Steam', url: 'https://store.steampowered.com/app/1/', roles: ['distribution'], public: true },
    { id: 'itch', platform: 'itch', label: 'itch.io', url: 'https://dev.itch.io/game', roles: ['distribution'], public: true },
    { id: 'itch-2', platform: 'itch', label: 'itch.io', url: 'https://dev.itch.io/other', roles: ['distribution'], public: true },
    { id: 'site', platform: 'website', label: 'Сайт', url: 'https://dev.example/', roles: ['official'], public: true },
    { id: 'hidden', platform: 'website', label: 'Сайт', url: 'https://hidden.example/', roles: ['official'], public: false },
  ], sourceDescriptions: [{ linkId: 'itch', language: 'en', text: 'Old text.', observedOn: '2026-01-01' }] };
  const value = [
    { linkId: 'itch', text: 'Fixed text.' }, { linkId: 'itch-2', text: 'New itch text.' }, { linkId: 'steam', text: 'Steam text.' },
    { linkId: 'site', text: 'Офіційний опис гри.' }, { linkId: 'hidden', text: 'Hidden.' }, { linkId: 'dev-patreon', text: 'Patreon text.' },
  ];
  const item = suggestionToQueue({ ...suggestion('sourceDescriptions', value), changes: { sourceDescriptions: value, catalogDescription: 'Новий опис каталогу.' } },
    [full], developers, { 'game-cradle': 'Старий опис.' });
  assert.deepEqual(item.edits.map(edit => [edit.id, edit.kind, edit.ref]),
    [['community:7K2MXQ4P', 'game', '7K2MXQ4P'], ['community:7K2MXQ4P:description', 'description', '7K2MXQ4P']]);
  assert.deepEqual(item.edits[1].changes, [{ field: 'text', before: 'Старий опис.', after: 'Новий опис каталогу.' }]);
  assert.equal(item.edits[1].author, 'Тарас');
  assert.deepEqual(item.edits[0].changes[0].after, [
    { linkId: 'itch', language: 'en', text: 'Fixed text.', observedOn: '2026-01-01' },
    { linkId: 'site', language: 'uk', text: 'Офіційний опис гри.', observedOn: '2026-12-11' },
    { linkId: 'dev-patreon', language: 'en', text: 'Patreon text.', observedOn: '2026-12-11' },
  ], 'itch.io — лише виправлення; Steam — лише синхронізація; приховане посилання — ні');

  const store = { entries: {
    'community:7K2MXQ4P': { edit: { origin: 'community', ref: '7K2MXQ4P' }, decision: { verdict: 'rejected' } },
    'community:7K2MXQ4P:description': { edit: { origin: 'community', ref: '7K2MXQ4P' } },
  } };
  assert.deepEqual(suggestionDecisions(store, {}), {}, 'одну з двох правок ще не вирішено');
  store.entries['community:7K2MXQ4P:description'].decision = { verdict: 'accepted' };
  assert.deepEqual(suggestionDecisions(store, {}), { '7K2MXQ4P': 'accepted' }, 'прийнято хоч одну — пропозицію прийнято');
});

test('прибране посилання йде разом з описом і регіональною доступністю; приховане не прибирається; нове може бути непрацюючим', () => {
  const full = { ...game, links: [
    { id: 'wrong', platform: 'website', label: 'Сайт', url: 'https://wrong.example/', roles: ['official'], public: true },
    { id: 'hidden', platform: 'website', label: 'Сайт', url: 'https://hidden.example/', roles: ['official'], public: false },
  ], sourceDescriptions: [{ linkId: 'wrong', language: 'en', text: 'x', observedOn: '2026-01-01' }], regionalAvailability: [{ linkId: 'wrong' }] };
  const { edit } = suggestionToQueue({ ...suggestion('links', { added: [{ url: 'https://old.example/', distribution: false, inactive: { since: '2025' } }], marked: [], removed: ['wrong', 'hidden'] }) }, [full], []);
  const after = Object.fromEntries(edit.changes.map(change => [change.field, change.after]));
  assert.deepEqual(after.links.map(link => [link.url, link.inactive ?? null]), [['https://hidden.example/', null], ['https://old.example/', { since: '2025' }]]);
  assert.equal(after.sourceDescriptions, undefined);
  assert.deepEqual(after.regionalAvailability, []);
  const form = file('src/components/SuggestForm.astro');
  assert.match(form, /<input type="checkbox" data-link-remove \/> Прибрати — помилкове чи чуже/);
  assert.match(form, /deadCheck\.append\(dead, ' Вже не працює'\);/);
});

test('підписи посилань: нове — з підписом відвідувача, наявне — перейменоване; приховане не чіпається', () => {
  const full = { ...game, links: [
    { id: 'discord', platform: 'discord', label: 'Discord', url: 'https://discord.com/users/1', roles: ['community'], public: true },
    { id: 'hidden', platform: 'website', label: 'Сайт', url: 'https://hidden.example/', roles: ['official'], public: false },
  ] };
  const { edit } = suggestionToQueue({ ...suggestion('links', { added: [{ url: 'https://discord.gg/abc', distribution: false, label: 'Discord · сервер' }], marked: [],
    relabeled: [{ id: 'discord', label: 'Discord · профіль' }, { id: 'hidden', label: 'Інше' }] }) }, [full], []);
  const [links] = edit.changes.filter(change => change.field === 'links').map(change => change.after);
  assert.deepEqual(links.map(link => link.label), ['Discord · профіль', 'Сайт', 'Discord · сервер']);
  assert.match(file('src/components/SuggestForm.astro'), /data-link-label data-label-was=\{link\.label\}/);
});

test('нова гра — повідомлення в черзі з адресою й підтвердженням; гра, що вже є, — так і сказано; форма нової гри з посиланням', async () => {
  const proposal = { id: '9P4QZS6R', kind: 'game', url: 'https://newdev.itch.io/new-game/', proof: 'Допис розробника: https://x.com/dev/1', author: 'Тарас', createdAt: '2026-12-12T10:00:00.000Z' };
  const { message } = suggestionToQueue(proposal, [game], []);
  assert.deepEqual([message.type, message.gameId, message.sourceUrls], ['new_game', null, ['https://newdev.itch.io/new-game/']]);
  assert.match(message.message, /^Адреса: https:\/\/newdev\.itch\.io\/new-game\/\nПідтвердження, що розробник з України: Допис розробника/);
  const steam = { ...game, steam: { appId: 777 }, links: [{ id: 'l', url: 'https://www.newdev.itch.io/new-game' }] };
  assert.match(suggestionToQueue(proposal, [steam], []).message.message, /^Ця гра вже є в каталозі: Cradle\./);
  assert.equal(suggestionToQueue({ ...proposal, url: 'https://store.steampowered.com/app/777/' }, [steam], []).message.gameId, 'game-cradle', 'за AppID Steam');
  const panel = file('scripts/editor-panel.mjs');
  // A visitor's new game only without a catalog game; a found game also next to a similar one (a version's page).
  assert.match(panel, /\(d\.type === "new_game" \|\| d\.type === "discovered_game"\) && \(!item\.gameId \|\| d\.type === "discovered_game"\)/);
  assert.match(panel, /href="\/game-editor\/new\?\$\{escapeHtml\(new URLSearchParams\(\{ link: d\.sourceUrls\[0\] \}\)/);
  const { renderNewGame } = await import('../scripts/game-editor.mjs');
  const html = await renderNewGame('token', { link: 'https://store.steampowered.com/app/123456/Game/' });
  assert.match(html, /name="links\[0\]\.url" type="url" maxlength="1500" required value="https:\/\/store\.steampowered\.com\/app\/123456\/Game\/"/);
  assert.doesNotMatch(await renderNewGame('token', { link: 'javascript:alert(1)' }), /name="links\[0\]\.url"/);
});

test('«Долучитися»: кнопки дій над списками; сторінка нової гри — з підтвердженням і поясненням, що далі', () => {
  const hub = file('src/pages/edits/index.astro');
  for (const href of ['/suggest-game/', '/games/', '/guide/', '/data-sources/']) assert.match(hub, new RegExp(`class="action[^"]*" href="${href.replaceAll('/', '\\/')}"`));
  assert.match(hub, /subject\.append\(item\.kind === 'game' \? `Нова гра · /);
  const page = file('src/pages/suggest-game.astro');
  assert.match(page, /Підтвердження, що розробник з України/);
  // The extension's name and address live in one place, shared with «Про каталог».
  assert.match(page, /<a href=\{developerTracker\.url\}[^>]*>\{developerTracker\.name\}<\/a>/);
  assert.match(page, /<a href="\/data-sources\/">що саме<\/a>/);
  assert.match(page, /kind: 'game', url: data\.get\('url'\), proof: data\.get\('proof'\)/);
  assert.match(page, /noindex>/);
});

test('правка розробника — правка черги розробника; посилання без «тут можна отримати гру»; описи — з його посилань', () => {
  const developer = { id: 'dev-a', slug: 'dev-a', name: 'Студія А', country: 'Не встановлено', type: 'unknown', aliases: [], links: [
    { id: 'itch', platform: 'itch', label: 'itch.io', url: 'https://dev-a.itch.io', roles: ['distribution'], public: true },
  ], profile: { about: 'Старе.' } };
  const changes = { country: 'Україна', type: 'studio', about: 'Студія з Києва.', links: { added: [{ url: 'https://patreon.com/dev-a', distribution: true }], marked: [] },
    sourceDescriptions: [{ linkId: 'itch', text: 'An indie studio.' }] };
  const { edit, edits } = suggestionToQueue({ id: '7K2MXQ4P', createdAt: '2026-12-13T10:00:00.000Z', kind: 'developer', developerId: 'dev-a', changes, author: 'Тарас' }, [game], [developer]);
  assert.equal(edits.length, 1);
  assert.deepEqual([edit.id, edit.kind, edit.recordId, edit.ref, edit.author], ['community:7K2MXQ4P', 'developer', 'dev-a', '7K2MXQ4P', 'Тарас']);
  const after = Object.fromEntries(edit.changes.map(change => [change.field, change.after]));
  assert.equal(after.country, 'Україна');
  assert.equal(after.type, 'studio');
  assert.deepEqual(after.profile, { about: 'Студія з Києва.' });
  assert.deepEqual(after.links[1].roles, ['support'], 'у розробника немає «тут можна отримати гру»');
  assert.deepEqual(after.sourceDescriptions, [{ linkId: 'itch', language: 'en', text: 'An indie studio.', observedOn: '2026-12-13' }], 'новий опис і з itch.io: описи розробників не збираються самі');
  const missing = suggestionToQueue({ id: '7K2MXQ4P', kind: 'developer', developerId: 'dev-gone', changes: { country: 'Україна' } }, [game], [developer]);
  assert.deepEqual([missing.message.type, missing.message.developerId], ['developer_update', null]);
  assert.match(missing.message.message, /Країна: Україна\nРозробника не знайдено в каталозі\./);
});

test('псевдоніми й опис нового посилання стають полями правки розробника', () => {
  const developer = { id: 'dev-a', slug: 'dev-a', name: 'Студія А', country: 'Україна', type: 'studio', links: [],
    aliases: [{ name: 'Old', platform: 'other', sourceUrl: 'https://old.example/' }, { name: 'Keep', platform: 'patreon' }] };
  const patreon = 'https://www.patreon.com/cw/dev-a';
  const { edit } = suggestionToQueue({ id: '7K2MXQ4P', createdAt: '2026-12-13T10:00:00.000Z', kind: 'developer', developerId: 'dev-a', changes: {
    sourceDescriptions: [{ url: patreon, text: 'About the studio.' }], links: { added: [{ url: patreon, distribution: false }], marked: [] },
    aliases: { added: [{ name: 'New name', sourceUrl: patreon }, { name: 'keep', sourceUrl: patreon }], removed: ['old'] } } }, [game], [developer]);
  const after = Object.fromEntries(edit.changes.map(change => [change.field, change.after]));
  assert.deepEqual(after.aliases, [{ name: 'Keep', platform: 'patreon' }, { name: 'New name', platform: 'patreon', sourceUrl: patreon }], 'наявне ім\'я не дублюється');
  assert.deepEqual(after.sourceDescriptions, [{ linkId: after.links[0].id, language: 'en', text: 'About the studio.', observedOn: '2026-12-13' }], 'опис — нового посилання');
  const form = file('src/components/SuggestForm.astro');
  assert.match(form, /if \(linkId\.startsWith\('new:'\)\) return text \? \[\{ url: linkId\.slice\(4\), text \}\] : \[\];/);
  assert.match(form, /group\.label = 'Нові посилання цієї пропозиції';/);
});

test('форма розробника — та сама, що й гри; у бічній панелі розробника — «Запропонувати правку»', () => {
  const page = file('src/pages/developers/[slug]/suggest.astro');
  assert.match(page, /<SuggestForm subject=\{\{ kind: 'developer', id: developer\.id/);
  const grouped = [...page.slice(page.indexOf('const fieldGroups'), page.indexOf('const groups =')).matchAll(/keys: \[([^\]]*)\]/g)]
    .flatMap(([, keys]) => [...keys.matchAll(/'(\w+)'/g)].map(([, key]) => key));
  assert.deepEqual(grouped.toSorted(), Object.keys(developerSuggestionFields).toSorted(), 'кожне поле — рівно в одному блоці');
  assert.match(page, /linkItems = sortLinks\(\(developer\.links as DeveloperLink\[\]\)\.filter\(link => link\.public\)\)/);
  const developerPage = file('src/pages/developers/[slug].astro');
  assert.match(developerPage, /actions=\{\[\s*\{ href: `\/developers\/\$\{developer\.slug\}\/suggest\/`, label: 'Запропонувати правку', icon: 'pencil' \},/);
  assert.match(file('src/components/SuggestForm.astro'), /\{ kind: 'developer', developerId: form\.dataset\.subjectId \}/);
});

test('новина — повідомлення в черзі з дописом; чужий канал чи наявний допис — так і сказано; редактор новин з дописом', async () => {
  const withChannel = { ...game, links: [{ id: 'tg', platform: 'telegram', label: 'Telegram', url: 'https://t.me/DevChannel', roles: ['community'], public: true }] };
  const proposal = { id: '5R7TWX9A', kind: 'news', gameId: 'game-cradle', url: 'https://t.me/DevChannel/497', author: 'Тарас' };
  const context = { participation: { memberships: [], credits: [] }, news: [] };
  const { message } = suggestionToQueue(proposal, [withChannel], [], {}, context);
  assert.deepEqual([message.type, message.gameId, message.sourceUrls], ['news', 'game-cradle', ['https://t.me/DevChannel/497']]);
  assert.match(message.message, /^Допис: https:\/\/t\.me\/DevChannel\/497\nПідпис: Тарас$/);
  assert.match(suggestionToQueue({ ...proposal, url: 'https://t.me/Other/1' }, [withChannel], [], {}, context).message.message, /^Канал не серед посилань гри/);
  assert.match(suggestionToQueue(proposal, [withChannel], [], {}, { ...context, news: [{ url: 'https://t.me/DevChannel/497' }] }).message.message, /^Цей допис уже є серед новин гри\./);
  assert.match(file('scripts/editor-panel.mjs'), /d\.type === "news" && item\.gameId/);
  assert.match(file('scripts/review-queue.mjs'), /"correction", "news", "claim", "claim_dispute", "material", "new_developer", "discovered_game", "other"/);
  const { renderNewsEditor } = await import('../scripts/news-editor.mjs');
  assert.match(await renderNewsEditor('token', { gameId: 'game-001', url: 'https://t.me/DevChannel/497' }), /name="url" type="url" required placeholder="https:\/\/t\.me\/канал\/123" value="https:\/\/t\.me\/DevChannel\/497"/);
  const page = file('src/pages/games/[slug]/suggest-news.astro');
  assert.match(page, /allowedChannels\(game, developers, participation\)\.size \? \[/, 'сторінка — лише в гри з каналами');
  assert.match(page, /Цей канал не серед посилань гри чи її розробників/);
  assert.match(page, /kind: 'news', gameId: form\.dataset\.gameId/);
});

test('твердження — повідомлення з посиланням у редактор тверджень з усім заповненим; критичне — позначене; оскарження — твердження запису', async () => {
  const standards = [{ id: 'anti_ukrainian_stance', label: 'Антиукраїнська позиція', assessment: 'critical' }, { id: 'ru_social_language', label: 'Російська мова в соцмережах', assessment: 'warning' }];
  const developer = { id: 'dev-a', name: 'Студія А', links: [] };
  const claim = { id: '3K5MNP7Q', kind: 'claim', subjectKind: 'developer', subjectId: 'dev-a', reason: 'anti_ukrainian_stance', sourceUrl: 'https://x.com/a/1',
    description: 'Пише, що…', observedOn: '2026-12-01', createdAt: '2026-12-13T10:00:00.000Z' };
  const { message } = suggestionToQueue(claim, [game], [developer], {}, { standards });
  assert.deepEqual([message.type, message.developerId, message.sourceUrls], ['claim', 'dev-a', ['https://x.com/a/1']]);
  assert.match(message.message, /^Критичне твердження — перевір джерело особливо уважно\.\nТвердження: Антиукраїнська позиція\nЩо видно в джерелі: Пише, що…\nПомічено: 2026-12-01/);
  const editor = new URL(message.editor, 'http://127.0.0.1');
  assert.deepEqual(Object.fromEntries(editor.searchParams), { target: 'developer:dev-a', reason: 'anti_ukrainian_stance', sourceUrl: 'https://x.com/a/1', description: 'Пише, що…', observedOn: '2026-12-01' });
  assert.match(suggestionToQueue({ ...claim, reason: 'other' }, [game], [developer], {}, { standards }).message.message, /^Твердження: Інше \(тип — на розсуд модератора\)/);
  const dispute = suggestionToQueue({ id: '4L6NPQ8R', kind: 'dispute', subjectKind: 'game', subjectId: 'game-cradle', reason: 'ru_localization', statement: 'Російська локалізація', text: 'Прибрали.' }, [game], [], {}, { standards }).message;
  assert.equal(dispute.type, 'claim_dispute');
  assert.equal(dispute.editor, '/warning-claims?target=game%3Agame-cradle');
  assert.match(dispute.message, /^Оскаржене твердження: Російська локалізація\nЩо не так: Прибрали\./);
  // The claims editor takes what the visitor's claim says, only well-formed.
  const panel = file('scripts/editor-panel.mjs');
  assert.match(panel, /\["claim", "claim_dispute"\]\.includes\(d\.type\) && typeof d\.editor === "string" && d\.editor\.startsWith\("\/warning-claims\?"\)/);
  assert.match(file('scripts/warning-claims-editor.mjs'), /sourceUrl: \/\^https:\\\/\\\/\/\.test\(sourceUrl\) \? sourceUrl : ""/);
});

test('твердження на сторінках: «Додати твердження» в бічній панелі, «Оскаржити» під твердженням запису; на «Долучитися» — без типу', () => {
  for (const page of ['src/pages/games/[slug]/index.astro', 'src/pages/developers/[slug].astro']) assert.match(file(page), /label: 'Додати твердження', icon: 'shield'/, page);
  const statements = file('src/components/WarningStatements.astro');
  assert.match(statements, /\{subject && <p class="dispute"><a href=\{disputeHref\(row\)\}>Оскаржити<\/a><\/p>\}/);
  assert.match(statements, /\/dispute-claim\/\?\$\{new URLSearchParams\(\{ kind: subject\.kind, id: subject\.id, reason: row\.reason, statement: row\.summary \}\)/);
  const hub = file('src/pages/edits/index.astro');
  assert.match(hub, /item\.kind === 'claim' \? \['Твердження'\] : item\.kind === 'dispute' \? \['Оскарження твердження'\]/);
  assert.match(hub, /class="action contact" href=\{feedbackHref\}/);
  assert.match(hub, /const feedbackHref = projectContact\?\.url;/, 'адреса — з одного місця');
  assert.equal(JSON.parse(file('src/data/project-links.json')).find(link => link.id === 'project-telegram').url, 'https://t.me/name26626/66');
  const claim = file('src/pages/suggest-claim.astro');
  assert.match(claim, /filter\(item => !automaticClaimReasons\.includes\(item\.id\)\)/, 'автоматичних тверджень у списку немає');
  assert.match(claim, /<option value="other">Інше — опишу сам<\/option>/);
});

test('матеріал — повідомлення з посиланням у редактор матеріалів; наявний матеріал чи власне посилання — так і сказано', async () => {
  const withLink = { ...game, links: [{ id: 'site', platform: 'website', label: 'Сайт', url: 'https://cradle.example/', roles: ['official'], public: true }] };
  const proposal = { id: '6S8UVW2X', kind: 'material', subjectKind: 'game', subjectId: 'game-cradle', url: 'https://www.youtube.com/watch?v=abcdefghijk', author: 'Тарас' };
  const { message } = suggestionToQueue(proposal, [withLink], [], {}, { materials: [] });
  assert.deepEqual([message.type, message.gameId, message.sourceUrls], ['material', 'game-cradle', [proposal.url]]);
  assert.match(message.message, /^Адреса: https:\/\/www\.youtube\.com\/watch\?v=abcdefghijk\nПідпис: Тарас$/);
  assert.deepEqual(Object.fromEntries(new URL(message.editor, 'http://127.0.0.1').searchParams), { subject: 'game:game-cradle', url: proposal.url });
  assert.match(suggestionToQueue(proposal, [withLink], [], {}, { materials: [{ url: proposal.url }] }).message.message, /^Цей матеріал уже є в каталозі\./);
  assert.match(suggestionToQueue({ ...proposal, url: 'https://www.cradle.example' }, [withLink], [], {}, { materials: [] }).message.message, /^Це посилання самого запису/);
  assert.match(file('scripts/editor-panel.mjs'), /d\.type === "material" && typeof d\.editor === "string" && d\.editor\.startsWith\("\/materials-editor\?"\)/);
  const { renderMaterialsEditor } = await import('../scripts/materials-editor.mjs');
  assert.match(await renderMaterialsEditor('token', { subject: 'game:game-001', url: 'https://www.youtube.com/watch?v=abcdefghijk' }),
    /name="url" type="url" required placeholder="[^"]*" value="https:\/\/www\.youtube\.com\/watch\?v=abcdefghijk"/);
  for (const page of ['src/pages/games/[slug]/index.astro', 'src/pages/developers/[slug].astro']) assert.match(file(page), /label: 'Запропонувати матеріал', icon: 'file'/, page);
  assert.match(file('src/pages/suggest-material.astro'), /blockedUrlIssue\(value, \{ allowForum: true \}\)/);
});

test('новий розробник — повідомлення з кнопкою «Створити розробника»; наявний (за сторінкою, назвою чи псевдонімом) — так і сказано', () => {
  const developers = [{ id: 'dev-a', name: 'Студія А', aliases: [{ name: 'Studio A', platform: 'patreon' }], links: [{ url: 'https://studio-a.itch.io' }] }];
  const proposal = { id: '8V2WXY4Z', kind: 'new_developer', name: 'Нова студія', url: 'https://new.itch.io', proof: 'Профіль: Україна', author: 'Тарас' };
  const { message } = suggestionToQueue(proposal, [game], developers);
  assert.deepEqual([message.type, message.developerId, message.sourceUrls], ['new_developer', null, ['https://new.itch.io']]);
  assert.match(message.message, /^Назва: Нова студія\nСторінка: https:\/\/new\.itch\.io\nПідтвердження, що розробник з України: Профіль: Україна/);
  assert.equal(message.editor, '/developer-editor/new?name=%D0%9D%D0%BE%D0%B2%D0%B0+%D1%81%D1%82%D1%83%D0%B4%D1%96%D1%8F&link=https%3A%2F%2Fnew.itch.io');
  for (const known of [{ url: 'https://www.studio-a.itch.io/' }, { name: 'студія а' }, { name: 'STUDIO A' }]) {
    const repeated = suggestionToQueue({ ...proposal, ...known }, [game], developers).message;
    assert.match(repeated.message, /^Цей розробник уже є в каталозі: Студія А\./, JSON.stringify(known));
    assert.equal(repeated.editor, undefined, 'створювати вдруге нічого');
  }
  assert.match(file('scripts/editor-panel.mjs'), /d\.type === "new_developer" && !item\.developerId/);
  assert.match(file('src/pages/edits/index.astro'), /<a class="action" href="\/suggest-developer\/"><Icon name="user-plus" class="action-icon" \/>Запропонувати розробника<\/a>/);
  assert.match(file('src/pages/suggest-developer.astro'), /kind: 'new_developer', name: values\.get\('name'\)/);
});

test('повідомлення відвідувача в публічному «На перевірці» має номер — без типу й тексту', async () => {
  const { publicPendingEdits } = await import('../scripts/pending-edits.mjs');
  const [row] = publicPendingEdits([{ id: 'community:3K5MNP7Q', origin: 'community', status: 'needs_review', developerId: 'dev-a', observedAt: '2026-12-13T10:00:00.000Z',
    details: { id: '3K5MNP7Q', type: 'claim', message: 'Критичне твердження…' } }]);
  assert.deepEqual([row.action, row.ref, row.fields], ['message', '3K5MNP7Q', []]);
  assert.doesNotMatch(JSON.stringify(row), /Критичне|claim/);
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
  // The page's scripts import nothing with data: the history stays out of the browser's code (the signs of edits are only icons).
  const scripts = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]).join('\n');
  assert.deepEqual([...scripts.matchAll(/from '([^']+)'/g)].map(match => match[1]), ['../../lib/edit-kinds', '../../lib/edit-kinds', '../../lib/icons']);
  // The signs and the icons import nothing but a type: no data comes into the browser's code with them.
  assert.doesNotMatch(file('src/lib/edit-kinds.ts'), /^import (?!type )/m);
  assert.doesNotMatch(file('src/lib/icons.ts'), /^import /m);
  assert.match(file('src/components/SuggestForm.astro'), /href: `\/edits\/\?ref=\$\{encodeURIComponent\(answer\.id\)\}`/);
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
  assert.match(file('src/pages/edits/[id].astro'), /\{entry\?\.author && <div><dt>Автор пропозиції<\/dt><dd>\{entry\.author\}<\/dd><\/div>\}/);
  assert.match(file('scripts/editor-panel.mjs'), /async function queueItems\(\) \{\s*await takeSuggestions\(\);/);
});

test('сторінка гри веде на форму пропозиції; форма — з Turnstile і без індексації', () => {
  const gamePage = file('src/pages/games/[slug]/index.astro');
  assert.match(gamePage, /actions=\{\[\s*\{ href: `\/games\/\$\{game\.slug\}\/suggest\/`, label: 'Запропонувати правку', icon: 'pencil' \},/, 'пропозиція — у бічній панелі');
  assert.match(gamePage, /const newsChannels = allowedChannels\(game, developers, participationData\)\.size > 0;/);
  assert.match(gamePage, /newsChannels \? \[\{ href: `\/games\/\$\{game\.slug\}\/suggest-news\/`, label: 'Запропонувати новину', icon: 'megaphone' as const \}\]/, 'новина — лише в гри з каналами');
  assert.match(gamePage, /<PageToolbar [^>]*editable \/>/);
  assert.doesNotMatch(file('src/components/PageToolbar.astro'), /suggest-link/, 'окремої кнопки поза панеллю немає');
  // The form itself is shared by games and developers; each page prepares its record's fields.
  const form = file('src/components/SuggestForm.astro');
  const page = file('src/pages/games/[slug]/suggest.astro');
  assert.match(form, /class="cf-turnstile" data-sitekey=\{siteKey\}/);
  assert.match(file('src/lib/turnstile.ts'), /const productionSiteKey = '0x4AAAAAAGrBiC1VJ2BZsdT0';/);
  assert.match(form, /const siteKey = turnstileSiteKey;/);
  assert.match(page, /noindex>/);
  assert.match(page, /<SuggestForm subject=\{\{ kind: 'game', id: game\.id/);
  assert.match(form, /fetch\('\/api\/suggestions'/);
  assert.match(form, /name="website"/);
  assert.match(form, /import \{ textDiff \} from '\.\.\/\.\.\/scripts\/text-diff\.mjs';/);
  assert.match(form, /<label for="author">Підпис <span>\(необов'язково\)<\/span><\/label>/);
  assert.match(form, /\{group\.fields\.map\(field => \(\s*<div class="field" data-suggest-field=\{field\.key\}/);
  assert.match(form, /<details class="group" data-group=\{group\.key\}>/, 'поля — у згортуваних блоках');
  const grouped = [...page.slice(page.indexOf('const fieldGroups'), page.indexOf('const groups =')).matchAll(/keys: \[([^\]]*)\]/g)]
    .flatMap(([, keys]) => [...keys.matchAll(/'(\w+)'/g)].map(([, key]) => key));
  assert.deepEqual(grouped.toSorted(), Object.keys(suggestionFields).toSorted(), 'кожне поле — рівно в одному блоці');
  assert.doesNotMatch(form, /name="sourceUrl"/, 'джерела — у коментарі, окремого поля немає');
  assert.doesNotMatch(form, /data-field>/, 'немає центрального вибору поля');
  assert.doesNotMatch(form, /name="author"[^>]*required/);
  assert.match(form, /<datalist id="developer-options">/);
  assert.match(form, /data-date-part="sourceUrl"/);
  assert.match(page, /gameLinks = sortLinks\(\(game\.links as GameLink\[\]\)\.filter\(link => link\.public\)\)/, 'прихованих посилань відвідувач не бачить');
  assert.match(form, /import \{ blockedUrlIssue \} from '\.\.\/\.\.\/scripts\/link-policy\.mjs';/, 'адресу перевіряють ті самі правила посилань');
  assert.match(form, /import \{ checkSuggestion, cleanLongText, descriptionLimit \} from '\.\.\/\.\.\/worker\/suggestions\.js';/, 'форма перевіряє тими самими правилами, що й Worker');
});

test('«Скинути рішення» лишає пропозицію відвідувача в черзі (її ніхто не відновить)', () => {
  assert.match(file('scripts/catalog-edits.mjs'), /if \(\["editor", "community"\]\.includes\(edit\.origin\) \|\| edit\.kind === "steamDescription"\) store\.entries\[edit\.id\] = \{edit\};/);
});

test('панель показує коментар відвідувача й без підпису', () => {
  const panel = file('scripts/editor-panel.mjs');
  assert.match(panel, /const visitor = edit\.author \|\| edit\.comment \?/);
  assert.match(panel, /\$\{edit\.author \? `Підпис: <strong>\$\{escapeHtml\(edit\.author\)\}<\/strong>` : "Без підпису"\}/);
});
