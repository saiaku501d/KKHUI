import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, copyFile, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const source = fileURLToPath(new URL('../scripts/repair-missing-steam-covers.mjs', import.meta.url));
test('dry-run, safe repair, backup and repeat', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cover-repair-'));
  try {
    for (const dir of ['scripts', 'src/data', 'public/covers/steam']) {
      await mkdir(join(root, dir), {recursive: true});
    }
    await copyFile(source, join(root, 'scripts', 'repair-missing-steam-covers.mjs'));
    for (const name of ['covers-core.mjs', 'steam-cover-lib.mjs', 'itch-cover-lib.mjs'])
      await copyFile(fileURLToPath(new URL(`../scripts/${name}`, import.meta.url)), join(root, 'scripts', name));
    await writeFile(join(root, 'scripts', 'validate-data.mjs'), `import{readFileSync}from'node:fs';const g=JSON.parse(readFileSync(process.env.GAMES_JSON_PATH,'utf8'));if(!Array.isArray(g)||!g.every(x=>x.covers===undefined||typeof x.covers==='object'))process.exit(1);`);
    const games = [
      {id: 'missing', title:'A', covers:{local:'/covers/steam/111-aa.jpg'}, steam:{appId:111}},
      {id: 'present', title:'B', covers:{local:'/covers/steam/222-bb.jpg'}, steam:{appId:222}},
      {id: 'remote', title:'C', covers:{itch:'https://img.itch.zone/good.png'}, steam:{appId:333}},
      {id: 'other-local', title:'D', covers:{local:'/covers/manual.png'}, steam:{appId:444}},
      {id: 'no-appid', title:'E', covers:{local:'/covers/steam/555-aa.jpg'}, steam:{appId:null}},
    ];
    const original = JSON.stringify(games, null, 2)+'\n';
    const p = join(root,'src/data/games.json');
    await writeFile(p,original);
    await writeFile(join(root,'public/covers/steam/222-bb.jpg'),'dummy');
    const run = (...args) => spawnSync(process.execPath,[join(root,'scripts/repair-missing-steam-covers.mjs'),...args],{cwd:root,encoding:'utf8'});
    const dry = run();
    assert.equal(dry.status,0,dry.stderr);
    assert.match(dry.stdout,/DRY-RUN/);
    assert.equal(await readFile(p,'utf8'),original);
    const written = run('--write');
    assert.equal(written.status,0,written.stderr);
    const current = JSON.parse(await readFile(p,'utf8'));
    assert.equal(current[0].covers,undefined);
    for (const index of [1,2,3,4]) assert.deepEqual(current[index].covers,games[index].covers);
    const backupNames = await readdir(join(root, 'data/backups/manual'));
    assert.equal(backupNames.length,1);
    assert.equal(await readFile(join(root,'data/backups/manual',backupNames[0]),'utf8'),original);
    const again = run('--write');
    assert.equal(again.status,0,again.stderr);
    assert.equal((await readdir(join(root, 'data/backups/manual'))).length,1);
  } finally {
    await rm(root,{recursive:true,force:true});
  }
});
