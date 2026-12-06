#!/usr/bin/env node
// Dry-run за замовчуванням; запис лише із --write --confirm DETAILS.
import { readFile, writeFile, appendFile, mkdir, copyFile, rename, rm, stat } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { basename, dirname, resolve, relative, join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ROOT, FILES, sha, loadPreview, loadDecisions, applyApproved } from './excel-details-core.mjs';
import { analyzeRows } from './excel-import-matcher.mjs';
const exec=promisify(execFile);
function cli(args){const opts={write:false};for(let i=0;i<args.length;i++){
 if(args[i]==='--write')opts.write=true;
 else if(['--source','--confirm'].includes(args[i])&&args[i+1])opts[args[i++].slice(2)]=args[i];
 else if(args[i]==='--help')opts.help=true;
 else throw Error(`Невідомий параметр ${args[i]}`);
}return opts;}
async function main(){
 const o=cli(process.argv.slice(2));
 if(o.help){console.log('node scripts/apply-excel-details.mjs --source "data/inbox/catalog.xlsx"\nnode scripts/apply-excel-details.mjs --source "data/inbox/catalog.xlsx" --write --confirm DETAILS');return;}
 if(o.write&&o.confirm!=='DETAILS')throw Error('Для запису потрібно --write --confirm DETAILS.');
 if(!o.source)throw Error('Потрібно вказати --source з вихідним Excel.');
 const source=resolve(ROOT,o.source),{report,previewSha256}=await loadPreview();
 if(basename(source)!==report.meta.filename||sha(await readFile(source))!==report.meta.sourceSha256)throw Error('Excel змінився після перегляду. Потрібно повторити перегляд і схвалення.');
 const decisions=await loadDecisions(previewSha256);
 if(!decisions.approvedRows.length){console.log('Схвалених доповнень немає.');return;}
 const raw=await readFile(FILES.games,'utf8');const devs=JSON.parse(await readFile(resolve(ROOT,'src/data/developers.json'),'utf8'));
 const games=JSON.parse(raw);
 const matcher=(row,items,developers)=>analyzeRows([{rowNumber:1,developerNames:[],...row}],items,developers).rows[0].gameMatch;
 const {next,operations}=applyApproved(report,decisions,games,devs,matcher);
 if(!operations.length){console.log('Змін немає.');return;}
 const nonce=`${process.pid}-${randomBytes(6).toString('hex')}`,tmp=`${FILES.games}.${nonce}.tmp`;
 try{
  await writeFile(tmp,JSON.stringify(next,null,2)+'\n',{flag:'wx'});
  try{await exec(process.execPath,[FILES.validator],{cwd:ROOT,env:{...process.env,GAMES_JSON_PATH:tmp},timeout:45000,maxBuffer:4*1024*1024,windowsHide:true});}
  catch(e){throw Error('Zod-валідація не пройдена:\n'+String(e.stderr||e.stdout||e.message));}
  console.log(`Перевірено через Zod: ${operations.length} ігор, змінено полів/посилань: ${operations.reduce((n,x)=>n+x.fields.length,0)}`);
  console.table(operations.map(x=>({рядок:x.rowNumber,гра:x.gameId,поля:x.fields.join(', ')})));
  if(!o.write){console.log('DRY-RUN: games.json НЕ змінено.');return;}
  if(sha(await readFile(FILES.games,'utf8'))!==sha(raw))throw Error('games.json змінився до запису. Застосування скасоване.');
  await mkdir(FILES.backups,{recursive:true});
  const stamp=new Date().toISOString().replace(/[:.]/g,'-');
  const backup=join(FILES.backups,`excel-details-games-${stamp}-${nonce}.json`);
  await copyFile(FILES.games,backup);
  if(sha(await readFile(FILES.games,'utf8'))!==sha(raw))throw Error('games.json змінився після створення резервної копії.');
  await rename(tmp,FILES.games);
  try{
   await mkdir(dirname(FILES.audit),{recursive:true});
   await appendFile(FILES.audit,JSON.stringify({at:new Date().toISOString(),source:relative(ROOT,source),sourceSha256:report.meta.sourceSha256,previewSha256,decisionsSha256:sha(JSON.stringify(decisions)),operations,before:sha(raw),after:sha(await readFile(FILES.games,'utf8')),backup:relative(ROOT,backup)})+'\n');
  }catch(e){console.error('КАТАЛОГ ЗБЕРЕЖЕНО, але журнал не записано:',e.message);process.exitCode=2;return;}
  console.log('ЗАПИСАНО. Резервна копія:',relative(ROOT,backup));
 }finally{await rm(tmp,{force:true});}
}
main().catch(e=>{console.error('Помилка доповнення Excel:',e.message);process.exitCode=1;});
