import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isNewsLink, newsExcerpt, newsLead, newsPlainText, renderNewsMarkup } from '../scripts/news-markup.js';
import { catalogNewsIssues, catalogNewsSchema, newsSlug } from '../scripts/catalog-news-core.mjs';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('розмітка: абзаци, підзаголовок, списки, виділення й посилання', () => {
  const html = renderNewsMarkup('## Цифри\nУ каталозі **66 ігор** і *41 розробник*.\nЩе ==виділення==.\n\n- перший\n- другий з [грою](/games/cradle/)\n\n1. раз\n2. два\nпродовження');
  assert.equal(html, [
    '<h2>Цифри</h2>',
    '<p>У каталозі <strong>66 ігор</strong> і <em>41 розробник</em>.<br>Ще <mark>виділення</mark>.</p>',
    '<ul><li>перший</li><li>другий з <a href="/games/cradle/">грою</a></li></ul>',
    '<ol><li>раз</li><li>два продовження</li></ol>',
  ].join('\n'));
  assert.match(renderNewsMarkup('[Steam](https://store.steampowered.com/)'), /<a href="https:\/\/store\.steampowered\.com\/" target="_blank" rel="noopener noreferrer">Steam<\/a>/);
});

test('розмітка: « -- » між пробілами — довге тире; у словах і адресах — ні', () => {
  assert.equal(renderNewsMarkup('Каталог -- довідник.\n-- репліка\n[гра](/games/a--b/) слово--слово'),
    '<p>Каталог — довідник.<br>— репліка<br><a href="/games/a--b/">гра</a> слово--слово</p>');
  assert.equal(newsPlainText('А -- Б'), 'А — Б');
});

test('уривок — вступ до першого підзаголовка чи списку або все вище межі ---', () => {
  const article = '## Каталог релізнуто\nЦе все.\nДругий рядок.\n\n## Цікавинки\n- **Рушії:** UNIGINE -- Cradle\n- RPG Maker';
  assert.equal(newsLead(article), 'Це все.\nДругий рядок.');
  assert.equal(newsExcerpt(article), 'Це все. Другий рядок.');
  // The break sets the excerpt by hand and is not shown on the page.
  const marked = 'Вступ.\n\n## Цікавинки\n(оновлюватиметься)\n\n---\n\n- пункт';
  assert.equal(newsExcerpt(marked), 'Вступ. (оновлюватиметься)');
  assert.equal(renderNewsMarkup('Анонс.\n---\nДалі.'), '<p>Анонс.</p>\n<p>Далі.</p>');
  // A text that starts with a list has no introduction: the whole text, cut.
  assert.equal(newsExcerpt('- один\n- два', 40), 'один два');
});

