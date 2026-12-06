import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, cp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';
import { buildApprovedTagCatalog } from '../scripts/steam-tag-approval-core.mjs';
import {
  addDefinition, updateDefinition, seedDefinitions, setMapping, removeMapping, summarize,
  validateMappings, validateVocabulary, createSteamDisplayRule,
} from '../scripts/tag-dictionary-core.mjs';

const dictionary = () => ({definitions:[{id:'visual-novel',label:'Візуальна новела',group:'format'}],assignments:[{gameId:'g1',tags:[{id:'visual-novel',sources:['steam']}]}]});
const mappings = () => ({mappings:[{steamTagId:3799,tagId:'visual-novel',visible:true}]});
const preview = () => ({schemaVersion:1,checkedAt:'2026-11-21T00:00:00Z',rows:[
  {gameId:'g1',title:'Game One',appId:1234,status:'ready',tags:[{steamTagId:3799,name:'Visual Novel'},{steamTagId:42,name:null}]},
  {gameId:'g2',title:'Game Two',appId:2345,status:'ready',tags:[{steamTagId:42,name:null}]},
  {gameId:'g3',title:'Game Three',appId:3456,status:'missing',tags:[{steamTagId:888,name:'Hidden'}]},
]});

test('додавання визначення зберігає призначення ігор',()=>{
  const original=dictionary();
  const next=addDefinition(original,{id:'multiple-endings',label:'Кілька кінцівок',group:'mechanics'});
  assert.equal(next.definitions.length,2);
  assert.deepEqual(next.assignments,original.assignments);
  assert.equal(original.definitions.length,1);
});
test('не приймає дублікати ID, назв та довільну групу',()=>{
  assert.throws(()=>addDefinition(dictionary(),{id:'visual-novel',label:'Інший',group:'format'}),/існує/);
  assert.throws(()=>addDefinition(dictionary(),{id:'another',label:'ВІЗУАЛЬНА НОВЕЛА',group:'visual'}),/існує/);
  assert.throws(()=>addDefinition(dictionary(),{id:'bad!',label:'Новий',group:'format'}),/ID/);
  assert.throws(()=>addDefinition(dictionary(),{id:'valid',label:'Новий',group:'nsfw'}),/груп/);
});
test('правки ID не змінюють, конфлікт іншої версії не губить дані',()=>{
  const a=dictionary();
  assert.throws(()=>updateDefinition(a,{id:'visual-novel',label:'Нова назва',group:'format',previous:'{}'}),/змінився/);
  const next=updateDefinition(a,{id:'visual-novel',label:'Нова назва',group:'format',previous:JSON.stringify(a.definitions[0])});
  assert.equal(next.definitions[0].id,'visual-novel');
  assert.equal(next.definitions[0].label,'Нова назва');
});
test('рекомендовані визначення повторно не дублюються',()=>{
  const once=seedDefinitions(dictionary());
  assert.ok(once.added>0);
  const twice=seedDefinitions(once.next);
  assert.equal(twice.added,0);
  assert.deepEqual(twice.next,once.next);
});
test('Steam ID зіставляється лише з відомим тегом; заміна захищена',()=>{
  const d=dictionary();
  const m=mappings();
  const next=setMapping(m,d,{steamTagId:'42',tagId:'visual-novel',previous:''});
  assert.equal(next.mappings.length,2);
  assert.throws(()=>setMapping(next,d,{steamTagId:'3799',tagId:'visual-novel',previous:''}),/змінився/);
  assert.throws(()=>setMapping(m,d,{steamTagId:'45',tagId:'unknown',previous:''}),/наявний/);
  assert.deepEqual(removeMapping(next,d,{steamTagId:'42',previous:'visual-novel'}),m);
  assert.doesNotThrow(()=>validateMappings(m,d));
  assert.doesNotThrow(()=>validateVocabulary(d));
});
test('частотність за кількістю унікальних ігор, без вигаданих назв',()=>{
  const s=summarize(preview(),dictionary(),mappings());
  assert.equal(s.candidates[0].steamTagId,42);
  assert.equal(s.candidates[0].usage,2);
  assert.equal(s.candidates[0].name,'#42');
  assert.equal(s.assignedCounts.get('visual-novel'),1);
  assert.equal(s.unassignedCount,1);
  assert.equal(s.observedRows,3);
});

