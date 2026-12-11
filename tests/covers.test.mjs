import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  cleanCovers, coverAspect, coverCandidates, coverSourceOf, coversIssues, frameStyle, validLocalCover, withCoverSource,
} from '../scripts/covers-core.mjs';
import { coverEditorFields, readCoversFromForm } from '../scripts/cover-editor.mjs';
import { coverEdits } from '../scripts/catalog-import-edits.mjs';
import { sha256 } from '../scripts/steam-cover-lib.mjs';
import { siteCoverCandidates } from '../src/lib/covers.ts';
import { formatHistoryValue } from '../src/lib/edit-history.ts';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const steam = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/730/library_600x900_2x.jpg?t=1';
const itch = 'https://img.itch.zone/aW1nL2RlbW8=/original/cover.png';
const game = {
  steam: { appId: 730 },
  links: [{ id: 'l', url: 'https://dev.itch.io/game', platform: 'itch', roles: ['distribution'], public: true }],
};

test('джерела обкладинки: авто — локальна, Steam, itch.io; обране — першим, решта — запасні', () => {
  const covers = { local: '/covers/a.png', steam, itch };
  assert.deepEqual(coverCandidates(covers).map(item => item.source), ['local', 'steam', 'itch']);
  assert.deepEqual(coverCandidates({ ...covers, use: 'itch' }).map(item => item.source), ['itch', 'local', 'steam']);
  assert.deepEqual(coverCandidates({ steam, itch }).map(item => item.source), ['steam', 'itch']);
  // A choice of an empty source falls back to the order.
  assert.deepEqual(coverCandidates({ itch, use: 'steam' }).map(item => item.source), ['itch']);
  assert.deepEqual(coverCandidates(undefined), []);
  assert.deepEqual(coverCandidates({ itch, frames: { itch: { x: 20, y: 30, zoom: 1.5 } } })[0].frame, { x: 20, y: 30, zoom: 1.5 });
});

test('кадрування: точка в кадрі й масштаб навколо неї; без кадрування — як раніше, по центру', () => {
  assert.equal(frameStyle(), 'object-position:50% 50%');
  assert.equal(frameStyle({ x: 20, y: 30, zoom: 1.5 }), 'object-position:20% 30%;transform:scale(1.5);transform-origin:20% 30%');
  assert.equal(frameStyle({ x: 10, y: 0, zoom: 1 }), 'object-position:10% 0%');
});

test('сайт: локальна обкладинка з R2, кадрування — у стилі кожного джерела', () => {
  const candidates = siteCoverCandidates({ local: '/covers/My Cover.png', itch, use: 'itch', frames: { itch: { x: 0, y: 40, zoom: 2 } } }, 'https://covers.example.com');
  assert.deepEqual(candidates, [
    { source: 'itch', url: itch, style: 'object-position:0% 40%;transform:scale(2);transform-origin:0% 40%' },
    { source: 'local', url: 'https://covers.example.com/covers/My%20Cover.png', style: 'object-position:50% 50%' },
  ]);
});

test('перевірка: адреси належать грі, вибір і кадрування — лише заповнених джерел', () => {
  assert.deepEqual(coversIssues(undefined, game), []);
  assert.deepEqual(coversIssues({ local: '/covers/a.webp', steam, itch, use: 'steam', frames: { itch: { x: 0, y: 100, zoom: 3 } } }, game), []);
  const issues = coversIssues({ local: '/covers/../x.png', steam: steam.replace('730', '731'), itch, use: 'local', frames: { steam: { x: 50, y: 50, zoom: 4 }, itch: { x: 1 } } }, { steam: { appId: 730 }, links: [] });
  assert.equal(issues.length, 5, issues.join('\n'));
  assert.match(coversIssues({}, game)[0], /без жодного джерела/);
  assert.match(coversIssues({ steam, mystery: 1 }, game)[0], /Невідомі поля/);
  for (const path of ['/covers/a.png', '/covers/steam/730-ab.jpg', '/covers/Noble Seed.png'])
    assert.ok(validLocalCover(path), path);
  for (const path of ['/covers/a.svg', '/avatars/a.png', '/covers/../secret.png', '/covers/a%2Fb.png', 'covers/a.png'])
    assert.ok(!validLocalCover(path), path);
});

test('перенесення старого поля: адреса потрапляє у своє джерело', () => {
  assert.equal(coverSourceOf('/covers/a.png', 730), 'local');
  assert.equal(coverSourceOf(steam, 730), 'steam');
  assert.equal(coverSourceOf(itch, 730), 'itch');
  assert.equal(coverSourceOf('https://example.com/a.png', 730), null);
});

