import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {linkRowHtml, readLinkRows} from '../scripts/link-editor.mjs';
import {linkRoles, platformFromUrl} from '../src/lib/platforms.ts';

const newId = 'link-12345678-1234-4234-8234-123456789abc';
const form = fields => new URLSearchParams(fields);

test('платформа визначається за адресою, підпис і ролі — за платформою', () => {
  assert.equal(platformFromUrl('https://creator.itch.io/game'), 'itch');
  assert.equal(platformFromUrl('https://www.patreon.com/c/creator'), 'patreon');
  assert.equal(platformFromUrl('https://x.com/creator'), 'twitter');
  assert.equal(platformFromUrl('https://example.org/'), undefined);
  assert.deepEqual(linkRoles('steam'), ['distribution']);
  assert.deepEqual(linkRoles('website'), ['official']);
  assert.deepEqual(linkRoles('patreon', true), ['distribution', 'support']);
  assert.deepEqual(linkRoles('steam', false), ['other']);
});

test('редактор читає посилання: порожня платформа визначається з адреси, порожній підпис — з платформи', () => {
  const links = readLinkRows(form({
    'links[0].id': 'old-link', 'links[0].url': 'https://t.me/creator', 'links[0].platform': 'tg',
    'links[0].label': 'Канал', 'links[0].public': 'yes',
    'links[3].id': newId, 'links[3].url': 'https://creator.itch.io/game', 'links[3].platform': '',
    'links[3].label': '', 'links[3].public': 'yes', 'links[3].distribution': 'yes',
  }), [{id: 'old-link'}], {distribution: true});
  assert.deepEqual(links, [
    {id: 'old-link', platform: 'telegram', label: 'Канал', url: 'https://t.me/creator', roles: ['community'], public: true},
    {id: newId, platform: 'itch', label: 'itch.io', url: 'https://creator.itch.io/game', roles: ['distribution'], public: true},
  ]);
  assert.throws(() => readLinkRows(form({'links[0].id': 'forged', 'links[0].url': 'https://example.org',
    'links[0].platform': 'website', 'links[0].label': 'Сайт'}), []), /Некоректний новий ID/);
  assert.throws(() => readLinkRows(form({'links[0].id': newId, 'links[0].url': 'https://example.org',
    'links[0].platform': '', 'links[0].label': ''}), []), /Обери платформу/);
});

test('рядок посилання згорнутий, а новий — розгорнутий; перемикач продажу лише для ігор', () => {
  const link = {id: 'a', platform: 'steam', label: 'Steam', url: 'https://store.steampowered.com/app/1/', roles: ['distribution'], public: false};
  const closed = linkRowHtml(link, 0, {attributes: 'data-link-row', removeAttribute: 'data-remove-row', distribution: true});
  assert.match(closed, /^<details class="link-row" data-link-row data-link-editor>/);
  assert.match(closed, /<span data-link-summary>Steam · store\.steampowered\.com\/app\/1\/<\/span>/);
  assert.match(closed, /data-link-hidden>приховане/);
  assert.match(closed, /name="links\[0\]\.distribution" value="yes" data-link-distribution checked/);
  assert.match(closed, /<option value="steam" selected>Steam<\/option>/);
  const open = linkRowHtml({...link, public: true}, 1, {attributes: 'data-dev-link-row', removeAttribute: 'data-dev-remove', open: true});
  assert.match(open, /data-link-editor open>/);
  assert.doesNotMatch(open, /distribution/);
});

test('панель показує зображення аватарів і локальні /avatars/', () => {
  const panel = readFileSync(new URL('../scripts/editor-panel.mjs', import.meta.url), 'utf8');
  assert.match(panel, /img-src 'self' https:\/\/i\.postimg\.cc/);
  assert.match(panel, /url\.pathname\.startsWith\("\/avatars\/"\) && isAllowedDeveloperAvatar\(url\.pathname\)/);
});

test('посилання, що не працює: позначка з датою й приміткою, адреса лишається', () => {
  const base = {'links[0].id': 'old-link', 'links[0].url': 'https://www.patreon.com/creator', 'links[0].platform': 'patreon',
    'links[0].label': 'Patreon', 'links[0].public': 'yes', 'links[0].inactiveSince': '2026-12', 'links[0].inactiveNote': ''};
  const [working] = readLinkRows(form(base), [{id: 'old-link'}]);
  assert.equal(working.inactive, undefined, 'без позначки дата з поля не зберігається');
  const [dead] = readLinkRows(form({...base, 'links[0].inactive': 'yes', 'links[0].inactiveNote': ' Акаунт видалено '}), [{id: 'old-link'}]);
  assert.deepEqual(dead, {id: 'old-link', platform: 'patreon', label: 'Patreon', url: 'https://www.patreon.com/creator',
    roles: ['support'], public: true, inactive: {since: '2026-12', note: 'Акаунт видалено'}});
  assert.throws(() => readLinkRows(form({...base, 'links[0].inactive': 'yes', 'links[0].inactiveSince': 'грудень'}), [{id: 'old-link'}]),
    /з якого часу не працює/);
  const row = linkRowHtml(dead, 0, {attributes: 'data-link-row', removeAttribute: 'data-remove-row'});
  assert.match(row, /name="links\[0\]\.inactive" value="yes" data-link-inactive checked/);
  assert.match(row, /name="links\[0\]\.inactiveNote" maxlength="200" value="Акаунт видалено"/);
});
