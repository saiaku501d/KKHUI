import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
const kit = new URL('../scripts/', import.meta.url);

function cmd(root,command) {
  const args=['--import',pathToFileURL(join(root,'mock.mjs')).href,
    join(root,'scripts','itch-cover-pipeline.mjs'),...command];
  return spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',timeout:30000});
}

test('scan, approve, stable report fingerprint, dry-run, write, duplicate refusal',async()=>{
  const root=await mkdtemp(join(tmpdir(),'itch-covers-test-'));
  for(const d of ['scripts','src/data','data/review']) await mkdir(join(root,d),{recursive:true});
  for (const name of ['itch-cover-lib.mjs','itch-cover-pipeline.mjs','covers-core.mjs','steam-cover-lib.mjs']) {
    await copyFile(new URL(name,kit),join(root,'scripts',name));
  }
  const games=[
    {id:'game-first',title:'Test Game',originalTitle:'Test Game',
      links:[{id:'itch-first',platform:'itch',public:true,roles:['distribution'],url:'https://sample-dev.itch.io/test-game'}]},
    {id:'game-second',title:'Second Game',originalTitle:'Second Game',covers:{local:'/covers/existing.jpg'},links:[]},
  ];
  await writeFile(join(root,'src','data','games.json'),JSON.stringify(games,null,2)+'\n');
  // Intentionally basic validator; actual project validator remains authoritative.
  await writeFile(join(root,'scripts','validate-data.mjs'), `import {readFileSync} from 'node:fs';\nconst g=JSON.parse(readFileSync(process.env.GAMES_JSON_PATH));\nif(!g[0].covers?.itch?.startsWith('https://img.itch.zone/'))process.exit(1);\n`);
  await writeFile(join(root,'mock.mjs'), `globalThis.fetch = async (url, options) => {\nif (url !== 'https://sample-dev.itch.io/test-game') throw new Error('unexpected page URL '+url);\nreturn new Response('<html><head><meta property="og:image" content="https://img.itch.zone/aW1n/test/630x500%23c/cover.jpg"></head></html>',{status:200,headers:{'content-type':'text/html'}});\n};`);
  let result=cmd(root,['scan']); assert.equal(result.status,0,result.stderr);
  const report=JSON.parse(await readFile(join(root,'data/review/itch-cover-candidates.json')));
  assert.equal(report.entries.length,1); assert.equal(report.entries[0].status,'ready');
  result=cmd(root,['approve','--all']); assert.equal(result.status,0,result.stderr);
  // Repeat scan: metadata identical, timestamp changes, decisions remain valid.
  result=cmd(root,['scan']); assert.equal(result.status,0,result.stderr);
  result=cmd(root,['list']); assert.match(result.stdout,/true/);
  result=cmd(root,['apply','--url']); assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/DRY-RUN/);
  assert.equal(JSON.parse(await readFile(join(root,'src/data/games.json')))[0].covers,undefined);
  result=cmd(root,['apply','--url','--write']); assert.equal(result.status,0,result.stderr);
  const applied=JSON.parse(await readFile(join(root,'src/data/games.json')));
  assert.match(applied[0].covers.itch,/^https:\/\/img\.itch\.zone\//);
  assert.deepEqual(applied[1].covers,{local:'/covers/existing.jpg'});
  const log=await readFile(join(root,'data/review/itch-covers-applied.jsonl'),'utf8');
  assert.match(log,/"rightsStatus":"unverified"/);
  result=cmd(root,['apply','--url','--write']); assert.notEqual(result.status,0);
  assert.match(result.stderr,/змінилася|після сканування/);
});
