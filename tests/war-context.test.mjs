import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { formatHistoryValue } from '../src/lib/edit-history.ts';
import { warStatusLabels } from '../src/lib/labels.ts';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('воєнний контекст розробника: військовий, загиблий, постраждалий; з джерелом і позначкою «не підтверджено»', () => {
  assert.deepEqual(Object.keys(warStatusLabels), ['military', 'fallen', 'affected']);
  // Named by the state, not the person: no gendered word forms.
  assert.deepEqual(Object.values(warStatusLabels), ['У лавах Сил оборони', "Вічна пам'ять", 'Поранення чи втрати']);
  assert.ok(Object.values(warStatusLabels).every(label => !label.includes('/')));
  const developers = JSON.parse(file('src/data/developers.json'));
  const dir = mkdtempSync(join(tmpdir(), 'war-context-'));
  try {
    const run = list => {
      const path = join(dir, 'developers.json');
      writeFileSync(path, JSON.stringify(list));
      return spawnSync(process.execPath, ['scripts/validate-data.mjs'], { encoding: 'utf8', env: { ...process.env, DEVELOPERS_JSON_PATH: path } });
    };
    const good = structuredClone(developers);
    good[0].war = { status: 'fallen', unconfirmed: true, sourceUrl: 'https://example.org/memory', note: '2022' };
    assert.equal(run(good).status, 0, run(good).stdout);
    const bad = structuredClone(developers);
    bad[0].war = { status: 'hero' };
    bad[1].war = { status: 'military', unconfirmed: false };
    const result = run(bad);
    assert.notEqual(result.status, 0);
    for (const index of [0, 1]) assert.match(result.stdout + result.stderr, new RegExp(`→ ${index}\\.war`), String(index));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('редактор розробника, історія змін і сторінка розробника', () => {
  const editor = file('scripts/developer-editor.mjs');
  assert.equal(editor.match(/\$\{warField\(/g).length, 2, 'у формі розробника й у формі нового');
  assert.match(editor, /name="warUnconfirmed" value="1"/);
  assert.match(file('scripts/edit-fields.mjs'), /war:"Воєнний контекст"/);
  assert.equal(formatHistoryValue('war', { status: 'fallen', unconfirmed: true, note: '2022' }, { developers: new Map(), links: [] }),
    "Вічна пам'ять · не підтверджено · 2022");
  const page = file('src/pages/developers/[slug].astro');
  assert.match(page, /\{war && <p class="war"><WarBadge war=\{war\} \/><\/p>\}/);
  assert.match(page, /const warFacts = war\?\.note \? \[\{ label: 'Війна', value: war\.note \}\] : \[\];/);
  // Each state has its icon, from the site's list (src/lib/icons.ts): a shield, a flame, a heart.
  const badge = file('src/components/WarBadge.astro');
  assert.match(badge, /const icons: Record<string, IconName> = \{ military: 'war-service', fallen: 'war-remembrance', affected: 'war-affected' \};/);
  const registry = file('src/lib/icons.ts');
  for (const name of ['war-service', 'war-remembrance', 'war-affected']) assert.match(registry, new RegExp(`'${name}': \\{ paths: \\['M`), name);
});

test('панель історії: спершу створення правки, окремо — список змін', () => {
  const drawer = file('src/components/EditHistory.astro');
  const create = drawer.indexOf('<section class="create"');
  const list = drawer.indexOf('<h3 class="list-title" data-history-list>Історія змін');
  assert.ok(create > 0 && list > create && drawer.indexOf('<ol>') > list, 'кнопки над списком');
  assert.doesNotMatch(drawer, /<footer>/);
});

test('блок «Пам\'ять і вдячність» — у самому низу головної, рівні плитки, спершу загиблі', () => {
  const home = file('src/pages/index.astro');
  assert.match(home, /<WarMemorial \/>\s*<\/main>/);
  // The blocks of the home page stand apart (the rule must not merge with another one).
  assert.match(home, /\.updates,\s*\.added,\s*\.catalog-news,\s*:global\(\.memorial\) \{\s*margin-top: 56px;/);
  const memorial = file('src/components/WarMemorial.astro');
  assert.match(memorial, /const order = \['fallen', 'military', 'affected'\];/);
  assert.match(memorial, /\{people\.length > 0 && \(/, 'без розробників блоку немає');
  assert.match(memorial, /-webkit-line-clamp: 3/, 'примітка обрізається, повністю — на сторінці розробника');
  assert.match(memorial, /href=\{`\/developers\/\$\{person\.slug\}\/`\}/);
  assert.match(memorial, /Військові, загиблі та постраждалі через війну\./);
  assert.doesNotMatch(memorial, /gamesOf|Ігри:/, 'без рядка з іграми');
  assert.match(memorial, /<WarBadge war=\{person\.war!\} size="small" \/>/);
});

test('підказка воєнного контексту: без подробиць служби', () => {
  const editor = file('scripts/developer-editor.mjs');
  assert.match(editor, /Без подробиць служби \(підрозділ, місце\)/);
  assert.doesNotMatch(editor, /рік або підрозділ/);
});
