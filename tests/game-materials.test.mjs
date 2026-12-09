import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  canonicalMaterialUrl, materialSchema, materialUrlIssue, officialLinks, officialMatch, parseMaterialPage, readMaterial, withinLink,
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

  await assert.rejects(editor.fetchMaterialDraft(form({ gameId: 'game-001', url: 'https://f95zone.to/threads/x' }), fetcher), /не додаються/);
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

  assert.equal((await editor.saveMaterial(form({ delete: item.id }))).notice, 'deleted');
  assert.deepEqual(await stored(), []);
});

test('сторінка гри: вітрина відео, список статей, одна кнопка «Показати всі» без JavaScript', async () => {
  const source = await readFile(new URL('../src/components/GameMaterials.astro', import.meta.url), 'utf8');
  assert.match(source, /<ul class="videos">/);
  assert.match(source, />Матеріали про гру <span class="count">/);
  // The note about others' content lives in the footer and on «Правовласникам», not under the heading.
  assert.doesNotMatch(source, /class="lead"/);
  assert.match(await readFile(new URL('../src/layouts/BaseLayout.astro', import.meta.url), 'utf8'), /За зміст сторонніх матеріалів каталог не відповідає/);
  assert.match(source, /<ul class="articles">/);
  assert.equal(source.match(/<label class="more"/g).length, 1);
  assert.match(source, /class="more-toggle"[^>]*type="checkbox"/);
  assert.match(source, /target="_blank" rel="noopener noreferrer"/);
  // Videos are not embedded: a click opens them on YouTube.
  assert.doesNotMatch(source, /<iframe/);
  // The developers' own materials are marked in both the showcase and the list.
  assert.equal(source.match(/item\.official && <span class="official">Від розробника<\/span>/g).length, 2);
  assert.match(await readFile(new URL('../src/pages/games/[slug].astro', import.meta.url), 'utf8'), /<GameNews [^>]*\/>\s*<GameMaterials gameId=\{game\.id\} \/>/);
});
