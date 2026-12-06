#!/usr/bin/env node
// ОКРЕМИЙ перегляд характеристик: не змінює excel-preview.json та рішення базового імпорту.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve, basename, relative } from 'node:path';
import { sha, ROOT, FILES, loadConfig, readWorkbook, prepareRows, escapeHtml } from './excel-details-core.mjs';
import { analyzeRows } from './excel-import-matcher.mjs';

function cli(args){
 const a={};for(let i=0;i<args.length;i++){
  const opt=args[i];if(['--sheets','--columns','--help'].includes(opt)){a[opt.slice(2)]=true;continue;}
  if(!['--file','--config','--sheet','--header-row'].includes(opt))throw Error(`Невідомий параметр ${opt}`);
  if(!args[i+1]||args[i+1].startsWith('--'))throw Error(`Потрібне значення для ${opt}`);
  a[opt.slice(2).replace('-','')]=args[++i];
 }return a;
}
function render(report){
 const entries=report.rows.map(r=>{
  const label=r.status==='ready'?'Готово до підтвердження':r.status==='review'?'Ручна перевірка':'Без нових даних';
  const changes=r.changes.map(x=>`<li><b>${escapeHtml(x.field)}</b>: ${escapeHtml(Array.isArray(x.incoming)?x.incoming.join('; '):x.incoming)}</li>`).join('');
  const conflicts=r.conflicts.map(x=>`<li>${escapeHtml(x.field)}: каталог «${escapeHtml(Array.isArray(x.current)?x.current.join('; '):x.current)}» / Excel «${escapeHtml(x.incoming)}»</li>`).join('');
  const issues=r.issues.map(x=>`<li>${escapeHtml(x)}</li>`).join('');
  return `<tr><td>${r.rowNumber}</td><td><strong>${escapeHtml(r.title)}</strong><small> ${escapeHtml(r.gameId??'—')}</small></td><td><span class="state ${r.status}">${label}</span><div>${escapeHtml(r.gameMatch.reason??'')}</div></td><td>${changes?`<ul>${changes}</ul>`:'—'}</td><td>${conflicts?`<ul>${conflicts}</ul>`:''}${issues?`<ul>${issues}</ul>`:''}</td></tr>`;
 }).join('\n');
 return `<!doctype html><html lang="uk"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Excel — характеристики</title><style>
 :root{color-scheme:dark;font:15px system-ui,sans-serif;background:#10141c;color:#e9edf8}body{max-width:1500px;margin:auto;padding:24px}h1{font-size:1.7rem}p{color:#c4cbdb}table{width:100%;border-collapse:collapse}th,td{border-bottom:1px solid #394152;padding:11px;vertical-align:top;text-align:left}th{background:#202733;position:sticky;top:0}small{display:block;color:#bbc3d3}ul{margin:4px 0;padding-left:18px}li{margin:3px 0;overflow-wrap:anywhere}.state{display:inline-block;padding:4px 8px;border-radius:5px;background:#424957}.ready{background:#26483a;color:#bcefd6}.review{background:#66512b;color:#ffe5ad}strong{overflow-wrap:anywhere}code{color:#c9d5ff}
 </style><h1>Excel — характеристики ігор</h1><p>Файл: ${escapeHtml(report.meta.filename)} · Аркуш: ${escapeHtml(report.meta.sheet)} · Готово: ${report.summary.ready} · Ручна перевірка: ${report.summary.review} · Без нових даних: ${report.summary.skip}</p><p>Це лише попередній перегляд, без запису в каталог. Рішення підтверджуються через <code>approve-excel-details.mjs</code>.</p><table><thead><tr><th>Рядок</th><th>Гра</th><th>Статус</th><th>Запропоновані зміни</th><th>Причини перевірки</th></tr></thead><tbody>${entries}</tbody></table></html>`;
}
async function main(){
 const opts=cli(process.argv.slice(2));
 if(opts.help){console.log('node scripts/preview-excel-details.mjs --file "data/inbox/catalog.xlsx"\nnode scripts/preview-excel-details.mjs --file "data/inbox/catalog.xlsx" --sheets\nnode scripts/preview-excel-details.mjs --file "data/inbox/catalog.xlsx" --columns');return;}
 if(!opts.file)throw Error('Вкажи --file "data/inbox/catalog.xlsx".');
 const file=resolve(ROOT,opts.file),conf=await loadConfig(opts.config?resolve(ROOT,opts.config):undefined);
 if(opts.sheet)conf.sheet=/^\d+$/.test(opts.sheet)?Number(opts.sheet):opts.sheet;
 if(opts.headerrow){const n=Number(opts.headerrow);if(!Number.isInteger(n)||n<1)throw Error('Некоректний --header-row');conf.headerRow=n;}
 const wb=await readWorkbook(file,conf.sheet,opts.sheets);
 if(opts.sheets){console.log('Аркуші:',wb.sheetNames.join(' | '));return;}
 if(opts.columns){console.log(wb.rows[conf.headerRow-1]?.map((x,i)=>`${i+1}: ${String(x??'')}`).join('\n')??'Немає заголовків');return;}
 const games=JSON.parse(await readFile(FILES.games,'utf8'));
 const developers=JSON.parse(await readFile(resolve(ROOT,'src/data/developers.json'),'utf8'));
 const matcher=(raw,items,devs)=>analyzeRows([{rowNumber:1,developerNames:[],...raw}],items,devs).rows[0].gameMatch;
 const {rows,mapping}=prepareRows(wb,conf,games,developers,matcher);
 const summary={ready:rows.filter(r=>r.status==='ready').length,review:rows.filter(r=>r.status==='review').length,skip:rows.filter(r=>r.status==='skip').length};
 const report={schemaVersion:1,meta:{createdAt:new Date().toISOString(),filename:basename(file),sourceSha256:wb.sourceSha256,sheet:wb.sheet,config:conf,mapping:Object.fromEntries(Object.entries(mapping).map(([k,v])=>[k,v.header])),catalogGamesSha256:sha(await readFile(FILES.games,'utf8')),note:'Незалежний перегляд характеристик. Не перезаписує базові рішення імпорту.'},summary,rows};
 await mkdir(dirname(FILES.preview),{recursive:true});
 await writeFile(FILES.preview,JSON.stringify(report,null,2)+'\n','utf8');
 await writeFile(FILES.html,render(report),'utf8');
 console.log(`Файл: ${relative(ROOT,file)}; рядків: ${rows.length}; готово: ${summary.ready}; ручна перевірка: ${summary.review}; без змін: ${summary.skip}`);
 console.log(`Перегляд: ${relative(ROOT,FILES.html)}\nКаталог НЕ змінено.`);
}
main().catch(e=>{console.error('Помилка перегляду:',e.message);process.exitCode=1;});
