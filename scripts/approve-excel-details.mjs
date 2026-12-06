#!/usr/bin/env node
// Редакторські рішення щодо додаткових характеристик; games.json не змінюється.
import { writeFile, rename, mkdir } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { dirname } from 'node:path';
import { FILES, loadPreview, loadDecisions } from './excel-details-core.mjs';

function cli(args){
 const [action,...rest]=args;const opts={};
 for(let i=0;i<rest.length;i++){
  if(rest[i]==='--all'){opts.all=true;continue;}
  if(rest[i]==='--row'&&rest[i+1]){opts.row=Number(rest[++i]);continue;}
  throw Error(`Невідомий параметр ${rest[i]}`);
 }
 return {action:action??'list',opts};
}
async function main(){
 const {action,opts}=cli(process.argv.slice(2));
 const {report,previewSha256}=await loadPreview();const decisions=await loadDecisions(previewSha256);
 if(action==='list'){
  console.table(report.rows.map(r=>({рядок:r.rowNumber,гра:r.title.slice(0,42),статус:r.status,дія:decisions.approvedRows.includes(r.rowNumber)?'схвалено':decisions.skippedRows.includes(r.rowNumber)?'пропущено':'немає',полів:r.changes.length,проблем:r.conflicts.length+r.issues.length})));
  return;
 }
 if(!['approve','skip','reset'].includes(action))throw Error('Доступні дії: list, approve --row N, approve --all, skip --row N, reset --row N.');
 if(opts.all&&action!=='approve')throw Error('--all підтримується тільки для approve.');
 if(!opts.all&&(!Number.isInteger(opts.row)||opts.row<1))throw Error('Потрібен --row N.');
 const targets=opts.all?report.rows.filter(r=>r.status==='ready'):report.rows.filter(r=>r.rowNumber===opts.row);
 if(!targets.length)throw Error('Немає відповідних рядків.');
 const approved=new Set(decisions.approvedRows),skipped=new Set(decisions.skippedRows);
 for(const row of targets){
  if(action==='approve'&&row.status!=='ready')throw Error(`Рядок ${row.rowNumber}: потрібна ручна перевірка; змінюй дані в редакторі гри.`);
  approved.delete(row.rowNumber);skipped.delete(row.rowNumber);
  if(action==='approve')approved.add(row.rowNumber);
  if(action==='skip')skipped.add(row.rowNumber);
 }
 decisions.approvedRows=[...approved].sort((a,b)=>a-b);decisions.skippedRows=[...skipped].sort((a,b)=>a-b);
 await mkdir(dirname(FILES.decisions),{recursive:true});
 const temp=FILES.decisions+'.'+randomBytes(6).toString('hex')+'.tmp';
 await writeFile(temp,JSON.stringify(decisions,null,2)+'\n',{flag:'wx'});await rename(temp,FILES.decisions);
 console.log(`Рішення збережено. Схвалено: ${approved.size}; пропущено: ${skipped.size}. Каталог не змінено.`);
}
main().catch(e=>{console.error('Помилка рішення:',e.message);process.exitCode=1;});
