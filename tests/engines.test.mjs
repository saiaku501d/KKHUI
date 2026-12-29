import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { engineName, engineTone, engineToolsScript, engineWithVersion, hasVersionInName, splitEngine } from '../scripts/engines.mjs';
import { engineVersionChanges } from '../scripts/catalog-edits.mjs';
import { editableFields } from '../scripts/edit-fields.mjs';
import { suggestionToQueue } from '../scripts/suggestions-sync.mjs';
import { suggestionFields } from '../worker/suggestions.js';
import { engineFilterName, getEngineBadge } from '../src/lib/game-engines.ts';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('рушій і версія: «Unreal Engine 4.27» — це Unreal Engine і 4.27; невідомий рушій лишається як є', () => {
  const cases = {
    'Unreal Engine 4.27': ['Unreal Engine', '4.27'], 'UE5': ['Unreal Engine', '5'], 'ue 4.26': ['Unreal Engine', '4.26'],
    'Unreal Engine version 4.27': ['Unreal Engine', '4.27'], 'Ren’Py 8.2.1': ["Ren'Py", '8.2.1'],
    'Unity 2022.3.10f1': ['Unity', '2022.3.10f1'], 'RPG Maker MV': ['RPG Maker', 'MV'], 'rpg maker mz': ['RPG Maker', 'MZ'],
    'GameMaker Studio 2': ['GameMaker', '2'], 'Construct 3': ['Construct', '3'], 'Godot engine 3.5': ['Godot', '3.5'],
  };
  for (const [typed, [engine, version]] of Object.entries(cases)) assert.deepEqual(splitEngine(typed), { engine, version }, typed);
  // Without a version the name stays as typed: saving a game does not rewrite an engine nobody touched.
  for (const typed of ['Unreal Engine', 'renpy', 'RPGM', 'UNIGINE Engine', 'MAZE', 'Unity Hub', 'Godot something']) {
    assert.deepEqual(splitEngine(typed), { engine: typed, version: null }, typed);
    assert.equal(hasVersionInName(typed), false, typed);
  }
  // A version given apart wins; no engine, no version in the name.
  assert.deepEqual(splitEngine('Unreal Engine 4.27', '4.26'), { engine: 'Unreal Engine', version: '4.26' });
  assert.deepEqual(splitEngine('', ''), { engine: null, version: null });
  // The name shown and filtered by: one for all spellings of a known engine.
  assert.deepEqual(['renpy', 'RPGM', 'UE5', 'UNIGINE Engine', 'MAZE', ''].map(engineName), ["Ren'Py", 'RPG Maker', 'Unreal Engine', 'UNIGINE', 'MAZE', null]);
  assert.deepEqual(['UE 4.27', 'RPGM', 'MAZE'].map(engineTone), ['unreal', 'rpgmaker', 'other']);
  assert.equal(engineWithVersion('UE', '4.27'), 'Unreal Engine 4.27');
  assert.equal(engineWithVersion('Unity', ''), 'Unity');
});

test('панель розділяє рушій тим самим кодом, що й сервер', () => {
  const tools = new Function(`${engineToolsScript()}; return engineTools;`)();
  for (const typed of ['Unreal Engine 4.27', 'RPG Maker MZ', 'Unity', 'MAZE']) assert.deepEqual(tools.splitEngine(typed), splitEngine(typed), typed);
  const editor = file('scripts/game-editor.mjs');
  assert.match(editor, /\$\{engineVersionField\(game\.engineVersion\)\}/);
  assert.match(editor, /\$\{engineVersionField\(\)\}/);
  assert.equal(editor.match(/const \{ engine, engineVersion \} = readEngine\(form\);/g).length, 2, 'редагування й нова гра');
  assert.match(editor, /<script type="module" src="\/admin\/engine-editor\.js"><\/script>/);
  assert.match(file('scripts/editor-panel.mjs'), /"\/admin\/engines\.mjs": join\(root, "scripts", "engines\.mjs"\)/);
  assert.match(file('scripts/engine-editor-ui.js'), /import \{splitEngine\} from "\/admin\/engines\.mjs";/);
});