test('очищення: порожні джерела, вибір порожнього й кадр за замовчуванням не зберігаються', () => {
  assert.deepEqual(cleanCovers({ local: ' ', steam, itch: '', use: 'itch', frames: { steam: { x: 50, y: 50, zoom: 1 }, itch: { x: 1, y: 1, zoom: 1 } } }), { steam });
  assert.deepEqual(cleanCovers({ steam, frames: { steam: { x: 33.333, y: 10, zoom: 1.234 } } }), { steam, frames: { steam: { x: 33.3, y: 10, zoom: 1.23 } } });
  assert.equal(cleanCovers({ local: '', steam: '' }), undefined);
  assert.deepEqual(withCoverSource({ local: '/covers/a.png', use: 'local', frames: { local: { x: 10, y: 10, zoom: 1 } } }, 'local', null), undefined);
  assert.deepEqual(withCoverSource({ local: '/covers/a.png' }, 'steam', steam), { local: '/covers/a.png', steam });
});

test('редактор: три поля, вибір джерела, кадрування; збереження перевіряє адреси', () => {
  const html = coverEditorFields({ local: '/covers/a.png', steam, use: 'steam', frames: { steam: { x: 20, y: 30, zoom: 1.5 } } });
  for (const name of ['cover.local', 'cover.steam', 'cover.itch', 'cover.use', 'cover.steam.x', 'cover.steam.y', 'cover.steam.zoom'])
    assert.match(html, new RegExp(`name="${name.replace('.', '\\.')}"`), name);
  assert.match(html, /<option value="steam" selected>/);
  assert.match(html, /data-cover-source="steam" data-shown/);
  assert.match(html, /style="object-position:20% 30%;transform:scale\(1\.5\);transform-origin:20% 30%"/);
  assert.match(coverEditorFields(), /<option value="" selected>Авто/);

  const form = fields => new URLSearchParams({ 'cover.use': '', ...fields });
  assert.deepEqual(readCoversFromForm(form({ 'cover.local': '/covers/a.png', 'cover.itch': itch, 'cover.itch.x': '10', 'cover.itch.y': '50', 'cover.itch.zoom': '1.2' }), game),
    { local: '/covers/a.png', itch, frames: { itch: { x: 10, y: 50, zoom: 1.2 } } });
  assert.equal(readCoversFromForm(form({}), game), undefined);
  assert.throws(() => readCoversFromForm(form({ 'cover.use': 'steam', 'cover.local': '/covers/a.png' }), game), /обране джерело «Steam» порожнє/);
  assert.throws(() => readCoversFromForm(form({ 'cover.steam': steam }), { steam: { appId: 1 }, links: [] }), /Steam CDN для AppID/);
  assert.throws(() => readCoversFromForm(form({ 'cover.local': '/covers/a.png', 'cover.local.zoom': 'abc' }), game), /має бути числом/);
  assert.throws(() => readCoversFromForm(new URLSearchParams({ 'cover.local': '/covers/a.png' }), game), /cover\.use/);
});

test('синхронізація заповнює лише своє джерело й не чіпає локальну обкладинку та вибір', () => {
  const record = { ...game, id: 'g', title: 'Гра', covers: { local: '/covers/a.png', use: 'local' } };
  const report = { generatedAt: '2026-12-08T00:00:00Z', entries: [{
    gameId: 'g', appId: 730, status: 'ready', sourceUrl: steam,
    recordFingerprint: sha256(JSON.stringify({ id: 'g', appId: 730, cover: null, local: '/covers/a.png' })),
  }] };
  const [edit] = coverEdits([record], report, null);
  assert.deepEqual(edit.changes, [{ field: 'covers', before: record.covers, after: { local: '/covers/a.png', steam, use: 'local' } }]);
});

test('історія змін показує джерела, кадр і вибір', () => {
  const context = { developers: new Map(), links: [] };
  assert.equal(formatHistoryValue('covers', { local: '/covers/a.png', itch, use: 'itch', frames: { itch: { x: 10, y: 20, zoom: 1.5 } } }, context),
    `Локальна: /covers/a.png\nitch.io: ${itch} (кадр: 10% × 20%, масштаб 1.5)\nПоказується: itch.io`);
  assert.equal(formatHistoryValue('covers', { steam }, context), `Steam: ${steam}\nПоказується: авто`);
});

test('рамка 2:3 однакова на картках, сторінці гри, головній і в редакторі', () => {
  assert.deepEqual(coverAspect, { width: 2, height: 3 });
  assert.match(file('src/components/GameCard.astro'), /\.cover-link\{[^}]*aspect-ratio:2\/3/);
  assert.match(file('src/pages/games/[slug]/index.astro'), /\.poster\{[^}]*aspect-ratio:2\/3/);
  assert.match(file('src/pages/index.astro'), /\.thumb \{\s*flex: 0 0 46px;\s*height: 69px;/);
  assert.match(file('scripts/cover-editor.mjs'), /aspect-ratio:\$\{coverAspect\.width\}\/\$\{coverAspect\.height\}/);
  // The site falls back to the next source when an image does not load, then to the title placeholder.
  const cover = file('src/components/GameCover.astro');
  assert.match(cover, /data-next=/);
  assert.match(cover, /onerror=\{fallback\}/);
});