test('розмітка: власний HTML і небезпечні посилання — лише текст', () => {
  const html = renderNewsMarkup('<script>alert(1)</script> <b onclick="x">b</b> [зле](javascript:alert(1)) [дані](data:text/html,x) [http](http://a.b/) 2*3*4');
  assert.doesNotMatch(html, /<script|<b |href="javascript|href="data|href="http:/);
  assert.match(html, /&lt;script&gt;/);
  assert.ok(isNewsLink('/developers/x/') && isNewsLink('https://a.b/') && !isNewsLink('//evil.example/') && !isNewsLink('http://a.b/'));
});

test('уривок і простий текст: без розмітки, обрізаний за словом', () => {
  assert.equal(newsPlainText('Вступ.\n## Підсумки\n- **Перший** пункт\n- [гра](/games/x/) ==тут=='), 'Вступ. Перший пункт гра тут');
  assert.equal(newsExcerpt('один два три чотири п’ять шість', 20), 'один два три…');
  assert.equal(newsExcerpt('коротко', 20), 'коротко');
});

test('дані новин: схема, повтори адрес і заборонені посилання; адреса із заголовка', () => {
  const item = { id: 'news-00000000-0000-4000-8000-000000000001', slug: 'tsikavi-fakty', title: 'Цікаві факти', date: '2026-12-10', body: 'Текст', createdAt: '2026-12-10T10:00:00.000Z' };
  assert.ok(catalogNewsSchema.safeParse([item]).success);
  assert.ok(!catalogNewsSchema.safeParse([{ ...item, image: 'x.png' }]).success, 'без зображень і зайвих полів');
  const second = { ...item, id: 'news-00000000-0000-4000-8000-000000000002', body: '[x](javascript:alert(1))' };
  assert.match(catalogNewsIssues([item, second]).join('\n'), /повторюється адреса tsikavi-fakty[\s\S]*javascript/);
  assert.equal(newsSlug('Цікаві факти', [item]), 'tsikavi-fakty-2');
  assert.equal(newsSlug('Цікаві факти', [item], item.id), 'tsikavi-fakty');
  assert.deepEqual(JSON.parse(file('src/data/catalog-news.json')).length >= 0, true);
});

test('сайт: сторінки новин, блок на головній між «Нове в каталозі» й «Оновлення ігор», шапка й карта сайту', () => {
  const home = file('src/pages/index.astro');
  const order = ['id="added-title"', 'id="catalog-news-title"', 'id="updates-title"'].map(marker => home.indexOf(marker));
  assert.ok(order.every(index => index > 0) && order[0] < order[1] && order[1] < order[2], 'порядок блоків');
  assert.match(home, /homeNews\.length > 0 &&/);
  assert.match(home, /href="\/news\/">Усі новини <Icon name="arrow-right" size=\{14\} \/>/);
  assert.match(file('src/layouts/BaseLayout.astro'), /<nav class="service"[\s\S]*?<a href="\/news\/" aria-current=\{current\("\/news"\)\}><Icon name="newspaper" size=\{17\} \/>Новини<\/a>/);
  assert.match(file('src/pages/news/[slug].astro'), /<NewsText body=\{item\.body\} \/>/);
  assert.match(file('src/lib/catalog-news.ts'), /filter\(item => !item\.draft\)/);
  assert.match(file('src/pages/sitemap.xml.ts'), /\/news\/\$\{item\.slug\}\//);
  assert.match(home, /-webkit-line-clamp: 3;/);
  assert.match(file('src/pages/news/index.astro'), /-webkit-line-clamp:4/);
});

test('панель: створити, змінити, чернетка, видалити; помилки з введеним текстом', async (t) => {
  const original = path => new URL(`../${path}`, import.meta.url);
  const root = await mkdtemp(join(tmpdir(), 'kkhui-news-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'src'), { recursive: true });
  await Promise.all([cp(original('scripts'), join(root, 'scripts'), { recursive: true }), cp(original('src/data'), join(root, 'src/data'), { recursive: true })]);
  await symlink(fileURLToPath(original('node_modules')), join(root, 'node_modules'), 'junction');
  await writeFile(join(root, 'src/data/catalog-news.json'), '[]\n');
  const stored = async () => JSON.parse(await readFile(join(root, 'src/data/catalog-news.json'), 'utf8'));
  const editor = await import(join(root, 'scripts/catalog-news-editor.mjs'));
  const form = fields => new URLSearchParams(fields);

  assert.equal((await editor.saveCatalogNews(form({ title: 'Цікаві факти про каталог', date: '2026-12-10', body: 'У каталозі **66 ігор**.\n\n- перша\n- друга' }))).notice, 'saved');
  let [item] = await stored();
  assert.deepEqual([item.slug, item.draft, item.updatedAt], ['tsikavi-fakty-pro-kataloh', undefined, undefined]);
  assert.match(item.id, /^news-/);

  await editor.saveCatalogNews(form({ id: item.id, title: 'Нова назва', date: '2026-12-11', body: 'Інший текст', draft: '1' }));
  const [changed] = await stored();
  assert.deepEqual([changed.slug, changed.title, changed.draft, changed.createdAt], ['tsikavi-fakty-pro-kataloh', 'Нова назва', true, item.createdAt], 'адреса не змінюється');
  assert.ok(changed.updatedAt);

  await assert.rejects(editor.saveCatalogNews(form({ title: 'Новость', date: '2026-12-10', body: 'Это новость о каталоге, которую мы пишем по-русски.' })), /Російськомовні/);
  await assert.rejects(editor.saveCatalogNews(form({ title: 'Без тексту', date: '2026-12-10', body: '' })), /заголовок і текст/);
  await assert.rejects(editor.saveCatalogNews(form({ title: 'Погане посилання', date: '2026-12-10', body: '[x](javascript:alert(1))' })), /лише сторінки сайту/);

  const page = await editor.renderCatalogNewsEditor('token', { editId: item.id });
  assert.match(page, /Змінити новину[\s\S]*value="Нова назва"[\s\S]*name="draft" value="1" checked/);
  assert.match(page, /<span class="draft-mark">чернетка<\/span>/);
  assert.match(page, /<script type="module" src="\/catalog-news-editor\/ui\.js"><\/script>/);
  assert.match(page, /data-break title="Межа уривка/);
  assert.match(page, /<p class="excerpt" data-news-excerpt>Інший текст<\/p>/);
  // «Гра чи розробник»: every game and developer with its page, as a data block that cannot close the script early.
  assert.match(page, /data-pick title="Посилання на сторінку гри чи розробника з пошуком">Гра чи розробник<\/button>/);
  const targets = JSON.parse(/<script type="application\/json" id="news-link-targets">([\s\S]*?)<\/script>/.exec(page)[1]);
  const games = JSON.parse(await readFile(join(root, 'src/data/games.json'), 'utf8'));
  const developers = JSON.parse(await readFile(join(root, 'src/data/developers.json'), 'utf8'));
  assert.equal(targets.length, games.length + developers.length);
  assert.ok(targets.some(target => target.kind === 'game' && target.path === `/games/${games[0].slug}/`));
  assert.ok(targets.some(target => target.kind === 'developer' && target.path === `/developers/${developers[0].slug}/`));
  assert.doesNotMatch(/id="news-link-targets">([\s\S]*?)<\/script>/.exec(page)[1], /</);

  await editor.saveCatalogNews(form({ delete: item.id }));
  assert.deepEqual(await stored(), []);
});
