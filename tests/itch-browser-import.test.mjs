import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, copyFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// After installation, the tests and scripts live in the same Astro project.
const kit = fileURLToPath(new URL('../', import.meta.url));
const sourceRoot = kit;
const game = (id, page, covers = undefined) => ({
  id, slug:id, title:`Гра ${id}`, originalTitle:`Game ${id}`,
  ...(covers ? {covers} : {}), links:[{id:`${id}-itch`,url:page,platform:'itch',roles:['distribution'],public:true,label:'itch.io'}],
});
async function project() {
  const root = await mkdtemp(join(tmpdir(),'itch-import-'));
  for (const path of ['scripts','src/data','data/inbox','data/review','data/backups/manual']) {
    await mkdir(join(root,path),{recursive:true});
  }
  for (const name of ['itch-cover-lib.mjs','itch-cover-pipeline.mjs','covers-core.mjs','steam-cover-lib.mjs']) {
    await copyFile(join(sourceRoot,'scripts',name),join(root,'scripts',name));
  }
  await copyFile(join(kit,'scripts','import-itch-cover-urls.mjs'),join(root,'scripts','import-itch-cover-urls.mjs'));
  await writeFile(join(root,'scripts','validate-data.mjs'),`import {readFileSync} from 'node:fs';
const games=JSON.parse(readFileSync(process.env.GAMES_JSON_PATH,'utf8'));
if (!Array.isArray(games)||games.some(g=>typeof g.covers?.itch!=='string')) process.exit(1);\n`);
  return root;
}
function run(root, script, args) {
  return spawnSync(process.execPath,[join(root,'scripts',script),...args],{cwd:root,encoding:'utf8',timeout:20000});
}
function url(id) {return `https://demo.itch.io/${id}`;}
function image(id) {return `https://img.itch.zone/aW1nL2RlbW8=/original/${id}.png`;}

test('browser TSV -> compatible review -> approval -> URL write',async t=>{
  const root=await project();t.after(()=>rm(root,{recursive:true,force:true}));
  await writeFile(join(root,'src/data/games.json'),JSON.stringify([game('one',url('one')),game('two',url('two'))]));
  await writeFile(join(root,'data/inbox/urls.tsv'),`${url('one')}\t${image('one')}\r\n${url('two')}\t${image('two')}\r\n`);
  let r=run(root,'import-itch-cover-urls.mjs',['--file','data/inbox/urls.tsv']);
  assert.equal(r.status,0,r.stderr);
  const report=JSON.parse(await readFile(join(root,'data/review/itch-cover-candidates.json'),'utf8'));
  assert.equal(report.entries.length,2);
  assert.equal(report.entries[0].status,'ready');
  r=run(root,'itch-cover-pipeline.mjs',['approve','--all']);assert.equal(r.status,0,r.stderr);
  r=run(root,'itch-cover-pipeline.mjs',['apply','--url']);assert.equal(r.status,0,r.stderr);
  let catalog=JSON.parse(await readFile(join(root,'src/data/games.json'),'utf8'));
  assert.equal(catalog[0].covers,undefined);
  r=run(root,'itch-cover-pipeline.mjs',['apply','--url','--write']);assert.equal(r.status,0,r.stderr);
  catalog=JSON.parse(await readFile(join(root,'src/data/games.json'),'utf8'));
  assert.deepEqual(catalog[0].covers,{itch:image('one')});
  assert.deepEqual(catalog[1].covers,{itch:image('two')});
  r=run(root,'itch-cover-pipeline.mjs',['apply','--url','--write']);assert.notEqual(r.status,0);
});

test('mismatched itch page does not overwrite previous report',async t=>{
  const root=await project();t.after(()=>rm(root,{recursive:true,force:true}));
  await writeFile(join(root,'src/data/games.json'),JSON.stringify([game('one',url('one'))]));
  const path=join(root,'data/review/itch-cover-candidates.json');
  await writeFile(path,'previous report');
  await writeFile(join(root,'data/inbox/urls.tsv'),`${url('other')}\t${image('other')}\n`);
  const r=run(root,'import-itch-cover-urls.mjs',['--file','data/inbox/urls.tsv']);
  assert.notEqual(r.status,0);
  assert.equal(await readFile(path,'utf8'),'previous report');
});

test('rejects image URL outside itch CDN',async t=>{
  const root=await project();t.after(()=>rm(root,{recursive:true,force:true}));
  await writeFile(join(root,'src/data/games.json'),JSON.stringify([game('one',url('one'))]));
  await writeFile(join(root,'data/inbox/urls.tsv'),`${url('one')}\thttps://bad.example/cover.jpg\n`);
  const r=run(root,'import-itch-cover-urls.mjs',['--file','data/inbox/urls.tsv']);
  assert.notEqual(r.status,0);
});

test('does not overwrite preexisting itch.io cover',async t=>{
  const root=await project();t.after(()=>rm(root,{recursive:true,force:true}));
  await writeFile(join(root,'src/data/games.json'),JSON.stringify([game('one',url('one'),{itch:image('old')})]));
  await writeFile(join(root,'data/inbox/urls.tsv'),`${url('one')}\t${image('one')}\n`);
  const r=run(root,'import-itch-cover-urls.mjs',['--file','data/inbox/urls.tsv']);
  assert.notEqual(r.status,0);
  assert.match(r.stderr,/Немає нових кандидатів/);
});

test('browser TSV supports public itch image URL containing cache version and encoded slash',async t=>{
  const root=await project();t.after(()=>rm(root,{recursive:true,force:true}));
  await writeFile(join(root,'src/data/games.json'),JSON.stringify([game('one',url('one'))]));
  const art='https://img.itch.zone/aW1h%2FZ2Uv/original/cover.png?t=1750000';
  await writeFile(join(root,'data/inbox/urls.tsv'),`${url('one')}\t${art}\n`);
  const r=run(root,'import-itch-cover-urls.mjs',['--file','data/inbox/urls.tsv']);
  assert.equal(r.status,0,r.stderr);
  const report=JSON.parse(await readFile(join(root,'data/review/itch-cover-candidates.json'),'utf8'));
  assert.equal(report.entries[0].sourceUrl,art);
});

test('diagnoses all malformed rows without changing review report',async t=>{
  const root=await project();t.after(()=>rm(root,{recursive:true,force:true}));
  await writeFile(join(root,'src/data/games.json'),JSON.stringify([game('one',url('one'))]));
  const report=join(root,'data/review/itch-cover-candidates.json');
  await writeFile(report,'original report');
  await writeFile(join(root,'data/inbox/urls.tsv'),
    `${url('one')}\thttps://img.itch.zone/cover.svg\n${url('two')}\thttps://other.test/x.jpg\n`);
  const r=run(root,'import-itch-cover-urls.mjs',['--file','data/inbox/urls.tsv']);
  assert.notEqual(r.status,0);
  assert.match(r.stderr,/Рядок 1/);
  assert.match(r.stderr,/Рядок 2/);
  assert.equal(await readFile(report,'utf8'),'original report');
});
