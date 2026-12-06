import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, copyFile, writeFile, readFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const kit=fileURLToPath(new URL('../',import.meta.url));
async function setup(){
 const root=await mkdtemp(join(tmpdir(),'excel-details-'));
 for(const name of ['scripts','src/data','data/inbox','data/review','config','data/backups/manual'])await mkdir(join(root,name),{recursive:true});
 for(const name of ['excel-details-core.mjs','preview-excel-details.mjs','approve-excel-details.mjs','apply-excel-details.mjs'])await copyFile(join(kit,'scripts',name),join(root,'scripts',name));
 await copyFile(join(kit,'tests','fixtures','excel-import-matcher.mjs'),join(root,'scripts','excel-import-matcher.mjs'));
 // The CSV fixtures use automatic header detection, independent of the production workbook.
 await writeFile(join(root,'config','excel-details.json'), JSON.stringify({ columns: {} }));
 const games=[
  {id:'game-a',slug:'alpha',title:'Альфа',originalTitle:'Alpha',developerIds:['dev-1'],engine:null,year:null,releaseStatus:'not_collected',genres:[],localization:{uk:'not_collected',ru:'not_collected'},steam:{appId:'123',listingStatus:'present'},links:[]},
  {id:'game-b',slug:'beta',title:'Бета',originalTitle:'Beta',developerIds:['dev-1'],engine:'Unity',year:2025,releaseStatus:'released',genres:[],localization:{uk:'not_collected',ru:'not_collected'},steam:{appId:'234',listingStatus:'present'},links:[]},
 ];
 const developers=[{id:'dev-1',slug:'example',name:'Example Studio',type:'studio',country:'Україна',aliases:[],links:[]}];
 await writeFile(join(root,'src/data/games.json'),JSON.stringify(games,null,2));
 await writeFile(join(root,'src/data/developers.json'),JSON.stringify(developers,null,2));
 await writeFile(join(root,'data/inbox/catalog.csv'),
  'Original title;Steam AppID;Game Engine;Genres;Development Status;Year;Ukrainian localization;itch url\n'+
  'Alpha;123;RenPy;"Пригоди\nДрама";Вийшла;2024;Так;https://alpha.itch.io/game\n'+
  'Beta;234;Godot;Фантастика;Вийшла;2023;Ні;\n'+
  '"<img src=x onerror=alert(1)>";;Unity;Пригоди;Анонсована;2026;Так;\n'
 );
 await writeFile(join(root,'scripts/validate-data.mjs'),`import{readFileSync}from'node:fs';const p=process.env.GAMES_JSON_PATH;if(!p)process.exit(1);const a=JSON.parse(readFileSync(p,'utf8'));if(!Array.isArray(a)||a.some(x=>!Array.isArray(x.links)||!Array.isArray(x.genres)))process.exit(1);`);
 return {root,games};
}
function run(root,file,...args){return spawnSync(process.execPath,[join(root,'scripts',file),...args],{cwd:root,encoding:'utf8',timeout:25000});}
function ok(result){assert.equal(result.status,0,result.stderr+'\n'+result.stdout);}

