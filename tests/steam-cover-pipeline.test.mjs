import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, cp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { deflateSync } from 'node:zlib';
import { pathToFileURL } from "node:url";

const sourceScripts = resolve(import.meta.dirname, '..', 'scripts');
function crc32(bytes) { let c = 0xffffffff; for (const b of bytes) { c ^= b; for (let k = 0; k < 8; k++)c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return (c ^ 0xffffffff) >>> 0; }
function chunk(name, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const type = Buffer.from(name); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([type, data]))); return Buffer.concat([len, type, data, crc]); }
function png(width, height) { const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2; const line = Buffer.alloc(1 + width * 3); const raw = Buffer.concat(Array.from({ length: height }, () => line)); return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]); }

async function makeFixture() {
  const root = await mkdtemp(join(tmpdir(), 'steam-cover-pipeline-'));
  for (const dir of ['src/data', 'scripts', 'data/review', 'public/covers']) await mkdir(join(root, dir), { recursive: true });
  for (const name of ['steam-cover-lib.mjs', 'steam-cover-pipeline.mjs', 'covers-core.mjs', 'itch-cover-lib.mjs']) await cp(join(sourceScripts, name), join(root, 'scripts', name));
  const games = [
    { id: 'game-1', slug: 'test', title: 'Тестова гра', originalTitle: 'Test', steam: { appId: '730' } },
    { id: 'game-2', slug: 'existing', title: 'Інша гра', originalTitle: 'Existing', covers: { steam: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1091500/existing.jpg' }, steam: { appId: '1091500' } },
  ];
  await writeFile(join(root, 'src/data/games.json'), JSON.stringify(games, null, 2) + '\n');
  // Ізольований валідатор для тесту механізму; не замінює реальний Zod валідатор каталогу.
  await writeFile(join(root, 'scripts/validate-data.mjs'), `import {readFileSync} from 'node:fs';const g=JSON.parse(readFileSync(process.env.GAMES_JSON_PATH,'utf8'));if(!g[0].covers?.steam?.startsWith('https://shared.akamai.steamstatic.com/'))process.exit(1);`);
  const image = png(300, 450);
  await writeFile(join(root, 'image.bin'), image);
  const mock = `import {readFileSync} from 'node:fs';\n` +
    `globalThis.fetch=async (url)=>{if(process.env.STEAM_TEST_BLOCKED==='1')return new Response('',{status:403});if(String(url).includes('IStoreBrowseService'))return new Response(JSON.stringify({response:{store_items:[{appid:730,success:1,assets:{asset_url_format:'steam/apps/730/\\u0024{FILENAME}?t=1760000000',library_capsule_2x:'abc/library_600x900.jpg'}}]}}),{headers:{'content-type':'application/json'}});` +
    `return new Response(readFileSync(${JSON.stringify(join(root, 'image.bin'))}),{headers:{'content-type':'image/png'}});};`;
  // У literal replace нижче вставляємо ${FILENAME}, не JS interpolation у тестовому генераторі.
  await writeFile(join(root, 'mock.mjs'), mock);
  return { root, games };
}

function cmd(root, command, env = {}) {
  const args = [
    "--import",
    pathToFileURL(join(root, "mock.mjs")).href,
    join(root, "scripts", "steam-cover-pipeline.mjs"),
    ...command
  ];

  return spawnSync(process.execPath, args, {
    encoding: "utf8",
    cwd: root,
    env:{...process.env,...env},
    timeout: 20000
  });
}


test('scan, approve, dry-run, write and reject duplicate application', async () => {
  const { root, games } = await makeFixture();
  try {
    let res = cmd(root, ['scan']);
    assert.equal(res.status, 0, res.stderr);
    const preview = await readFile(join(root, 'data/review/steam-cover-preview.html'), 'utf8');
    assert.match(preview, /Тестова гра/);
    assert.doesNotMatch(preview, /Інша гра/); // existing Steam cover skipped
    const report = JSON.parse(await readFile(join(root, 'data/review/steam-cover-candidates.json'), 'utf8'));
    assert.equal(report.entries[0].status, 'ready');
    res = cmd(root, ['approve', '--all']); assert.equal(res.status, 0, res.stderr);
    // Images are not downloaded any more: a Steam cover is kept as its CDN address.
    res = cmd(root, ['apply', '--write']); assert.notEqual(res.status, 0);
    assert.match(res.stderr, /Завантаження файлів прибрано/);
    res = cmd(root, ['apply', '--url']); assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /DRY-RUN/);
    assert.equal(JSON.parse(await readFile(join(root, 'src/data/games.json'), 'utf8'))[0].covers, undefined);
    res = cmd(root, ['apply', '--url', '--write']); assert.equal(res.status, 0, res.stderr);
    const next = JSON.parse(await readFile(join(root, 'src/data/games.json'), 'utf8'));
    assert.match(next[0].covers.steam, /^https:\/\/shared\.akamai\.steamstatic\.com\/store_item_assets\/steam\/apps\/730\//);
    assert.deepEqual(next[1].covers, games[1].covers);
    await assert.rejects(readdir(join(root, 'public/covers/steam')));
    assert.ok((await readdir(join(root, 'data/backups/manual'))).length > 0);
    const audit = await readFile(join(root, 'data/review/steam-covers-applied.jsonl'), 'utf8');
    assert.match(audit, /"rightsStatus":"unverified"/);
    assert.match(audit, /"storageMode":"steam_url"/);
    res = cmd(root, ['apply', '--url', '--write']); assert.notEqual(res.status, 0);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('refresh proposes Steam replacements, preserves decisions on identical and blocked runs', async t => {
  const {root,games} = await makeFixture();
  t.after(() => rm(root,{recursive:true,force:true}));
  const gamesPath = join(root,'src/data/games.json');
  const reportPath = join(root,'data/review/steam-cover-candidates.json');
  const prior = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/730/old.jpg';
  const next = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/730/abc/library_600x900.jpg?t=1760000000';
  games[0].covers = {steam: prior};
  // Only the first game is refreshed here: the second has no AppID.
  games[1].steam = {appId: null};
  await writeFile(gamesPath,JSON.stringify(games));
  await writeFile(join(root,'scripts/validate-data.mjs'),"if (!process.argv.includes('--editor-save')) process.exit(1);");
  const scan = () => cmd(root,['scan','--refresh']);
  let result = scan();
  assert.equal(result.status,0,result.stderr);
  const reportRaw = await readFile(reportPath,'utf8');
  assert.deepEqual(JSON.parse(reportRaw).entries.map(e=>[e.gameId,e.status,e.currentCover,e.sourceUrl]),[
    ['game-1','ready',prior,next],
  ]);
  result = cmd(root,['approve','--game','game-1']);
  assert.equal(result.status,0,result.stderr);
  result = scan();
  assert.equal(result.status,0,result.stderr);
  assert.equal(await readFile(reportPath,'utf8'),reportRaw);
  result = cmd(root,['scan','--refresh'],{STEAM_TEST_BLOCKED:'1'});
  assert.equal(result.status,1);
  assert.match(result.stderr,/403/);
  assert.equal(await readFile(reportPath,'utf8'),reportRaw);
  result = cmd(root,['apply','--url','--write']);
  assert.equal(result.status,0,result.stderr);
  const applied = JSON.parse(await readFile(gamesPath,'utf8'));
  assert.deepEqual(applied[0].covers,{steam: next});
  assert.deepEqual(applied[1],games[1]);
  result = scan();
  assert.equal(result.status,0,result.stderr);
  assert.equal(JSON.parse(await readFile(reportPath,'utf8')).entries[0].status,'unchanged');
});
