import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { allowedChannels, parseTelegramEmbed, parseTelegramPost, telegramChannelOf } from '../scripts/telegram-news.mjs';

// Telegram's public embed of a post (https://t.me/<channel>/<n>?embed=1), shortened.
const embed = `<div class="tgme_widget_message js-widget_message" data-post="sphenodaileNSFW/497"><div class="tgme_widget_message_bubble">
<div class="tgme_widget_message_author"><a class="tgme_widget_message_owner_name" href="https://t.me/sphenodaileNSFW"><span dir="auto">Sphen</span></a></div>
<div class="tgme_widget_message_text js-message_text" dir="auto">Line one<br/><b>Bold</b> part<br/><br/>Third <a href="https://x.y">link</a></div>
<div class="tgme_widget_message_footer"><span class="tgme_widget_message_meta"><a class="tgme_widget_message_date" href="https://t.me/sphenodaileNSFW/497">
<time datetime="2025-03-04T18:22:31+00:00" class="time">18:22</time></a></span></div></div></div>`;

test('адреса допису Telegram і канал посилання', () => {
  assert.deepEqual(parseTelegramPost('https://t.me/sphenodaileNSFW/497?single'), {channel: 'sphenodaileNSFW', post: '497', url: 'https://t.me/sphenodaileNSFW/497'});
  assert.equal(parseTelegramPost('https://t.me/s/voytsik/12').url, 'https://t.me/voytsik/12');
  for (const bad of ['https://t.me/sphenodaileNSFW', 'http://t.me/a_chan/1', 'https://evil.example/chan/1', 'https://t.me/joinchat/abc']) {
    assert.equal(parseTelegramPost(bad), null, bad);
  }
  assert.equal(telegramChannelOf('https://t.me/SphenodaileNSFW'), 'sphenodailensfw');
});

test('текст і дата допису з вбудованої сторінки', () => {
  assert.deepEqual(parseTelegramEmbed(embed), {text: 'Line one\nBold part\n\nThird link', date: '2025-03-04'});
  assert.deepEqual(parseTelegramEmbed('<div class="tgme_widget_message_photo"></div>'), {text: '', date: null});
});

test('дозволені канали: гри, її розробників, людей з внеском і учасників команд', () => {
  const tg = (id, channel) => ({id, links: [{url: `https://t.me/${channel}`}]});
  const developers = [tg('studio', 'studio_news'), tg('member', 'member_art'), tg('credited', 'credited_dev'), tg('stranger', 'stranger_chan')];
  const game = {id: 'g', developerIds: ['studio'], links: [{url: 'https://t.me/game_chan'}]};
  const participation = {memberships: [{personId: 'member', organizationId: 'studio'}], credits: [{gameId: 'g', personId: 'credited'}]};
  assert.deepEqual([...allowedChannels(game, developers, participation)].sort(), ['credited_dev', 'game_chan', 'member_art', 'studio_news']);
});

test('панель: допис підтягується, зберігається з заголовком, видаляється; чужий канал і повтор не приймаються', async t => {
  const root = await mkdtemp(join(tmpdir(), 'kkhui-news-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const original = relative => new URL('../' + relative, import.meta.url);
  await mkdir(join(root, 'src'), {recursive: true});
  await Promise.all([cp(original('scripts'), join(root, 'scripts'), {recursive: true}), cp(original('src/data'), join(root, 'src/data'), {recursive: true})]);
  await symlink(fileURLToPath(original('node_modules')), join(root, 'node_modules'), 'junction');
  const write = (file, value) => import('node:fs/promises').then(fs => fs.writeFile(join(root, file), JSON.stringify(value, null, 2) + '\n'));
  await write('src/data/game-news-manual.json', []);
  const editor = await import(join(root, 'scripts/news-editor.mjs'));
  const form = fields => new URLSearchParams(fields);
  const fetcher = async url => { assert.equal(String(url), 'https://t.me/sphenodaileNSFW/497?embed=1&mode=tme'); return new Response(embed); };

  const {draft, error} = await editor.fetchNewsDraft(form({gameId: 'game-001', url: 'https://t.me/sphenodaileNSFW/497?single'}), fetcher);
  assert.equal(error, '');
  assert.deepEqual([draft.url, draft.text, draft.date, draft.language], ['https://t.me/sphenodaileNSFW/497', 'Line one\nBold part\n\nThird link', '2025-03-04', 'en']);
  await assert.rejects(editor.fetchNewsDraft(form({gameId: 'game-001', url: 'https://t.me/stranger_chan/1'}), fetcher), /немає серед посилань/);

  const saved = await editor.saveNews(form({gameId: 'game-001', url: draft.url, title: 'Update 0.8', text: draft.text, date: draft.date, kind: 'update', language: 'en'}));
  assert.equal(saved.notice, 'saved');
  const stored = JSON.parse(await readFile(join(root, 'src/data/game-news-manual.json'), 'utf8'));
  assert.deepEqual(stored.map(item => [item.gameId, item.title, item.kind, item.source]), [['game-001', 'Update 0.8', 'update', 'telegram']]);
  await assert.rejects(editor.saveNews(form({gameId: 'game-001', url: draft.url, title: 'Again', text: '', date: draft.date, language: 'en'})), /уже збережено/);
  await assert.rejects(editor.saveNews(form({gameId: 'game-001', url: 'https://t.me/sphenodaileNSFW/498', title: 'x', text: 'Привет, это обновление игры', date: '2025-03-05', language: 'other'})), /Російськомовні/);

  assert.equal((await editor.saveNews(form({delete: stored[0].id}))).notice, 'deleted');
  assert.deepEqual(JSON.parse(await readFile(join(root, 'src/data/game-news-manual.json'), 'utf8')), []);
});