test('версія рушія — поле гри: правки, історія, перевірка даних', () => {
  assert.equal(editableFields.game.engineVersion, 'Версія рушія');
  const games = JSON.parse(file('src/data/games.json'));
  const dir = mkdtempSync(join(tmpdir(), 'engine-version-'));
  try {
    const bad = structuredClone(games);
    bad[0].engine = 'Unreal Engine 4.27';
    bad[1].engine = null;
    bad[1].engineVersion = '5';
    bad[2].engine = 'Unity';
    bad[2].engineVersion = 'x'.repeat(21);
    const path = join(dir, 'games.json');
    writeFileSync(path, JSON.stringify(bad));
    const run = spawnSync(process.execPath, ['scripts/validate-data.mjs'], { encoding: 'utf8', env: { ...process.env, GAMES_JSON_PATH: path } });
    assert.notEqual(run.status, 0);
    const output = run.stdout + run.stderr;
    assert.match(output, /→ 0\.engine[^\n]*Версію рушія вказують окремим полем/);
    assert.match(output, /→ 1\.engineVersion[^\n]*Версія рушія без рушія/);
    assert.match(output, /→ 2\.engineVersion/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('правка з черги: версія з назви рушія йде в окреме поле, і так само в історію', () => {
  const current = { engine: 'Unreal Engine' };
  assert.deepEqual(engineVersionChanges([{ field: 'engine', before: 'Unreal Engine', after: 'Unreal Engine 4.27' }], current),
    [{ field: 'engineVersion', before: undefined, after: '4.27' }], 'рушій той самий — змінюється лише версія');
  assert.deepEqual(engineVersionChanges([{ field: 'engine', before: 'Unity', after: 'UE 5.3' }], { engine: 'Unity', engineVersion: '2022.3' }),
    [{ field: 'engine', before: 'Unity', after: 'Unreal Engine' }, { field: 'engineVersion', before: '2022.3', after: '5.3' }]);
  const plain = [{ field: 'engine', before: 'Unity', after: 'Godot' }];
  assert.equal(engineVersionChanges(plain, { engine: 'Unity' }), plain, 'без версії в назві — як є');
  assert.match(file('scripts/catalog-edits.mjs'), /changes = engineVersionChanges\(changes, current\);/);
  assert.match(file('scripts/catalog-edits.mjs'), /const changes = plan\?\.changes \?\? proposed;/);
});

test('пропозиція відвідувача: «Unreal Engine 4.27» стає рушієм і версією; версія — й окремим полем', () => {
  const game = { id: 'game-a', title: '', originalTitle: 'A', engine: 'Unity', engineVersion: '2022.3', releaseStatus: 'released',
    localization: { uk: 'available', ru: 'unavailable' }, adultContent: { level: 'erotic' }, links: [] };
  const suggest = changes => suggestionToQueue({ id: '7K2MXQ4P', createdAt: '2026-12-11T10:00:00.000Z', gameId: 'game-a', changes }, [game]).edit.changes;
  assert.deepEqual(suggest({ engine: 'Unreal Engine 4.27' }), [
    { field: 'engine', before: 'Unity', after: 'Unreal Engine' }, { field: 'engineVersion', before: '2022.3', after: '4.27' }]);
  // Another engine: the old one's version goes with it.
  assert.deepEqual(suggest({ engine: 'Godot' }), [{ field: 'engine', before: 'Unity', after: 'Godot' }, { field: 'engineVersion', before: '2022.3' }]);
  assert.deepEqual(suggest({ engineVersion: '6000.0' }), [{ field: 'engineVersion', before: '2022.3', after: '6000.0' }]);
  assert.deepEqual(suggest({ engine: 'Unreal Engine 4.27', engineVersion: '4.26' })[1], { field: 'engineVersion', before: '2022.3', after: '4.26' });
  assert.deepEqual(suggestionFields.engineVersion, { label: 'Версія рушія', field: 'engineVersion', kind: 'text', max: 20, optional: true });
  assert.match(file('src/pages/games/[slug]/suggest.astro'), /keys: \['developerIds', 'engine', 'engineVersion'\]/);
  assert.match(file('src/content/pages/guide.md'), /^  engineVersion:\n    hint: /m);
});

test('сайт: фільтр і бейдж картки — за назвою рушія, сторінка гри — з версією; експорт — окремим полем', () => {
  assert.deepEqual(getEngineBadge('UE5'), { label: 'Unreal Engine', tone: 'unreal' });
  assert.deepEqual(getEngineBadge('Unreal Engine', '4.27'), { label: 'Unreal Engine 4.27', tone: 'unreal' });
  assert.equal(getEngineBadge(''), null);
  assert.equal(engineFilterName('RPG Maker MZ'), 'RPG Maker');
  assert.match(file('src/components/GameCatalog.astro'), /const allEngines = \[\.\.\.new Set\(catalogGames\.map\(g => engineFilterName\(g\.engine\)\)/);
  assert.match(file('src/pages/games/[slug]/index.astro'), /getEngineBadge\(extended\.engine, extended\.engineVersion\)/);
  assert.match(file('src/components/GameCard.astro'), /const engine = getEngineBadge\(game\.engine\);/);
  const exportSource = file('src/lib/catalog-export.ts');
  assert.match(exportSource, /\{ id: 'engineVersion', label: 'Версія рушія'/);
  assert.match(exportSource, /engine: engineName\(game\.engine\) \? \[engineName\(game\.engine\)!\] : \[\]/);
});