test('українська назва зі словника повторно використовується для Steam ID',()=>{
  const vocabulary = dictionary();
  const state = {vocabulary,mappings:mappings(),preview:preview()};
  const form = {steamTagId:'42',label:' ВІЗУАЛЬНА НОВЕЛА ',group:'format',previous:'',previousReview:''};
  const next = createSteamDisplayRule(state,form,'2026-11-23T00:00:00Z');
  assert.equal(next.vocabulary,vocabulary);
  assert.equal(next.id,'visual-novel');
  assert.equal(next.mappings.mappings.find(item=>item.steamTagId===42).tagId,'visual-novel');
  assert.throws(()=>createSteamDisplayRule(state,{...form,group:'theme'},'2026-11-23T00:00:00Z'),/іншій категорії/);
});

test('переносить локальні зіставлення прихованими й зберігає чинні рішення',async t=>{
  const root=await mkdtemp(join(tmpdir(),'kkhui-tag-migration-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const source=join(root,'old copy');
  const target=join(root,'new copy');
  const dictionaryPath='src/data/catalog-tags.json';
  const mapPath='config/steam-tag-map.json';
  const shown={steamTagId:3799,tagId:'visual-novel',visible:true};
  const original={mappings:[shown],reviewHistory:[{steamTagId:1654,status:'rejected'}]};
  const sourceRules={mappings:[
    {steamTagId:3799,tagId:'vn'},
    {steamTagId:12095,tagId:'content',visible:true},
    {steamTagId:1654,tagId:'vn'},
  ]};
  const sourceVocabulary={definitions:[
    {id:'vn',label:'Новели',group:'format'},
    {id:'content',label:'Сексуальний вміст',group:'theme'},
  ],assignments:[]};
  for(const [dir,words,rules] of [[source,sourceVocabulary,sourceRules],[target,dictionary(),original]]) {
    await mkdir(join(dir,'src/data'),{recursive:true});
    await mkdir(join(dir,'config'),{recursive:true});
    await writeFile(join(dir,dictionaryPath),JSON.stringify(words));
    await writeFile(join(dir,mapPath),JSON.stringify(rules));
  }
  const script=fileURLToPath(new URL('../scripts/migrate-steam-tag-mappings.mjs',import.meta.url));
  const run=(...args)=>execFileSync(process.execPath,[script,source,...args],{cwd:target,encoding:'utf8'});
  const read=async (dir,file)=>JSON.parse(await readFile(join(dir,file),'utf8'));
  assert.match(run(),/Залишено чинне #3799/);
  assert.deepEqual(await read(target,mapPath),original);
  assert.match(run('--write'),/Нових зіставлень: 2/);
  const rules=await read(target,mapPath);
  assert.deepEqual(rules.reviewHistory,original.reviewHistory);
  assert.deepEqual(rules.mappings,[
    {steamTagId:1654,tagId:'vn',visible:false},
    shown,
    {steamTagId:12095,tagId:'content',visible:false},
  ]);
  const updated=await read(target,dictionaryPath);
  assert.equal(updated.definitions.length,3);
  assert.deepEqual(updated.assignments,dictionary().assignments);
  assert.deepEqual(await read(source,mapPath),sourceRules);
  assert.deepEqual(await read(source,dictionaryPath),sourceVocabulary);
  const backup=join(target,'data/backups/manual');
  const [saved]=await readdir(backup);
  assert.deepEqual(await read(join(backup,saved),'steam-tag-map.json'),original);
  assert.match(run('--write'),/Нових зіставлень: 0/);
  assert.deepEqual(await readdir(backup),[saved]);
});

test('локальна HTTP-панель: одне правило для всіх ігор, історія, CSRF і резервна копія',async t=>{
  const root=await mkdtemp(join(tmpdir(),'tag-editor-test-'));
  for (const dir of ['scripts','config','src/data','data/review']) await mkdir(join(root,dir),{recursive:true});
  const scriptsDir=join(root,'scripts');
  const sourceDir=fileURLToPath(new URL('../scripts/',import.meta.url));
  await cp(join(sourceDir,'tag-dictionary-editor.mjs'),join(scriptsDir,'tag-dictionary-editor.mjs'));
  for (const file of ['tag-dictionary-core.mjs','steam-tag-approval-core.mjs','steam-tags-core.mjs']) {
    await cp(join(sourceDir,file),join(scriptsDir,file));
  }
  await writeFile(join(root,'config/steam-tag-map.json'),JSON.stringify(mappings()));
  await writeFile(join(root,'src/data/catalog-tags.json'),JSON.stringify(dictionary()));
  await writeFile(join(root,'data/review/steam-tag-preview.json'),JSON.stringify(preview()));
  const games = preview().rows.map(row=>({id:row.gameId,steam:{appId:row.appId}}));
  await writeFile(join(root,'src/data/games.json'),JSON.stringify(games));
  const child=spawn(process.execPath,[join(scriptsDir,'tag-dictionary-editor.mjs')],{env:{...process.env,TAG_EDITOR_PORT:'0'},stdio:['ignore','pipe','pipe']});
  let serverUrl='';let logs='';
  child.stderr.on('data',x=>logs+=String(x));
  const urlPromise=new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('Server did not start: '+logs)),5000);
    child.stdout.on('data',chunk=>{
      logs+=String(chunk);
      const match=logs.match(/(http:\/\/127\.0\.0\.1:\d+)/);
      if(match){clearTimeout(timeout);resolve(match[1]);}
    });
    child.once('exit',code=>{clearTimeout(timeout);reject(Error(`server exited: ${code} ${logs}`));});
  });
  try {
    serverUrl=await urlPromise;
    const get=await fetch(serverUrl);
    assert.equal(get.status,200);
    const page=await get.text();
    assert.match(page,/Редакторський центр теґів/);
    assert.match(page,/#42/);
    assert.doesNotMatch(page,/ID \(назва латиницею\)|name="id" type="text"/);
    const byGame = await (await fetch(serverUrl+'/?q=Game+Two')).text();
    assert.match(byGame,/steam=42#tag-detail/);
    assert.doesNotMatch(byGame,/<a href="[^"]*q=Game\+Two[^"]*steam=3799/);
    const token=page.match(/name="token" value="([a-f0-9]{64})"/)?.[1];
    assert.ok(token);
    const post=async (args,origin=serverUrl)=>fetch(serverUrl+'/action',{
      method:'POST',redirect:'manual',headers:{'content-type':'application/x-www-form-urlencoded',origin},
      body:new URLSearchParams({token,...args}),
    });
    assert.equal((await post({action:'add',id:'mystery',label:'Таємниця',group:'theme'},'https://example.com')).status,403);
    assert.equal((await post({action:'add',id:'mystery',label:'Таємниця',group:'theme',token:'wrong'})).status,403);
    const r1=await post({action:'add',label:'Світ пригод',group:'theme'});
    assert.equal(r1.status,303);
    const afterAdd=JSON.parse(await readFile(join(root,'src/data/catalog-tags.json')));
    assert.equal(afterAdd.definitions.length,2);
    assert.equal(afterAdd.assignments.length,1);
    assert.match(afterAdd.definitions.find(tag=>tag.label==='Світ пригод').id,/^tag-[a-f0-9-]{36}$/);
    const candidate = {steamTagId:'42',previous:'',previousReview:''};
    const before = await (await fetch(serverUrl+'/?steam=42')).text();
    assert.match(before,/value="create-steam-tag"/);
    assert.match(before,/Зберегти назву/);
    const r2=await post({...candidate,action:'create-steam-tag',label:'Таємниця',group:'theme',note:'Підтверджений <відповідник>'});
    assert.equal(r2.status,303);
    assert.match(r2.headers.get('location'),/steam=42#tag-detail$/);
    const afterMap=JSON.parse(await readFile(join(root,'config/steam-tag-map.json')));
    const id = afterMap.mappings.find(x=>x.steamTagId===42).tagId;
    assert.match(id,/^tag-[a-f0-9-]{36}$/);
    assert.equal((await post({...candidate,action:'create-steam-tag',label:'Застаріле рішення',group:'theme'})).status,400);
    const detail=await (await fetch(serverUrl+'/?steam=42')).text();
    assert.match(detail,/Зіставлено · Приховано · Ігор у звіті: 2 · Ігор із теґом у каталозі: 0/);
    assert.match(detail,/Підтверджений &lt;відповідник&gt;/);
    assert.match(detail,/Game Two/);
    assert.match(await (await fetch(serverUrl+'/?status=rejected')).text(),/Кандидатів не знайдено/);
    // No automatic publication of assignments.
    const finalTags=JSON.parse(await readFile(join(root,'src/data/catalog-tags.json')));
    assert.deepEqual(finalTags.definitions.find(tag=>tag.id===id),{id,label:'Таємниця',group:'theme'});
    assert.ok(!finalTags.definitions.some(tag=>tag.label==='Застаріле рішення'));
    assert.deepEqual(finalTags.assignments,dictionary().assignments);
    const project = mappings=>buildApprovedTagCatalog({preview:preview(),vocabulary:finalTags,mappings,games});
    assert.equal(project(afterMap).added,0);
    assert.equal(afterMap.mappings.find(x=>x.steamTagId===42).visible,false);
    assert.match(await (await fetch(serverUrl+'/?visibility=hidden')).text(),/steam=42#tag-detail/);
    const decision = {...candidate,action:'review-candidate',previous:id,previousReview:afterMap.reviewHistory.at(-1).at};
    assert.equal((await post({...decision,status:'shown'})).status,303);
    const afterShow=JSON.parse(await readFile(join(root,'config/steam-tag-map.json')));
    assert.deepEqual(afterShow.mappings.find(x=>x.steamTagId===42),{steamTagId:42,tagId:id,visible:true});
    assert.equal(project(afterShow).added,2);
    const shown=await (await fetch(serverUrl+'/?steam=42')).text();
    assert.match(shown,/Зіставлено · Показується · Ігор у звіті: 2 · Ігор із теґом у каталозі: 2/);
    assert.equal((await post({...decision,status:'hidden'})).status,400);
    assert.equal((await post({...decision,previousReview:afterShow.reviewHistory.at(-1).at,status:'hidden'})).status,303);
    const afterHide=JSON.parse(await readFile(join(root,'config/steam-tag-map.json')));
    assert.deepEqual(afterHide.mappings.find(x=>x.steamTagId===42),{steamTagId:42,tagId:id,visible:false});
    assert.equal(project(afterHide).added,0);
    await writeFile(join(root,'data/review/steam-tag-preview.json'),JSON.stringify({schemaVersion:1,rows:[]}));
    const older=await (await fetch(serverUrl+'/?steam=42')).text();
    assert.match(older,/Зіставлено · Приховано · Ігор у звіті: 0 · Ігор із теґом у каталозі: 0/);
    assert.match(older,/Підтверджений &lt;відповідник&gt;/);
    const backups=await readdir(join(root,'data/backups/manual'));
    assert.ok(backups.some(x=>x.startsWith('catalog-tags.json.')));
    assert.ok(backups.some(x=>x.startsWith('steam-tag-map.json.')));
    assert.equal((await readFile(join(root,'data/review/tag-dictionary-edits.jsonl'),'utf8')).trim().split('\n').length,5);
  } finally {
    child.kill();
  }
});