test('preview, explicit approval, dry-run, write and reject stale application',async()=>{
 const {root,games}=await setup();try{
  ok(run(root,'preview-excel-details.mjs','--file','data/inbox/catalog.csv'));
  const report=JSON.parse(await readFile(join(root,'data/review/excel-details-preview.json'),'utf8'));
  assert.deepEqual(report.summary,{ready:2,review:1,skip:0});
  assert.equal(report.rows[0].changes.find(x=>x.field==='engine').incoming,"Ren'Py");
  assert.deepEqual(report.rows[0].changes.find(x=>x.field==='genres').incoming,['Пригоди','Драма']);
  assert.equal(report.rows[1].status,'ready');
  assert.equal(report.rows[2].status,'review');
  const html=await readFile(join(root,'data/review/excel-details-preview.html'),'utf8');
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(!html.includes('<img src=x onerror=alert(1)>'));
  assert.notEqual(run(root,'approve-excel-details.mjs','approve','--row','4').status,0);
  ok(run(root,'approve-excel-details.mjs','approve','--row','2'));
  ok(run(root,'apply-excel-details.mjs','--source','data/inbox/catalog.csv'));
  assert.deepEqual(JSON.parse(await readFile(join(root,'src/data/games.json'),'utf8')),games);
  ok(run(root,'apply-excel-details.mjs','--source','data/inbox/catalog.csv','--write','--confirm','DETAILS'));
  const updated=JSON.parse(await readFile(join(root,'src/data/games.json'),'utf8'));
  assert.equal(updated[0].engine,"Ren'Py");
  assert.deepEqual(updated[0].genres,['Пригоди','Драма']);
  assert.equal(updated[0].releaseStatus,'released');
  assert.equal(updated[0].localization.uk,'available');
  assert.equal(updated[0].year,2024);
  assert.equal(updated[0].links[0].platform,'itch');
  assert.equal(updated[0].links[0].roles[0],'distribution');
  assert.deepEqual(updated[1],games[1]);
  assert.ok((await readdir(join(root,'data/backups/manual'))).length>=1);
  assert.match(await readFile(join(root,'data/review/excel-details-applied.jsonl'),'utf8'),/"gameId":"game-a"/);
  const repeat=run(root,'apply-excel-details.mjs','--source','data/inbox/catalog.csv','--write','--confirm','DETAILS');
  assert.notEqual(repeat.status,0);
  assert.match(repeat.stderr,/змінилася/);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('prevents overwrite when same game changed after preview',async()=>{
 const {root}=await setup();try{
  ok(run(root,'preview-excel-details.mjs','--file','data/inbox/catalog.csv'));
  ok(run(root,'approve-excel-details.mjs','approve','--row','2'));
  const path=join(root,'src/data/games.json');const games=JSON.parse(await readFile(path,'utf8'));
  games[0].engine='Godot';await writeFile(path,JSON.stringify(games));
  const result=run(root,'apply-excel-details.mjs','--source','data/inbox/catalog.csv');
  assert.notEqual(result.status,0);assert.match(result.stderr,/змінилася/);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('other-game changes do not block approved enrichment',async()=>{
 const {root}=await setup();try{
  ok(run(root,'preview-excel-details.mjs','--file','data/inbox/catalog.csv'));
  ok(run(root,'approve-excel-details.mjs','approve','--row','2'));
  const path=join(root,'src/data/games.json');const games=JSON.parse(await readFile(path,'utf8'));
  games[1].genres=['Нове'];await writeFile(path,JSON.stringify(games));
  ok(run(root,'apply-excel-details.mjs','--source','data/inbox/catalog.csv'));
 }finally{await rm(root,{recursive:true,force:true});}
});

test('rejects source mutation and does not write without confirmation',async()=>{
 const {root}=await setup();try{
  ok(run(root,'preview-excel-details.mjs','--file','data/inbox/catalog.csv'));
  ok(run(root,'approve-excel-details.mjs','approve','--all'));
  assert.notEqual(run(root,'apply-excel-details.mjs','--source','data/inbox/catalog.csv','--write').status,0);
  await writeFile(join(root,'data/inbox/catalog.csv'),'Changed;source\n');
  const result=run(root,'apply-excel-details.mjs','--source','data/inbox/catalog.csv');
  assert.notEqual(result.status,0);assert.match(result.stderr,/Excel змінився/);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('Steam page URL in AppID column also becomes a link candidate',async()=>{
 const {root}=await setup();try{
  await writeFile(join(root,'data/inbox/catalog.csv'), 'Original title;Steam;Engine\nAlpha;https://store.steampowered.com/app/123/Alpha/;Godot\n');
  ok(run(root,'preview-excel-details.mjs','--file','data/inbox/catalog.csv'));
  const report=JSON.parse(await readFile(join(root,'data/review/excel-details-preview.json'),'utf8'));
  assert.equal(report.rows[0].status,'ready');
  assert.ok(report.rows[0].changes.some(x=>x.field==='steamUrl'&&x.kind==='append_link'));
 }finally{await rm(root,{recursive:true,force:true});}
});

test('invalid external links are flagged without import',async()=>{
 const {root}=await setup();try{
  await writeFile(join(root,'data/inbox/catalog.csv'), 'Original title;Steam AppID;official website\nAlpha;123;http://localhost/private\n');
  ok(run(root,'preview-excel-details.mjs','--file','data/inbox/catalog.csv'));
  const report=JSON.parse(await readFile(join(root,'data/review/excel-details-preview.json'),'utf8'));
  assert.equal(report.rows[0].status,'review');
  assert.ok(report.rows[0].issues.some(x=>x.includes('HTTPS')));
 }finally{await rm(root,{recursive:true,force:true});}
});


test('manual catalogue fields take priority, including localization and links',async()=>{
 const {root}=await setup();try{
  const path=join(root,'src/data/games.json');const games=JSON.parse(await readFile(path,'utf8'));
  games[0].engine='Ren\'Py';games[0].year=2024;games[0].releaseStatus='released';
  games[0].genres=['Пригоди'];games[0].localization.uk='unavailable';games[0].localization.ru='unknown';
  games[0].links=[{id:'known-itch',platform:'itch',url:'https://alpha.itch.io/actual-game',roles:['distribution'],label:'itch.io',public:true}];
  await writeFile(path,JSON.stringify(games,null,2));
  await writeFile(join(root,'data/inbox/catalog.csv'),
    'Original title;Steam AppID;Game Engine;Genres;Development Status;Year;Ukrainian localization;Russian localization;itch url\n'+
    'Alpha;123;Unity;Драма;У розробці;2025;Ні;Так;https://alpha.itch.io/old-game\n');
  ok(run(root,'preview-excel-details.mjs','--file','data/inbox/catalog.csv'));
  const report=JSON.parse(await readFile(join(root,'data/review/excel-details-preview.json'),'utf8'));
  assert.equal(report.rows[0].status,'skip');
  assert.deepEqual(report.rows[0].changes,[]);
  assert.deepEqual(report.rows[0].issues,[]);
  assert.deepEqual(report.rows[0].conflicts,[]);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('Excel negative localization without verified evidence is skipped, not reviewed',async()=>{
 const {root}=await setup();try{
  await writeFile(join(root,'data/inbox/catalog.csv'),
    'Original title;Steam AppID;Ukrainian localization\nAlpha;123;Ні\n');
  ok(run(root,'preview-excel-details.mjs','--file','data/inbox/catalog.csv'));
  const report=JSON.parse(await readFile(join(root,'data/review/excel-details-preview.json'),'utf8'));
  assert.equal(report.rows[0].status,'skip');
  assert.deepEqual(report.rows[0].issues,[]);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('repeated identical preview preserves approval despite changing generatedAt timestamp',async()=>{
 const {root}=await setup();try{
  ok(run(root,'preview-excel-details.mjs','--file','data/inbox/catalog.csv'));
  ok(run(root,'approve-excel-details.mjs','approve','--row','2'));
  const prev=join(root,'data/review/excel-details-preview.json');
  const report=JSON.parse(await readFile(prev,'utf8'));
  report.meta.createdAt='2099-01-01T00:00:00.000Z';
  report.meta.catalogGamesSha256='different-whole-file-hash';
  await writeFile(prev,JSON.stringify(report,null,2)+'\n');
  ok(run(root,'approve-excel-details.mjs','list'));
  ok(run(root,'preview-excel-details.mjs','--file','data/inbox/catalog.csv'));
  ok(run(root,'approve-excel-details.mjs','list'));
  const decisions=JSON.parse(await readFile(join(root,'data/review/excel-details-decisions.json'),'utf8'));
  assert.deepEqual(decisions.approvedRows,[2]);
 }finally{await rm(root,{recursive:true,force:true});}
});
