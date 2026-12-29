import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import warningStandards from '../src/data/warning-standards.json' with {type: 'json'};
import {steamAppIdFromLinks, steamAppIdsOfLinks} from '../scripts/steam-cover-lib.mjs';

const link = (url, id = url) => ({id, url, platform: 'steam', label: 'Steam', roles: ['distribution'], public: true});

test('AppID береться з єдиного посилання на сторінку Steam, якою не володіє інша гра', () => {
  assert.deepEqual(steamAppIdsOfLinks([
    link('https://store.steampowered.com/app/3669040/Our_Red_String/'), link('https://store.steampowered.com/app/3669040/'),
    link('https://store.steampowered.com/search/?term=x'), {url: 'https://creator.itch.io/game'},
  ]), ['3669040']);
  const games = [{id: 'remake', steam: {appId: '1602920'}}];
  assert.equal(steamAppIdFromLinks([link('https://store.steampowered.com/app/3669040/')], games, 'self'), '3669040');
  assert.equal(steamAppIdFromLinks([link('https://store.steampowered.com/app/1602920/')], games, 'self'), null);
  assert.equal(steamAppIdFromLinks([link('https://store.steampowered.com/app/1602920/')], games, 'remake'), '1602920');
  assert.equal(steamAppIdFromLinks([link('https://store.steampowered.com/app/1/'), link('https://store.steampowered.com/app/2/')], []), null);
  assert.equal(steamAppIdFromLinks([], []), null);
});

test('перевірка даних не пропускає гру з посиланням на Steam без AppID', async t => {
  const root = await mkdtemp(join(tmpdir(), 'kkhui-steam-links-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  await mkdir(join(root, 'src/data'), {recursive: true});
  const write = (name, data) => writeFile(join(root, 'src/data', name), JSON.stringify(data));
  const game = (id, appId, url) => ({
    id, slug: id, title: id, originalTitle: id, developerIds: [], releaseStatus: 'announced', year: null, genres: [], adultContent: {level: 'explicit'},
    localization: {uk: 'not_collected', ru: 'not_collected'}, regionalAvailability: [],
    steam: {appId, listingStatus: appId ? 'unknown' : 'not_collected'}, links: [link(url, `link-${id}`)],
  });
  await Promise.all([
    write('developers.json', []), write('project-links.json', []), write('catalog-events.json', []), write('evidence.json', []),
    write('warning-claims.json', []), write('warning-standards.json', warningStandards),
    write('participation.json', {memberships: [], credits: []}), write('edit-history.json', []), write('edit-milestones.json', []), write('rejected-edits.json', []),
  ]);
  const run = games => write('games.json', games).then(() => spawnSync(process.execPath,
    [fileURLToPath(new URL('../scripts/validate-data.mjs', import.meta.url))], {cwd: root, encoding: 'utf8'}));
  const missing = await run([game('lia', null, 'https://store.steampowered.com/app/3333940/Lia/')]);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /AppID 3333940.*не заповнено/);
  // A link to another catalog game's Steam page (an original pointing to its remake) is allowed.
  const related = await run([game('remake', '1602920', 'https://store.steampowered.com/app/1602920/'),
    game('original', null, 'https://store.steampowered.com/app/1602920/')]);
  assert.equal(related.status, 0, related.stderr);
});
