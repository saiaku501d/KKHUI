import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const here = fileURLToPath(new URL('.', import.meta.url));
const src = resolve(here, '../scripts');
const sha = data => createHash('sha256').update(data).digest('hex');
const url = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/730/abc/library_600x900.jpg?t=1760000000';

test('approved Steam URL is saved without downloading an image', async () => {
  const root = await mkdtemp(join(tmpdir(), 'steam-url-'));
  try {
    for (const dir of ['src/data', 'scripts', 'data/review']) await mkdir(join(root, dir), {recursive:true});
    for (const name of ['steam-cover-lib.mjs','steam-cover-pipeline.mjs','covers-core.mjs','itch-cover-lib.mjs']) {
      const { copyFile } = await import('node:fs/promises');
      await copyFile(join(src,name),join(root,'scripts',name));
    }
    const games = [{id:'game-1',title:'Demo',originalTitle:'Demo',steam:{appId:730},updatedAt:'2026-01-01'}];
    const gamesText = JSON.stringify(games,null,2)+'\n';
    await writeFile(join(root,'src/data/games.json'),gamesText);
    await writeFile(join(root,'scripts/validate-data.mjs'), `import {readFileSync} from 'node:fs'; const g=JSON.parse(readFileSync(process.env.GAMES_JSON_PATH, 'utf8')); if (!g[0].covers?.steam?.startsWith('https://shared.akamai.steamstatic.com/')) process.exit(1);`);
    const fingerprint = sha(JSON.stringify({id:'game-1',appId:730,cover:null,local:null}));
    const reportText = JSON.stringify({schemaVersion:1,generatedAt:new Date().toISOString(), entries:[{gameId:'game-1',title:'Demo',appId:730,recordFingerprint:fingerprint,sourceUrl:url,assetKey:'library_capsule',status:'ready'}]},null,2)+'\n';
    await writeFile(join(root,'data/review/steam-cover-candidates.json'),reportText);
    await writeFile(join(root,'data/review/steam-cover-decisions.json'),JSON.stringify({schemaVersion:1,reportHash:sha(reportText),approvedGameIds:['game-1'],updatedAt:new Date().toISOString()}));
    const cmd = (...args) => spawnSync(process.execPath, [join(root,'scripts/steam-cover-pipeline.mjs'),...args], {cwd:root,encoding:'utf8'});
    let res = cmd('apply','--url'); assert.equal(res.status,0,res.stderr);
    assert.match(res.stdout,/DRY-RUN/);
    assert.equal(JSON.parse(await readFile(join(root,'src/data/games.json'),'utf8'))[0].covers,undefined);
    res=cmd('apply','--url','--write'); assert.equal(res.status,0,res.stderr);
    assert.deepEqual(JSON.parse(await readFile(join(root,'src/data/games.json'),'utf8'))[0].covers,{steam:url});
    assert.rejects(readdir(join(root,'public/covers/steam')));
    const audit = await readFile(join(root,'data/review/steam-covers-applied.jsonl'),'utf8');
    assert.match(audit, /"storageMode":"steam_url"/);
    assert.match(audit, /"rightsStatus":"unverified"/);
    assert.ok((await readdir(join(root,'data/backups/manual'))).length);
    res=cmd('apply','--url','--write'); assert.notEqual(res.status,0);
  } finally {await rm(root,{recursive:true,force:true});}
});
