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
    await writeFile(join(root, 'scripts', 'validate-data.mjs'), `import{readFileSync}from'node:fs';const g=JSON.parse(readFileSync(process.env.GAMES_JSON_PATH,'utf8'));if(!Array.isArray(g)||!g.every(x=>x.cover===null||typeof x.cover==='string'))process.exit(1);`);
    const games = [
      {id: 'missing', title:'A', cover:'/covers/steam/111-aa.jpg', steam:{appId:111}},
      {id: 'present', title:'B', cover:'/covers/steam/222-bb.jpg', steam:{appId:222}},
      {id: 'remote', title:'C', cover:'https://img.itch.zone/good.png', steam:{appId:333}},
      {id: 'other-local', title:'D', cover:'/covers/manual.png', steam:{appId:444}},
      {id: 'no-appid', title:'E', cover:'/covers/steam/555-aa.jpg', steam:{appId:null}},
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
    assert.equal(current[0].cover,null);
    assert.equal(current[1].cover,games[1].cover);
    assert.equal(current[2].cover,games[2].cover);
    assert.equal(current[3].cover,games[3].cover);
    assert.equal(current[4].cover,games[4].cover);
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
