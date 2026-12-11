import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  canonicalMaterialUrl, developerOfficialLinks, guessKind, materialSchema, materialUrlIssue, officialLinks, officialMatch, parseMaterialPage, readMaterial, withinLink,
  youTubeId, youTubeThumbnail,
} from '../scripts/game-materials.mjs';

const video = 'dQw4w9WgXcQ';
const article = `<!doctype html><html lang="uk"><head><title>Сайт — огляд</title>
<meta property="og:title" content="Огляд гри: варварство з людським обличчям">
<meta property="og:site_name" content="Ігроманія UA">
<meta property="article:published_time" content="2026-10-14T10:00:00+03:00">
<script type="application/ld+json">{"@graph":[{"@type":"NewsArticle","author":[{"name":"Олена Коваль"}]}]}</script>
<script type="application/ld+json">{broken</script></head><body></body></html>`;

test('адреса YouTube: усі звичні види, один канонічний вигляд і власне прев\'ю', () => {
  for (const url of [`https://www.youtube.com/watch?v=${video}&t=30`, `https://youtu.be/${video}?si=x`, `https://youtube.com/shorts/${video}`,
    `https://m.youtube.com/watch?v=${video}`, `https://www.youtube.com/live/${video}`]) {
    assert.equal(youTubeId(url), video, url);
    assert.equal(canonicalMaterialUrl(url), `https://www.youtube.com/watch?v=${video}`);
  }
  assert.equal(youTubeId('https://www.youtube.com/@channel'), null);
  assert.equal(youTubeId('https://evil.example/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(youTubeThumbnail(video), `https://i.ytimg.com/vi/${video}/hqdefault.jpg`);
  assert.equal(canonicalMaterialUrl('https://site.ua/a/?utm_source=x&fbclid=1&id=2#comments'), 'https://site.ua/a/?id=2');
});

test('не додаються файлообмінники, теми із завантаженнями, торенти й російські ресурси', () => {
  for (const url of ['https://mega.nz/file/x', 'https://f95zone.to/threads/game.1/', 'https://drive.google.com/file/d/1',
    'https://www.mediafire.com/file/x', 'https://best-torrent.example/x', 'https://igromania.ru/review', 'https://site.su/a', 'http://site.ua/a',
    'https://user:pass@site.ua/a']) {
    assert.ok(materialUrlIssue(url), url);
  }
  for (const url of ['https://dou.ua/lenta/articles/x/', `https://www.youtube.com/watch?v=${video}`, 'https://www.gamesindustry.biz/a'])
    assert.equal(materialUrlIssue(url), null, url);
});

test('метадані статті: Open Graph, JSON-LD, запасна назва зі <title>', () => {
  assert.deepEqual(parseMaterialPage(article), {
    title: 'Огляд гри: варварство з людським обличчям', site: 'Ігроманія UA', author: 'Олена Коваль', date: '2026-10-14', language: 'uk',
  });
  assert.deepEqual(parseMaterialPage('<html><head><title>  Just   a title </title></head></html>'),
    { title: 'Just a title', site: undefined, author: undefined, date: undefined, language: undefined });
});

test('підтягування: oEmbed і дата YouTube, метадані статті', async () => {
  const requested = [];
  const fetcher = async url => {
    requested.push(String(url));
    if (String(url).startsWith('https://www.youtube.com/oembed')) return Response.json({ title: 'Огляд гри', author_name: 'Ігрові Свати', author_url: 'https://www.youtube.com/@IgroviSvaty' });
    if (String(url).startsWith('https://www.youtube.com/watch')) return new Response('<meta itemprop="uploadDate" content="2026-11-02T08:00:00-07:00">');
    return new Response(article);
  };
  assert.deepEqual(await readMaterial(`https://www.youtube.com/watch?v=${video}`, fetcher),
    { kind: 'video', title: 'Огляд гри', author: 'Ігрові Свати', authorUrl: 'https://www.youtube.com/@IgroviSvaty', site: 'YouTube', date: '2026-11-02', thumbnail: youTubeThumbnail(video) });
  assert.match(requested[0], /oembed\?format=json&url=https%3A%2F%2Fwww\.youtube\.com%2Fwatch%3Fv%3DdQw4w9WgXcQ/);
  const read = await readMaterial('https://igromania.example/review', fetcher);
  assert.deepEqual([read.kind, read.title, read.site, read.author, read.date], ['article', 'Огляд гри: варварство з людським обличчям', 'Ігроманія UA', 'Олена Коваль', '2026-10-14']);
  const bare = await readMaterial('https://plain.example/a', async () => new Response('<title>Plain</title>'));
  assert.equal(bare.site, 'plain.example');
  await assert.rejects(readMaterial('https://gone.example/a', async () => new Response('', { status: 404 })), /HTTP 404/);
});

test('«Від розробника»: збіг адреси чи каналу з посиланнями гри, її розробників і людей; на спільних сайтах — за шляхом', () => {
  const game = { id: 'g', developerIds: ['studio'], links: [{ url: 'https://devstudio.com/' }, { url: 'https://x.com/devgame' }] };
  const developers = [
    { id: 'studio', name: 'Studio', links: [{ url: 'https://www.youtube.com/@StudioDev' }] },
    { id: 'member', name: 'Ann', links: [{ url: 'https://ann.itch.io/' }] },
    { id: 'credited', name: 'Bob', links: [{ url: 'https://www.patreon.com/bob' }] },
    { id: 'stranger', name: 'Eve', links: [{ url: 'https://eve.example/' }] },
  ];
  const participation = { memberships: [{ personId: 'member', organizationId: 'studio' }], credits: [{ gameId: 'g', personId: 'credited' }] };
  const links = officialLinks(game, developers, participation);
  assert.deepEqual(links.map(link => link.owner), ['гри', 'гри', 'розробника Studio', 'учасника Ann', 'учасника Bob']);
  const match = (url, authorUrl) => officialMatch({ url, authorUrl }, links);
  assert.deepEqual(match(`https://www.youtube.com/watch?v=${video}`, 'https://www.youtube.com/@studiodev'),
    { link: 'https://www.youtube.com/@StudioDev', owner: 'розробника Studio', by: 'channel' });
  assert.equal(match('https://devstudio.com/blog/devlog-5').owner, 'гри');
  assert.equal(match('https://ann.itch.io/game/devlog/1-update').owner, 'учасника Ann');
  assert.equal(match('https://x.com/devgame/status/1').by, 'address');
  for (const url of ['https://x.com/devgamer/status/1', 'https://www.patreon.com/posts/123', 'https://eve.example/review', 'https://blog.example/a'])
    assert.equal(match(url), null, url);
  assert.equal(match(`https://www.youtube.com/watch?v=${video}`, 'https://www.youtube.com/@Reviewer'), null);
  // A shared site by its host alone is nobody's.
  assert.equal(withinLink('https://www.patreon.com/posts/1', 'https://www.patreon.com/'), false);
  assert.equal(withinLink('https://devstudio.com/a', 'https://www.devstudio.com'), true);
});

test('неофіційні ресурси: вікі, спільноти, теми з фанартами; тема на F95 — лише як ресурс', () => {
  for (const url of ['https://barbarian.fandom.com/wiki/Main_Page', 'https://wiki.example.org/Game', 'https://example.org/wiki/Game',
    'https://www.reddit.com/r/lastbarbarian/', 'https://discord.gg/abc', 'https://f95zone.to/threads/fan-art.123/'])
    assert.equal(guessKind(url), 'resource', url);
  assert.equal(guessKind('https://www.reddit.com/r/games/comments/1/review'), 'article');
  assert.equal(guessKind('https://site.ua/review'), 'article');
  assert.equal(guessKind(`https://youtu.be/${video}`), 'video');
  assert.ok(materialUrlIssue('https://f95zone.to/threads/fan-art.123/', 'article'));
  assert.equal(materialUrlIssue('https://f95zone.to/threads/fan-art.123/', 'resource'), null);
  // File hosts and Russian resources stay closed to resources too.
  assert.ok(materialUrlIssue('https://mega.nz/folder/x', 'resource'));
  assert.ok(materialUrlIssue('https://game.fandom.ru/wiki/x', 'resource'));

  const base = { id: 'material-00000000-0000-4000-8000-000000000001', gameId: 'g', kind: 'resource', type: 'wiki',
    url: 'https://barbarian.fandom.com/wiki/Main_Page', title: 'Barbarian Wiki', site: 'Fandom', language: 'en', addedAt: '2026-12-09T10:00:00.000Z' };
  assert.ok(materialSchema.safeParse(base).success);
  assert.ok(!materialSchema.safeParse({ ...base, type: 'review' }).success, 'тип статті не підходить ресурсу');
  assert.ok(!materialSchema.safeParse({ ...base, kind: 'article' }).success, 'тип ресурсу не підходить статті');
  assert.ok(!materialSchema.safeParse({ ...base, official: true }).success, 'ресурс розробника — це посилання гри');
});

test('розробник: матеріал стосується або гри, або розробника; «Від розробника» — за його посиланнями, учасниками й студіями', () => {
  const base = { id: 'material-00000000-0000-4000-8000-000000000002', kind: 'resource', type: 'wiki', url: 'https://studio.fandom.com/wiki/Studio',
    title: 'Studio Wiki', site: 'Fandom', language: 'en', addedAt: '2026-12-09T10:00:00.000Z' };
  assert.ok(materialSchema.safeParse({ ...base, developerId: 'studio' }).success);
  assert.ok(!materialSchema.safeParse(base).success, 'ні гри, ні розробника');
  assert.ok(!materialSchema.safeParse({ ...base, gameId: 'g', developerId: 'studio' }).success, 'і гра, і розробник');

  const developers = [
    { id: 'studio', name: 'Studio', links: [{ url: 'https://studio.example/' }] },
    { id: 'ann', name: 'Ann', links: [{ url: 'https://www.youtube.com/@AnnDraws' }] },
    { id: 'team', name: 'Team', links: [{ url: 'https://team.example/' }] },
    { id: 'eve', name: 'Eve', links: [{ url: 'https://eve.example/' }] },
  ];
  const participation = { memberships: [{ personId: 'ann', organizationId: 'studio' }, { personId: 'ann', organizationId: 'team' }] };
  assert.deepEqual(developerOfficialLinks(developers[0], developers, participation).map(link => link.owner), ['розробника Studio', 'учасника Ann']);
  const ann = developerOfficialLinks(developers[1], developers, participation);
  assert.deepEqual(ann.map(link => link.owner), ['розробника Ann', 'студії Studio', 'студії Team']);
  assert.equal(officialMatch({ url: 'https://team.example/blog/ann' }, ann).owner, 'студії Team');
  assert.equal(officialMatch({ url: 'https://eve.example/a' }, ann), null);
});

test('тип «Трейлер» для відео й статей (тизери, показ ігрового процесу)', async () => {
  const { materialTypes } = await import('../scripts/game-materials.mjs');
  assert.equal(materialTypes.trailer, 'Трейлер');
  const item = { id: 'material-00000000-0000-4000-8000-000000000003', gameId: 'g', kind: 'video', type: 'trailer',
    url: `https://www.youtube.com/watch?v=${video}`, title: 'Official Trailer', site: 'YouTube', language: 'en', official: true, addedAt: '2026-12-09T10:00:00.000Z' };
  assert.ok(materialSchema.safeParse(item).success);
  assert.ok(!materialSchema.safeParse({ ...item, kind: 'resource' }).success, 'не для ресурсу');
});

test('схема: прев\'ю лише YouTube, відео YouTube — відео, адреса в канонічному вигляді', () => {
  const base = { id: 'material-00000000-0000-4000-8000-000000000000', gameId: 'g', kind: 'video', type: 'review',
    url: `https://www.youtube.com/watch?v=${video}`, title: 'Огляд', site: 'YouTube', language: 'uk', thumbnail: youTubeThumbnail(video), addedAt: '2026-12-09T10:00:00.000Z' };
  assert.ok(materialSchema.safeParse(base).success);
  assert.ok(!materialSchema.safeParse({ ...base, kind: 'article' }).success);
  assert.ok(!materialSchema.safeParse({ ...base, thumbnail: 'https://evil.example/x.jpg' }).success);
  assert.ok(!materialSchema.safeParse({ ...base, url: `https://youtu.be/${video}` }).success);
  assert.ok(!materialSchema.safeParse({ ...base, language: 'ru' }).success);
  assert.ok(!materialSchema.safeParse({ ...base, kind: 'article', url: 'https://mega.nz/x', thumbnail: undefined }).success);
});

test('панель: підтягнути, зберегти, змінити, видалити; повтор і російськомовне не приймаються', async t => {
  const root = await mkdtemp(join(tmpdir(), 'kkhui-materials-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const original = relative => new URL('../' + relative, import.meta.url);
  await mkdir(join(root, 'src'), { recursive: true });
  await Promise.all([cp(original('scripts'), join(root, 'scripts'), { recursive: true }), cp(original('src/data'), join(root, 'src/data'), { recursive: true })]);
  await symlink(fileURLToPath(original('node_modules')), join(root, 'node_modules'), 'junction');
  await writeFile(join(root, 'src/data/game-materials.json'), '[]\n');
  const stored = async () => JSON.parse(await readFile(join(root, 'src/data/game-materials.json'), 'utf8'));
  const editor = await import(join(root, 'scripts/materials-editor.mjs'));
  const form = fields => new URLSearchParams(fields);
  // The channel of the video is one of the game's own links: the material is marked as the developers'.
  const games = JSON.parse(await readFile(join(root, 'src/data/games.json'), 'utf8'));
  games.find(item => item.id === 'game-001').links.push({ id: 'link-yt', platform: 'youtube', roles: ['community'], label: 'YouTube', url: 'https://www.youtube.com/@GameDev', public: true });
  await writeFile(join(root, 'src/data/games.json'), JSON.stringify(games, null, 2) + '\n');
  const fetcher = async url => String(url).includes('oembed') ? Response.json({ title: 'Відеоогляд гри', author_name: 'Канал', author_url: 'https://www.youtube.com/@gamedev' }) : new Response('');

  await assert.rejects(editor.fetchMaterialDraft(form({ gameId: 'game-001', url: 'https://mega.nz/file/x' }), fetcher), /не додаються/);
  // A thread on F95 is taken as an unofficial resource (a thread without downloads, checked by the editor).
  assert.equal((await editor.fetchMaterialDraft(form({ gameId: 'game-001', url: 'https://f95zone.to/threads/x' }), fetcher)).draft.kind, 'resource');
  const { draft, error } = await editor.fetchMaterialDraft(form({ gameId: 'game-001', url: `https://youtu.be/${video}` }), fetcher);
  assert.equal(error, '');
  assert.deepEqual([draft.url, draft.kind, draft.title, draft.site, draft.author, draft.language],
    [`https://www.youtube.com/watch?v=${video}`, 'video', 'Відеоогляд гри', 'YouTube', 'Канал', 'uk']);
  assert.equal(draft.official, true);
  assert.equal(draft.authorUrl, undefined, 'адреса каналу не зберігається');
  assert.match(await editor.renderMaterialsEditor('token', { draft }), /name="official" value="1" checked> Від розробника[\s\S]*Позначено автоматично: канал збігається з посиланням гри/);
  // A page that tells nothing still gives a draft to fill in by hand.
  const empty = await editor.fetchMaterialDraft(form({ gameId: 'game-001', url: 'https://blog.example/post' }), async () => { throw new Error('мережа недоступна.'); });
  assert.deepEqual([empty.draft.kind, empty.draft.site], ['article', 'blog.example']);
  assert.match(empty.error, /Заповни поля вручну/);

  const fields = { gameId: 'game-001', url: draft.url, title: draft.title, kind: 'video', type: 'review', language: 'uk', site: 'YouTube', author: 'Канал', date: '2026-11-02', note: '', official: '1' };
  assert.equal((await editor.saveMaterial(form(fields))).notice, 'saved');
  let [item] = await stored();
  assert.deepEqual([item.kind, item.type, item.thumbnail, item.note, item.official], ['video', 'review', youTubeThumbnail(video), undefined, true]);
  await assert.rejects(editor.saveMaterial(form(fields)), /уже збережено/);
  await assert.rejects(editor.saveMaterial(form({ ...fields, url: 'https://blog.example/ru', kind: 'article', title: 'Обзор игры, это лучшая новелла' })), /Російськомовні/);

  // Unticking «Від розробника» on a change removes the mark.
  const { official, ...unofficial } = fields;
  await editor.saveMaterial(form({ ...unofficial, id: item.id, type: 'interview', note: 'Про роботу над грою' }));
  const changed = await stored();
  assert.equal(changed[0].official, undefined);
  assert.equal(changed.length, 1);
  assert.deepEqual([changed[0].id, changed[0].type, changed[0].note, changed[0].addedAt], [item.id, 'interview', 'Про роботу над грою', item.addedAt]);
  assert.match(await editor.renderMaterialsEditor('token', { editId: item.id }), /Зміна матеріалу[\s\S]*value="interview" selected/);

  // A fan wiki: recognised as a resource, saved without a date; its type must be a resource type.
  const wiki = await editor.fetchMaterialDraft(form({ gameId: 'game-001', url: 'https://barbarian.fandom.com/wiki/Main_Page' }),
    async () => new Response('<html><head><meta property="og:title" content="Barbarian Wiki"><meta property="og:site_name" content="Fandom"></head></html>'));
  assert.deepEqual([wiki.draft.kind, wiki.draft.type, wiki.draft.title, wiki.draft.site], ['resource', 'wiki', 'Barbarian Wiki', 'Fandom']);
  const wikiFields = { gameId: 'game-001', url: wiki.draft.url, title: 'Barbarian Wiki', kind: 'resource', type: 'wiki', language: 'en', site: 'Fandom' };
  await assert.rejects(editor.saveMaterial(form({ ...wikiFields, type: 'review' })), /не підходить/);
  await assert.rejects(editor.saveMaterial(form({ ...wikiFields, official: '1' })), /ресурс розробника/);
  await editor.saveMaterial(form(wikiFields));
  assert.ok((await stored()).some(entry => entry.kind === 'resource' && entry.type === 'wiki' && !entry.date));
  // A thread on F95 is accepted only as a resource.
  await assert.rejects(editor.saveMaterial(form({ ...wikiFields, url: 'https://f95zone.to/threads/game.1/', kind: 'article', type: 'review' })), /не додаються/);
  await editor.saveMaterial(form({ ...wikiFields, url: 'https://f95zone.to/threads/fan-art.2/', title: 'Fan art thread', type: 'fanart', site: 'F95zone' }));
  for (const entry of (await stored()).filter(entry => entry.kind === 'resource')) await editor.saveMaterial(form({ delete: entry.id }));
  // A wiki article about a studio: the subject is a developer, the panel lists it under the developer.
  const developerId = JSON.parse(await readFile(join(root, 'src/data/developers.json'), 'utf8'))[0].id;
  const studio = await editor.fetchMaterialDraft(form({ subject: `developer:${developerId}`, url: 'https://studios.fandom.com/wiki/Studio' }),
    async () => new Response('<meta property="og:title" content="Studio — Wiki"><meta property="og:site_name" content="Fandom">'));
  assert.deepEqual([studio.draft.developerId, studio.draft.gameId, studio.draft.kind], [developerId, undefined, 'resource']);
  const saved = await editor.saveMaterial(form({ subject: `developer:${developerId}`, url: studio.draft.url, title: 'Studio — Wiki', kind: 'resource', type: 'wiki', language: 'en', site: 'Fandom' }));
  assert.equal(saved.subject, `developer:${developerId}`);
  const page = await editor.renderMaterialsEditor('token', { subject: saved.subject });
  assert.match(page, /Збережені матеріали: розробник/);
  assert.match(page, /Studio — Wiki/);
  await assert.rejects(editor.saveMaterial(form({ subject: 'developer:nobody', url: 'https://a.fandom.com/wiki/A', title: 'A', kind: 'resource', type: 'wiki', language: 'en', site: 'Fandom' })), /Обери гру чи розробника/);
  const studioItem = (await stored()).find(entry => entry.developerId === developerId);
  assert.ok(studioItem && !studioItem.gameId);
  await editor.saveMaterial(form({ delete: studioItem.id }));
  assert.equal((await editor.saveMaterial(form({ delete: item.id }))).notice, 'deleted');
  assert.deepEqual(await stored(), []);
});

test('сторінка гри: вітрина відео, список статей, одна кнопка «Показати всі» без JavaScript', async () => {
  const source = await readFile(new URL('../src/components/GameMaterials.astro', import.meta.url), 'utf8');
  assert.match(source, /<ul class="videos">/);
  assert.match(source, /const heading = developerId \? 'Матеріали про розробника' : 'Матеріали про гру';/);
  assert.match(source, />\{heading\} <span class="count">/);
  // The same blocks on a developer's page.
  const developerPage = await readFile(new URL('../src/pages/developers/[slug].astro', import.meta.url), 'utf8');
  assert.match(developerPage, /<GameMaterials developerId=\{developer\.id\} \/>/);
  assert.match(developerPage, /<GameResources slot="after" developerId=\{developer\.id\} \/>\s*<\/PageSidebar>/);
  // The note about others' content lives on «Про каталог» and «Правовласникам», not under the heading.
  assert.doesNotMatch(source, /class="lead"/);
  assert.match(await readFile(new URL('../src/pages/about.astro', import.meta.url), 'utf8'), /За зміст сторонніх матеріалів каталог не відповідає/);
  assert.match(source, /<ul class="articles">/);
  assert.equal(source.match(/<label class="more"/g).length, 1);
  assert.match(source, /class="more-toggle"[^>]*type="checkbox"/);
  assert.match(source, /target="_blank" rel="noopener noreferrer"/);
  // Videos are not embedded: a click opens them on YouTube.
  assert.doesNotMatch(source, /<iframe/);
  // The developers' own materials are marked in both the showcase and the list.
  assert.equal(source.match(/item\.official && <span class="official">Від розробника<\/span>/g).length, 2);
  assert.match(await readFile(new URL('../src/pages/games/[slug]/index.astro', import.meta.url), 'utf8'), /<GameNews [^>]*\/>\s*<GameMaterials gameId=\{game\.id\} \/>/);
  // Unofficial resources sit in the sidebar under the game's own resources, not in the materials block.
  assert.match(await readFile(new URL('../src/pages/games/[slug]/index.astro', import.meta.url), 'utf8'), /<GameResources slot="after" gameId=\{game\.id\} \/>\s*<\/PageSidebar>/);
  assert.match(await readFile(new URL('../src/components/GameResources.astro', import.meta.url), 'utf8'), /Неофіційні ресурси/);
});
