#!/usr/bin/env node
// Перевірка (за замовчуванням) і застосування підтверджених рішень Excel.
// Фізичний запис лише з --write --confirm IMPORT --source path.
import { readFile, writeFile, copyFile, rename, rm, mkdir, appendFile, stat } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { resolve, isAbsolute, basename, dirname, join, relative } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ROOT, PATHS, sha, loadPreview, loadDecisions, readJson, buildPlan } from './excel-approval-core.mjs';
const run=promisify(execFile);

function cli(args) {
  const result={write:false, source:null, confirm:null};
  for(let i=0;i<args.length;i++){
    const arg=args[i];
    if(arg==='--write')result.write=true;
    else if(arg==='--source'||arg==='--confirm') {
      if(!args[i+1]||args[i+1].startsWith('--'))throw Error(`Потрібне значення для ${arg}`);
      result[arg.slice(2)]=args[++i];
    } else if(arg==='--help')result.help=true;
    else throw Error(`Невідомий параметр: ${arg}`);
  }
  return result;
}
async function verifySource(source,report) {
  if(!source) throw Error('Потрібно вказати --source з тим самим Excel/CSV, який використовувався для попереднього перегляду.');
  const path=isAbsolute(source)?source:resolve(ROOT,source);
  if(basename(path)!==report.meta.filename) throw Error('Назва вихідного файла не збігається з попереднім переглядом.');
  const info=await stat(path);
  if(!info.isFile()||info.size>15*1024*1024)throw Error('Некоректний вихідний файл або його розмір.');
  const actual=sha(await readFile(path));
  if(actual!==report.meta.sourceSha256)throw Error('Excel/CSV змінився після створення excel-preview.json. Повтори попередній перегляд та підтвердження.');
  return path;
}
async function checkVersions(baseline) {
  for(const [key,path] of [['games',PATHS.games],['developers',PATHS.developers]]) {
    if(sha(await readFile(path,'utf8'))!==baseline[key])throw Error(`${basename(path)} змінився під час підготовки імпорту. Застосування скасовано.`);
  }
}
function uniqueNonce(){return `${process.pid}-${randomBytes(6).toString('hex')}`;}
async function main() {
  const args=cli(process.argv.slice(2));
  if(args.help){console.log('node scripts/apply-excel-import.mjs --source "data/inbox/catalog.xlsx"\nnode scripts/apply-excel-import.mjs --source "data/inbox/catalog.xlsx" --write --confirm IMPORT');return;}
  if(args.write && args.confirm!=='IMPORT')throw Error('Для запису потрібне явне --write --confirm IMPORT.');
  if(!args.write && args.confirm)throw Error('Параметр --confirm використовуй тільки разом із --write.');
  const {report,fingerprint}=await loadPreview();
  const decisions=await loadDecisions(fingerprint);
  const source=await verifySource(args.source,report);
  const [rawGames,rawDevelopers]=await Promise.all([readFile(PATHS.games,'utf8'),readFile(PATHS.developers,'utf8')]);
  const games=JSON.parse(rawGames), developers=JSON.parse(rawDevelopers);
  const {nextGames,nextDevelopers,metrics,operations}=buildPlan(report,decisions,games,developers);
  const changedGames=JSON.stringify(nextGames)!==JSON.stringify(games);
  const changedDevelopers=JSON.stringify(nextDevelopers)!==JSON.stringify(developers);
  console.log(`Джерело: ${relative(ROOT,source)}; рядків: ${report.rows.length}`);
  console.log(`Пропущено: ${metrics.skipped}; нових ігор: ${metrics.createdGames}; доповнених ігор: ${metrics.updatedGames}; нових розробників: ${metrics.createdDevelopers}; без нових зв'язків: ${metrics.unchangedGames}`);
  if(!changedGames&&!changedDevelopers){console.log('Змін у каталозі немає. Запис не потрібний.');return;}
  const baseline={games:sha(rawGames),developers:sha(rawDevelopers)};
  const nonce=uniqueNonce();
  const tempGames=`${PATHS.games}.${nonce}.tmp`, tempDevelopers=`${PATHS.developers}.${nonce}.tmp`;
  const validatorExists=await stat(PATHS.validator).then(s=>s.isFile()).catch(()=>false);
  if(!validatorExists) throw Error('Відсутній scripts/validate-data.mjs; перевірку і застосування зупинено.');
  try {
    await writeFile(tempGames,JSON.stringify(nextGames,null,2)+'\n',{encoding:'utf8',flag:'wx'});
    await writeFile(tempDevelopers,JSON.stringify(nextDevelopers,null,2)+'\n',{encoding:'utf8',flag:'wx'});
    try {
      await run(process.execPath,[PATHS.validator],{
        cwd:ROOT,env:{...process.env,GAMES_JSON_PATH:tempGames,DEVELOPERS_JSON_PATH:tempDevelopers},
        windowsHide:true,timeout:45000,maxBuffer:4*1024*1024,
      });
    } catch (error) {
      throw Error('Повна Zod-валидація не пройдена:\n'+String(error.stderr||error.stdout||error.message));
    }
    console.log('Перевірка каталогу через validate-data.mjs: OK.');
    if(!args.write){console.log('DRY RUN: файли games.json та developers.json НЕ змінено.');return;}
    await checkVersions(baseline);
    await mkdir(PATHS.backups,{recursive:true});
    const stamp=new Date().toISOString().replace(/[:.]/g,'-');
    const backupGames=join(PATHS.backups,`excel-games-${stamp}-${nonce}.json`);
    const backupDevs=join(PATHS.backups,`excel-developers-${stamp}-${nonce}.json`);
    await copyFile(PATHS.games,backupGames);
    await copyFile(PATHS.developers,backupDevs);
    await checkVersions(baseline);
    let committedDev=false, committedGame=false;
    try {
      if(changedDevelopers){await rename(tempDevelopers,PATHS.developers);committedDev=true;}
      if(changedGames){await rename(tempGames,PATHS.games);committedGame=true;}
    } catch(error) {
      // Якщо другий запис не вдався, відновлюємо перший з резервної копії.
      // Ручне відновлення потрібне лише якщо зламається також rollback.
      try {
        if(committedGame)await copyFile(backupGames,PATHS.games);
        if(committedDev)await copyFile(backupDevs,PATHS.developers);
      } catch(rollbackError) {
        throw Error(`ПОМИЛКА ЗАПИСУ І ВІДНОВЛЕННЯ: ${error.message}. Резервні копії: ${backupGames}, ${backupDevs}. Відновлення: ${rollbackError.message}`);
      }
      throw Error(`Імпорт не застосовано, початкові файли відновлено. Причина: ${error.message}`);
    }
    const log={
      at:new Date().toISOString(),source:relative(ROOT,source),sourceSha256:report.meta.sourceSha256,
      previewSha256:fingerprint,decisionsSha256:sha(JSON.stringify(decisions)),metrics,operations,
      before:baseline,
      after:{games:sha(await readFile(PATHS.games,'utf8')),developers:sha(await readFile(PATHS.developers,'utf8'))},
      backups:{games:relative(ROOT,backupGames),developers:relative(ROOT,backupDevs)},
    };
    try {
      await mkdir(dirname(PATHS.audit),{recursive:true});
      await appendFile(PATHS.audit,JSON.stringify(log)+'\n');
    } catch(error){
      console.error(`ВАЖЛИВО: каталоги вже збережено, але журнал не вдалося записати: ${error.message}`);
      process.exitCode=2;
      return;
    }
    console.log('ІМПОРТ ЗАСТОСОВАНО. Резервні копії:',backupGames,backupDevs);
    console.log('Журнал:',PATHS.audit);
  } finally {
    await Promise.all([rm(tempGames,{force:true}),rm(tempDevelopers,{force:true})]);
  }
}
main().catch(error=>{console.error('Помилка застосування Excel:',error.message);process.exitCode=1;});
