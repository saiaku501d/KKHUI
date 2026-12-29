import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import warningStandards from '../src/data/warning-standards.json' with {type: 'json'};

const validator = fileURLToPath(new URL('../scripts/validate-data.mjs', import.meta.url));
const link = (id, url) => ({id, url, platform: 'website', roles: ['other'], label: 'Сайт', public: true});

test('редактор зберігає незмінені старі URL і перевіряє нові поля та зв’язки', async t => {
  const root = await mkdtemp(join(tmpdir(), 'kkhui-editor-validation-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  await mkdir(join(root, 'src/data'), {recursive: true});
  const write = (name, data) => writeFile(join(root, name), JSON.stringify(data));
  const game = {
    id: 'game-demo', slug: 'demo', title: 'Гра', originalTitle: 'Demo', developerIds: ['developer-demo'],
    releaseStatus: 'announced', year: null, genres: [], adultContent: {level: 'explicit'},
    localization: {uk: 'unknown', ru: 'unknown'}, regionalAvailability: [],
    steam: {appId: null, listingStatus: 'unknown'}, links: [],
    dates: {firstKnown: {date: '2025', kind: 'announcement', sourceUrl: 'https://gamesite/thread'}},
  };
  const original = {
    id: 'developer-demo', slug: 'demo', name: 'Demo', type: 'studio', country: 'Україна',
    aliases: [{name: 'Demo Team', platform: 'website', sourceUrl: 'https://gamesite/alias'}],
    links: [link('old-link', 'https://gamesite/profile')],
  };
  await Promise.all([
    write('src/data/games.json', [game]),
    write('src/data/developers.json', [original]),
    write('src/data/project-links.json', []),
    write('src/data/catalog-events.json', []),
    write('src/data/edit-history.json', []),
    write('src/data/edit-milestones.json', []), write('src/data/rejected-edits.json', []),
    write('src/data/evidence.json', []),
    write('src/data/warning-claims.json', []),
    write('src/data/warning-standards.json', warningStandards),
    write('src/data/participation.json', {memberships: [], credits: []}),
  ]);
  const candidate = join(root, 'candidate.json');
  const run = (...args) => spawnSync(process.execPath, [validator, ...args], {
    cwd: root, encoding: 'utf8', env: {...process.env, DEVELOPERS_JSON_PATH: candidate},
  });
  const changed = {
    ...original, avatar: '/avatars/demo.png',
    links: [link('new-link', 'https://example.com/profile'), ...original.links],
    aliases: [{name: 'New Name', platform: 'steam'}, ...original.aliases],
    profile: {about: 'Про студію'},
  };
  await write('candidate.json', [changed]);

  const strict = run();
  assert.equal(strict.status, 1);
  assert.match(strict.stderr, /Помилок: 3/);

  const editor = run('--editor-save');
  assert.equal(editor.status, 0, editor.stderr);
  assert.match(editor.stderr, /старі URL gamesite \(3\)/);
  assert.deepEqual(JSON.parse(await readFile(candidate, 'utf8')), [changed]);

  for (const invalid of [
    {...changed, links: [link('new-link', 'https://gamesite/profile'), ...original.links]},
    {...changed, links: [link('old-link', 'https://gamesite/different')]},
    {...changed, links: [{...original.links[0], platform: 'steam'}]},
    {...changed, avatar: 'https://example.com/avatar.png'},
  ]) {
    await write('candidate.json', [invalid]);
    const result = run('--editor-save');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Invalid URL|Некоректний URL аватара/);
  }
  // Застереження профілю перенесено у твердження, тож старе поле більше не приймається.
  await write('candidate.json', [{...changed, profile: {...changed.profile, warnings: []}}]);
  assert.equal(run('--editor-save').status, 1);
  // «Історію та примітки» прибрано з профілю.
  await write('candidate.json', [{...changed, profile: {...changed.profile, history: ''}}]);
  assert.equal(run('--editor-save').status, 1);

  await write('candidate.json', [changed, {...changed, id: 'developer-other', slug: 'other', links: [changed.links[0]], aliases: []}]);
  const duplicate = run('--editor-save');
  assert.equal(duplicate.status, 1);
  assert.match(duplicate.stderr, /повторюється id "new-link"/);
});
