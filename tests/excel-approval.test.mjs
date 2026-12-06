import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { analyzeRows } from '../scripts/excel-import-matcher.mjs';
import { buildPlan, sha } from '../scripts/excel-approval-core.mjs';
const run=promisify(execFile);
const base=fileURLToPath(new URL('../',import.meta.url));
const game={
 id:'game-old',slug:'old-game',title:'Стара гра',originalTitle:'Old Game',developerIds:['dev-old'],
 releaseStatus:'released',year:2020,genres:[],cover:null,localization:{uk:'not_collected',ru:'not_collected'},
 regionalAvailability:[],steam:{appId:'123',listingStatus:'present'},links:[],
};
const developer={id:'dev-old',slug:'existing',name:'Existing Dev',country:'Україна',type:'person',aliases:[],links:[]};
const newRow={rowNumber:2,title:'Нова гра',originalTitle:'New Game',steamAppId:'555',year:'2025',developerNames:['Existing Dev']};
function reportFor(sourceRows,games=[game],devs=[developer]) {
 const analysis=analyzeRows(sourceRows,games,devs);
 return {meta:{readOnly:true,sourceSha256:'a'.repeat(64),filename:'catalog.csv'},...analysis};
}
const decisionsFor=(rows)=>({rows});

test('підтверджена нова гра використовує існуючого розробника',()=>{
 const report=reportFor([newRow]);
 const d=decisionsFor({'2':{action:'create',developers:[{mode:'existing',id:'dev-old'}]}});
 const {nextGames,nextDevelopers,metrics}=buildPlan(report,d,[game],[developer]);
 assert.equal(nextGames.length,2);
 assert.deepEqual(nextGames[1].developerIds,['dev-old']);
 assert.match(nextGames[1].id,/^game-new-game-[a-f0-9]{16}$/);
 assert.equal(nextGames[1].steam.listingStatus,'unknown');
 assert.equal(nextGames[1].localization.uk,'not_collected');
 assert.equal(metrics.createdGames,1);
 assert.equal(nextDevelopers.length,1);
});
test('новий розробник створюється один раз для двох рядків Excel',()=>{
 const a={...newRow,developerNames:['New Dev']};
 const b={...newRow,rowNumber:3,originalTitle:'Newer Game',title:'Ще нова',steamAppId:'556',developerNames:['New Dev']};
 const report=reportFor([a,b]);
 const choices={'2':{action:'create',developers:[{mode:'new',type:'unknown',country:'Не встановлено'}]},'3':{action:'create',developers:[{mode:'new',type:'unknown',country:'Не встановлено'}]}};
 const {nextGames,nextDevelopers,metrics}=buildPlan(report,decisionsFor(choices),[game],[developer]);
 assert.equal(nextDevelopers.length,2);assert.equal(metrics.createdDevelopers,1);
 assert.equal(nextGames[1].developerIds[0],nextGames[2].developerIds[0]);
 assert.match(nextDevelopers[1].id,/^dev-new-dev-[a-f0-9]{16}$/);
});
test('існуюча гра доповнюється лише розробником, а не іншими полями',()=>{
 const row={rowNumber:2,title:'',originalTitle:'Old Game',steamAppId:'123',year:'2030',developerNames:['New Dev']};
 const report=reportFor([row]);
 const {nextGames,metrics}=buildPlan(report,decisionsFor({'2':{action:'attach',gameId:'game-old',developers:[{mode:'new',type:'person',country:'Не встановлено'}]}}),[game],[developer]);
 assert.equal(nextGames[0].originalTitle,'Old Game');assert.equal(nextGames[0].year,2020);
 assert.equal(nextGames[0].developerIds.length,2);assert.equal(metrics.updatedGames,1);
});
test('непідтверджений або неоднозначний збіг не може бути застосований',()=>{
 const report=reportFor([newRow]);
 assert.throws(()=>buildPlan(report,decisionsFor({}),[game],[developer]),/не переглянуто/);
 assert.throws(()=>buildPlan(report,decisionsFor({'2':{action:'attach',gameId:'game-old',developers:[{mode:'existing',id:'dev-old'}]}}),[game],[developer]),/прив'язка/);
});
test('застаріле зіставлення блокує застосування',()=>{
 const report=reportFor([newRow]);
 const other={...game,id:'game-new-existing',slug:'new-game',title:'Нова гра',originalTitle:'New Game',steam:{appId:'555',listingStatus:'present'}};
 const decision={'2':{action:'create',developers:[{mode:'existing',id:'dev-old'}]}};
 assert.throws(()=>buildPlan(report,decisionsFor(decision),[game,other],[developer]),/каталог змінився/);
});
test('подвійне створення однієї гри блокується',()=>{
 const rows=[newRow,{...newRow,rowNumber:3}];
 const report=reportFor(rows);
 const d={'2':{action:'create',developers:[{mode:'existing',id:'dev-old'}]},'3':{action:'create',developers:[{mode:'existing',id:'dev-old'}]}};
 assert.throws(()=>buildPlan(report,decisionsFor(d),[game],[developer]),/повторюється нова гра/);
});

test('dry-run не змінює файлів, а --write створює записи і резервні копії',async()=>{
 const root=await mkdtemp(join(tmpdir(),'excel-approval-test-'));
 const scriptNames=['excel-approval-core.mjs','apply-excel-import.mjs','excel-import-matcher.mjs','id-utils.mjs'];
 try{
  for(const part of ['scripts','data/review','data/inbox','src/data','data/backups/manual'])await mkdir(join(root,part),{recursive:true});
  for(const name of scriptNames)await copyFile(join(base,'scripts',name),join(root,'scripts',name));
  const csv='name\nNew Game\n';await writeFile(join(root,'data/inbox/catalog.csv'),csv);
  const preview=reportFor([newRow]);preview.meta.sourceSha256=sha(csv);
  await writeFile(join(root,'data/review/excel-preview.json'),JSON.stringify(preview,null,2)+'\n');
  const rawPreview=await readFile(join(root,'data/review/excel-preview.json'),'utf8');
  const decisions={schemaVersion:1,previewSha256:sha(rawPreview),rows:{'2':{action:'create',developers:[{mode:'existing',id:'dev-old'}]}}};
  await writeFile(join(root,'data/review/excel-decisions.json'),JSON.stringify(decisions,null,2)+'\n');
  await writeFile(join(root,'src/data/games.json'),JSON.stringify([game],null,2)+'\n');
  await writeFile(join(root,'src/data/developers.json'),JSON.stringify([developer],null,2)+'\n');
  await writeFile(join(root,'scripts/validate-data.mjs'),`import {readFileSync} from 'node:fs';
const g=JSON.parse(readFileSync(process.env.GAMES_JSON_PATH,'utf8'));
const d=JSON.parse(readFileSync(process.env.DEVELOPERS_JSON_PATH,'utf8'));
if(!Array.isArray(g)||!Array.isArray(d))process.exit(2);
if(g.some(x=>x.developerIds.some(id=>!d.some(y=>y.id===id))))process.exit(3);
`);
  const script=join(root,'scripts/apply-excel-import.mjs');
  const opts=['--source','data/inbox/catalog.csv'];
  const before=await readFile(join(root,'src/data/games.json'),'utf8');
  const dry=await run(process.execPath,[script,...opts],{cwd:root});
  assert.match(dry.stdout,/DRY RUN/);
  assert.equal(await readFile(join(root,'src/data/games.json'),'utf8'),before);
  const actual=await run(process.execPath,[script,...opts,'--write','--confirm','IMPORT'],{cwd:root});
  assert.match(actual.stdout,/ІМПОРТ ЗАСТОСОВАНО/);
  assert.equal(JSON.parse(await readFile(join(root,'src/data/games.json'),'utf8')).length,2);
  const audit=await readFile(join(root,'data/review/excel-import-applied.jsonl'),'utf8');
  assert.equal(audit.trim().split('\n').length,1);
  const rerun=await run(process.execPath,[script,...opts],{cwd:root}).catch(e=>e);
  assert.match(rerun.stderr,/каталог змінився/);
 } finally {await rm(root,{recursive:true,force:true});}
});

test('локальна панель зберігає рішення з CSRF-захистом і безпечно екранує Excel',async()=>{
 const root=await mkdtemp(join(tmpdir(),'excel-approval-http-'));
 let child;
 try{
  for(const part of ['scripts','data/review','src/data'])await mkdir(join(root,part),{recursive:true});
  for(const name of ['excel-approval-core.mjs','review-excel-import.mjs','excel-import-matcher.mjs','id-utils.mjs']){
    await copyFile(join(base,'scripts',name),join(root,'scripts',name));
  }
  const row={...newRow,title:'Нова <script>alert(1)</script> гра'};
  const preview=reportFor([row]);
  await writeFile(join(root,'data/review/excel-preview.json'),JSON.stringify(preview,null,2)+'\n');
  await writeFile(join(root,'src/data/developers.json'),JSON.stringify([developer]));
  child=spawn(process.execPath,[join(root,'scripts/review-excel-import.mjs')],{
    cwd:root,stdio:['ignore','pipe','pipe']
  });
  let ready=false;
  for(let i=0;i<60;i++){
   if(child.exitCode!=null)throw Error('HTTP панель не запустилась.');
   try{const r=await fetch('http://127.0.0.1:4312/row?n=2');if(r.status===200){ready=true;break;}}catch{}
   await new Promise(r=>setTimeout(r,50));
  }
  assert.ok(ready,'HTTP сервер повинен почати приймати запити');
  const raw=await (await fetch('http://127.0.0.1:4312/row?n=2')).text();
  assert.ok(raw.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!raw.includes('<script>alert(1)</script>'));
  const token=raw.match(/name="token" value="([a-f0-9]{64})"/)?.[1];
  assert.ok(token);
  const form=new URLSearchParams({token,rowNumber:'2',action:'create','dev.0.mode':'existing','dev.0.id':'dev-old'});
  const invalid=await fetch('http://127.0.0.1:4312/row/save',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',Origin:'http://evil.example'},body:form});
  assert.equal(invalid.status,403);
  const good=await fetch('http://127.0.0.1:4312/row/save',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',Origin:'http://127.0.0.1:4312'},body:form,redirect:'manual'});
  assert.equal(good.status,303);
  const saved=JSON.parse(await readFile(join(root,'data/review/excel-decisions.json'),'utf8'));
  assert.equal(saved.rows['2'].action,'create');
  assert.equal(saved.rows['2'].developers[0].id,'dev-old');
 } finally {
  child?.kill();
  await rm(root,{force:true,recursive:true});
 }
});
