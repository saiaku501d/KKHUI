import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { formatHistoryValue } from '../src/lib/edit-history.ts';
import { adultContentDescriptions, adultContentLabels } from '../src/lib/labels.ts';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('кожна гра має вміст: відверта або еротична, з позначкою «не підтверджено» за потреби', () => {
  const games = JSON.parse(file('src/data/games.json'));
  assert.ok(games.every(game => ['explicit', 'erotic'].includes(game.adultContent?.level)));
  assert.deepEqual(adultContentLabels, { explicit: 'Відверта', erotic: 'Еротична' });
  assert.deepEqual(Object.keys(adultContentDescriptions), Object.keys(adultContentLabels), 'пояснення для кожного рівня');

  const dir = mkdtempSync(join(tmpdir(), 'adult-content-'));
  try {
    const bad = structuredClone(games);
    bad[0].adultContent = { level: 'soft' };
    bad[1].adultContent = { level: 'erotic', unconfirmed: false };
    delete bad[2].adultContent;
    const path = join(dir, 'games.json');
    writeFileSync(path, JSON.stringify(bad));
    const run = spawnSync(process.execPath, ['scripts/validate-data.mjs'], { encoding: 'utf8', env: { ...process.env, GAMES_JSON_PATH: path } });
    assert.notEqual(run.status, 0);
    for (const index of [0, 1, 2]) assert.match(run.stdout + run.stderr, new RegExp(`→ ${index}\\.adultContent`), String(index));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('сторінка гри показує вміст і «Не підтверджено» з поясненням при наведенні', () => {
  const sidebar = file('src/components/GameInfoSidebar.astro');
  assert.match(sidebar, /<span class="info-label">Вміст<\/span>/);
  // The explanation is a hover hint and a section of «Про каталог», not a line under the badges.
  assert.doesNotMatch(sidebar, /<small>\{adultUnconfirmedDescription\}<\/small>/);
  // A short explanation of each level and of «Не підтверджено» shows on hover.
  assert.match(sidebar, /data-level=\{adultContent\.level\} title=\{adultContentDescriptions\[adultContent\.level\]\}/);
  assert.match(sidebar, /data-unconfirmed title=\{adultUnconfirmedDescription\}/);
  assert.match(file('src/pages/about.astro'), /<dt>\{adultUnconfirmedLabel\}<\/dt><dd>\{adultUnconfirmedDescription\}<\/dd>/);
  assert.match(file('src/pages/games/[slug]/index.astro'), /adultContent=\{\(game as any\)\.adultContent\}/);
});

test('каталог: фільтри «Вміст» і «Підтвердження вмісту» окремими групами', () => {
  const catalog = file('src/components/GameCatalog.astro');
  assert.match(catalog, /const filterNames = \[[^\]]*'adult','adultCheck'/);
  assert.match(catalog, /data-adult=\{card\.adult\}/);
  assert.match(catalog, /data-adult-check=\{card\.adultCheck\}/);
  assert.match(catalog, /data-filter-group="adult"/);
  assert.match(catalog, /data-filter-group="adultCheck"/);
  assert.match(catalog, /<label class="option" title=\{adultContentDescriptions\[level\]\}>/);
});

test('редактор і історія змін', () => {
  const editor = file('scripts/game-editor.mjs');
  assert.equal(editor.match(/\$\{adultContentFields\(/g).length, 2, 'у формі гри й у формі нової гри');
  assert.match(editor, /name="adultUnconfirmed" value="1"/);
  // The editor shows the same criteria as the site, from one place.
  assert.match(editor, /import \{ adultContentDescriptions, adultContentLabels, [^}]*\} from "\.\.\/src\/lib\/labels\.ts";/);
  const context = { developers: new Map(), links: [] };
  assert.equal(formatHistoryValue('adultContent', { level: 'erotic', unconfirmed: true }, context), 'Еротична (не підтверджено)');
  assert.equal(formatHistoryValue('adultContent', { level: 'explicit' }, context), 'Відверта');
});
