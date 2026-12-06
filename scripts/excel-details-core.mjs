import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { resolve, dirname, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeSteamId } from './excel-import-matcher.mjs';

export const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const sha = v => createHash('sha256').update(v).digest('hex');
export const escapeHtml = v => String(v ?? '').replace(/[&<>"']/g, x => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
export const FILES = {
  preview: resolve(ROOT, 'data/review/excel-details-preview.json'),
  html: resolve(ROOT, 'data/review/excel-details-preview.html'),
  decisions: resolve(ROOT, 'data/review/excel-details-decisions.json'),
  games: resolve(ROOT, 'src/data/games.json'),
  validator: resolve(ROOT, 'scripts/validate-data.mjs'),
  backups: resolve(ROOT, 'data/backups/manual'),
  audit: resolve(ROOT, 'data/review/excel-details-applied.jsonl'),
};
export const FIELDS = [
  'title','originalTitle','steamAppId','engine','genres','releaseStatus','year',
  'ukLocalization','ruLocalization','steamUrl','itchUrl','officialUrl',
];
const HEADERS = {
 title:['назва','назва гри','українська назва','назва українською','title','uk title'],
 originalTitle:['оригінальна назва','англійська назва','original title','originaltitle','english title'],
 steamAppId:['steam appid','steam id','appid','steam url','steam','посилання steam'],
 engine:['рушій','ігровий рушій','двигун','engine','game engine'],
 genres:['жанри','жанр','genres','genre'],
 releaseStatus:['статус','статус розробки','статус гри','статус релізу','release status','development status'],
 year:['рік','рік виходу','рік випуску','year','release year'],
 ukLocalization:['українська локалізація','локалізація українською','переклад українською','українська','uk localization','ukrainian localization'],
 ruLocalization:['російська локалізація','локалізація російською','переклад російською','російська','ru localization','russian localization'],
 steamUrl:['steam посилання','steam link','steam page','сторінка steam','url steam'],
 itchUrl:['itch','itch io','itch.io','itch link','itch url','посилання itch'],
 officialUrl:['офіційний сайт','сайт гри','вебсайт гри','official website','website','site url'],
};
export const defaults = { sheet:1, headerRow:1, genreSeparator:'\n', columns:Object.fromEntries(FIELDS.map(x=>[x,null])) };
export const normalize = v => String(v??'').normalize('NFKC').toLocaleLowerCase('uk-UA').trim().replace(/\s+/gu,' ');
const headerKey = v => normalize(v).replace(/[_–—-]/g,' ');

export async function loadConfig(path=resolve(ROOT,'config/excel-details.json')) {
 let conf={}; try {conf=JSON.parse(await readFile(path,'utf8'));} catch(e){if(e.code!=='ENOENT')throw e;}
 const merged={...defaults,...conf,columns:{...defaults.columns,...(conf.columns??{})}};
 if(!Number.isInteger(merged.headerRow)||merged.headerRow<1)throw Error('headerRow має бути додатним цілим числом.');
 if(typeof merged.genreSeparator!=='string'||!merged.genreSeparator)throw Error('genreSeparator повинен бути непорожнім рядком.');
 for(const field of Object.keys(merged.columns))if(!FIELDS.includes(field))throw Error(`Невідоме поле columns.${field}.`);
 return merged;
}
function cell(value) {
 if(value===null||value===undefined)return '';
 if(value instanceof Date)return Number.isNaN(value.getTime())?'':value.toISOString().slice(0,10);
 if(['string','number','boolean'].includes(typeof value))return String(value).trim();
 return String(value).slice(0,3000).trim();
}
function parseCsv(text, separator) {
 const rows=[];let row=[],part='',quote=false;
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(c==='"') {if(quote&&text[i+1]==='"'){part+='"';i++;}else if(quote){quote=false;}else if(!part){quote=true;}else part+='"';}
  else if(!quote&&c===separator){row.push(part);part='';}
  else if(!quote&&(c==='\n'||c==='\r')){if(c==='\r'&&text[i+1]==='\n')i++;row.push(part);rows.push(row);row=[];part='';}
  else part+=c;
 }
 if(quote)throw Error('CSV: незакриті лапки.');
 if(row.length||part){row.push(part);rows.push(row);}
 return rows;
}
export async function readWorkbook(path, selectedSheet=1, onlySheets=false){
 const ext=extname(path).toLowerCase();const s=await stat(path);
 if(!s.isFile()||s.size>15*1024*1024)throw Error('Вихідний файл завеликий або не є файлом (ліміт 15 МБ).');
 const bytes=await readFile(path);const sourceSha256=sha(bytes);
 if(ext==='.csv'||ext==='.tsv'){
  if(onlySheets)return{sheetNames:['CSV/TSV']};
  const data=new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/^\uFEFF/,'');
  const firstLine=data.split(/\r?\n/,1)[0];
  const sep=ext==='.tsv'?'\t':[';',',','\t'].sort((a,b)=>firstLine.split(b).length-firstLine.split(a).length)[0];
  return{rows:parseCsv(data,sep),sheet:'CSV/TSV',sourceSha256};
 }
 if(ext!=='.xlsx')throw Error('Підтримуються тільки .xlsx, .csv, .tsv.');
 const mod=await import('read-excel-file/node');
 const book=await mod.default(path);
 if(!Array.isArray(book)||!book.every(x=>typeof x.sheet==='string'&&Array.isArray(x.data)))throw Error('Невідомий формат read-excel-file; потрібна версія 9.3.20.');
 if(onlySheets)return {sheetNames:book.map(x=>x.sheet)};
 const selected=/^\d+$/.test(String(selectedSheet))?Number(selectedSheet):selectedSheet;
 const chosen=typeof selected==='number'?book[selected-1]:book.find(x=>x.sheet===selected);
 if(!chosen)throw Error(`Аркуш ${selectedSheet} не знайдено.`);
 return {rows:chosen.data,sheet:chosen.sheet,sourceSha256};
}
export function resolveColumns(headers,conf){
 const mapped={};const norm=headers.map(headerKey);
 for(const field of FIELDS){
  const requested=conf.columns[field];let hits=[];
  if(Number.isInteger(requested))hits=[requested-1];
  else if(typeof requested==='string'&&requested.trim())hits=norm.flatMap((x,i)=>x===headerKey(requested)?[i]:[]);
  else if(requested===null||requested===undefined)hits=norm.flatMap((x,i)=>HEADERS[field].map(headerKey).includes(x)?[i]:[]);
  else throw Error(`Некоректна конфігурація columns.${field}.`);
  if(hits.length>1)throw Error(`Кілька колонок для ${field}: ${hits.map(i=>headers[i]).join(', ')}. Вкажи точну назву у config.`);
  if(hits.length===1){if(hits[0]<0||hits[0]>=headers.length)throw Error(`Колонка ${field} поза діапазоном.`);mapped[field]={index:hits[0],header:headers[hits[0]]};}
 }
 if(!mapped.steamAppId&&!mapped.title&&!mapped.originalTitle)throw Error('Потрібна колонка Steam AppID або назва гри для зіставлення.');
 const assigned=Object.values(mapped).map(x=>x.index);
 if(new Set(assigned).size!==assigned.length)throw Error('Одна колонка привʼязана до кількох полів.');
 if(!FIELDS.slice(3).some(f=>mapped[f]))throw Error('Не знайдено колонок із характеристиками для імпорту.');
 return mapped;
}
export const RELEASE = new Map([
 ['released',['released','вийшла','випущена','випущено','реліз']],
 ['in_development',['in_development','у розробці','в розробці','розробляється']],
 ['announced',['announced','анонсована','анонсовано','анонс']],
 ['early_access',['early_access','ранній доступ','достроковий доступ']],
 ['cancelled',['cancelled','скасована','скасовано']],
 ['unknown',['unknown','невідомо']],
 ['not_collected',['not_collected','не зібрано','не перевірено']],
].flatMap(([key,variants])=>variants.map(v=>[normalize(v),key])));
export const LOCALIZATION = new Map([
 ['available',['available','є','наявна','наявний','так','yes','true','підтримується']],
 ['unavailable',['unavailable','немає','відсутня','ні','no','false']],
 ['unknown',['unknown','невідомо']],
 ['not_collected',['not_collected','не перевірено','не зібрано']],
].flatMap(([key,variants])=>variants.map(v=>[normalize(v),key])));
export const ENGINE = new Map([
 ["Ren'Py",["ren'py","renpy"]],['Unity',['unity']],['Unreal Engine',['unreal engine','unreal','ue4','ue5']],
 ['Godot',['godot']],['GameMaker',['gamemaker','game maker','gamemaker studio']],
 ['RPG Maker MV',['rpg maker mv']],['RPG Maker MZ',['rpg maker mz']],['Twine',['twine']],['Construct 3',['construct 3']],
].flatMap(([canonical,aliases])=>aliases.map(v=>[normalize(v),canonical])));
function readField(raw,field,issues,conf){
 const value=String(raw??'').trim();if(!value)return null;
 if(value.length>1500){issues.push(`${field}: надто довге значення.`);return null;}
 if(field==='year'){
  if(!/^\d{4}$/.test(value)||Number(value)<1970||Number(value)>2200){issues.push(`Невірний рік «${value}».`);return null;}
  return Number(value);
 }
 if(field==='releaseStatus'){
  const result=RELEASE.get(normalize(value));if(!result){issues.push(`Невідомий статус «${value}».`);return null;}
  return result==='not_collected'?null:result;
 }
 if(field==='ukLocalization'||field==='ruLocalization'){
  const result=LOCALIZATION.get(normalize(value));
  if(!result){issues.push(`Некоректна локалізація «${value}» (${field}).`);return null;}
  // Excel не є підтвердженням відсутності локалізації. Не створюємо
  // нескінченний review, але й не стверджуємо, що перекладу немає.
  if(result==='unavailable'||result==='unknown')return null;
  return result==='available'?'available':null;
 }
 if(field==='engine'){
  if(value.length>80){issues.push('Рушій: максимум 80 символів.');return null;}
  return ENGINE.get(normalize(value))??value;
 }
 if(field==='genres'){
  const genres=[...new Set(value.split(conf.genreSeparator).map(v=>v.trim()).filter(Boolean))];
  if(genres.some(v=>v.length>80)||genres.length>20){issues.push('Жанри: максимум 20 значень по 80 символів.');return null;}
  return genres;
 }
 if(['steamUrl','itchUrl','officialUrl'].includes(field)){
  let url;try{url=new URL(value);}catch{issues.push(`${field}: некоректний URL.`);return null;}
  if(url.protocol!=='https:'||url.username||url.password||url.port||!url.hostname||/^(?:localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/i.test(url.hostname)){
   issues.push(`${field}: дозволено лише публічний HTTPS без логіна, пароля та нестандартного порту.`);return null;
  }
  const host=url.hostname.toLowerCase();
  if(field==='steamUrl'&&(host!=='store.steampowered.com'||!/^\/app\/\d+(?:\/|$)/.test(url.pathname))){issues.push('steamUrl: потрібна сторінка гри Steam /app/<AppID>.');return null;}
  if(field==='itchUrl'&&!(host==='itch.io'||host.endsWith('.itch.io'))){issues.push('itchUrl: потрібен домен itch.io.');return null;}
  url.hash='';return url.toString();
 }
 return value;
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function normalizedUrl(v){try{let u=new URL(v);u.hash='';return u.href.replace(/\/$/,'');}catch{return String(v);}}
const linkPresets={steamUrl:['steam','Steam',['distribution']],itchUrl:['itch','itch.io',['distribution']],officialUrl:['website','Офіційний сайт',['official']]};

// Імпорт другого проходу працює лише на ДОПОВНЕННЯ.
// Уже заповнені значення з ручного редактора мають пріоритет над Excel.
function isEmptyForImport(field, value) {
 return value===null || value===undefined || value==='' ||
  (['releaseStatus','ukLocalization','ruLocalization'].includes(field) && value==='not_collected');
}
export function makeChanges(game,raw,conf){
 const issues=[],conflicts=[],changes=[];
 for(const field of FIELDS.slice(3)){
  if(!String(raw[field]??'').trim())continue;

  if(['steamUrl','itchUrl','officialUrl'].includes(field)){
   const [platform]=linkPresets[field];
   // Якщо майданчик уже налаштовано вручну, не пропонуємо іншу адресу з Excel.
   const alreadyPresent=(game.links??[]).some(link=>
    link.platform===platform ||
    (field==='officialUrl' && (link.roles??[]).includes('official'))
   );
   if(alreadyPresent)continue;
   const incoming=readField(raw[field],field,issues,conf);
   if(incoming===null)continue;
   if((game.links??[]).some(link=>normalizedUrl(link.url)===normalizedUrl(incoming)))continue;
   if(field==='steamUrl'&&game.steam?.appId){
    const matches=String(incoming).match(/\/app\/(\d+)(?:\/|$)/);
    if(matches&&normalizeSteamId(game.steam.appId)!==normalizeSteamId(matches[1])){
     issues.push(`Steam URL містить AppID ${matches[1]}, але гра має AppID ${game.steam.appId}.`);continue;
    }
   }
   if(field==='steamUrl'&&raw.steamAppId&&/\/app\/\d+/.test(String(raw.steamAppId))){
    const match=String(incoming).match(/\/app\/(\d+)(?:\/|$)/);
    const stated=normalizeSteamId(raw.steamAppId);
    if(match&&stated&&normalizeSteamId(match[1])!==stated){issues.push('Steam URL не відповідає Steam AppID цього рядка Excel.');continue;}
   }
   changes.push({field,kind:'append_link',current:null,incoming});
   continue;
  }

  const current=field==='ukLocalization'?game.localization?.uk:
   field==='ruLocalization'?game.localization?.ru:game[field];
  if(field==='genres'){
   // Жанри, відредаговані в каталозі, не розширюємо за старим Excel.
   // Excel пропонує жанри лише для порожнього масиву.
   if(Array.isArray(current)&&current.length>0)continue;
  }else if(!isEmptyForImport(field,current)){
   continue;
  }

  const incoming=readField(raw[field],field,issues,conf);
  if(incoming===null||(Array.isArray(incoming)&&!incoming.length))continue;
  if(field==='genres'){
   changes.push({field,kind:'append_genres',current:[],incoming});
  }else{
   changes.push({field,kind:'fill',current:current??null,incoming});
  }
 }
 return {changes,issues,conflicts};
}

export function addChanges(game,changes){
 const next=structuredClone(game);
 for(const change of changes){
  if(change.kind==='fill'){
   if(change.field==='ukLocalization')next.localization.uk=change.incoming;
   else if(change.field==='ruLocalization')next.localization.ru=change.incoming;
   else next[change.field]=change.incoming;
  } else if(change.kind==='append_genres'){
   next.genres=[...(next.genres??[]),...change.incoming];
  } else if(change.kind==='append_link'){
   const [platform,label,roles]=linkPresets[change.field];
   if((next.links??[]).some(x=>normalizedUrl(x.url)===normalizedUrl(change.incoming)))throw Error('Посилання вже існує; повторно завантаж дані.');
   next.links??=[];
   next.links.push({id:`link-${cryptoRandom()}`,platform,roles,label,url:change.incoming,public:true});
  }
 }
 next.updatedAt=new Date().toISOString().slice(0,10);
 return next;
}
// UUID-подібні випадкові ID посилань не залежать від назв і не змінюються при перейменуванні.
import { randomBytes } from 'node:crypto';
const cryptoRandom=()=>randomBytes(12).toString('hex');

export function fingerprintGame(game){return sha(JSON.stringify(game));}
export function prepareRows(table,config,games,developers,matcher){
 if(!Array.isArray(table.rows)||table.rows.length>20000)throw Error('Забагато рядків у таблиці.');
 const headerIndex=config.headerRow-1;
 if(headerIndex>=table.rows.length)throw Error('Рядка заголовків немає.');
 const headings=table.rows[headerIndex].map(cell);
 const mapping=resolveColumns(headings,config);
 const get=(row,key)=>mapping[key]?cell(row[mapping[key].index]):'';
 const rows=[];
 for(let i=headerIndex+1;i<table.rows.length;i++){
  const source=table.rows[i];if(!source.some(x=>cell(x)))continue;
  const raw=Object.fromEntries(FIELDS.map(field=>[field,get(source,field)]));
  // Якщо колонка Steam містить URL сторінки гри, використовуємо її і як AppID, і як посилання.
  if(!raw.steamUrl&&/^https:\/\/store\.steampowered\.com\/app\/\d+/i.test(raw.steamAppId))raw.steamUrl=raw.steamAppId;
  const title=raw.title||raw.originalTitle||`Рядок ${i+1}`;
  const match=matcher({title:raw.title,originalTitle:raw.originalTitle,steamAppId:raw.steamAppId},games,developers);
  const candidate=(match.status==='matched'&&match.candidates.length===1)?games.find(g=>g.id===match.candidates[0].id):null;
  const parsed=candidate?makeChanges(candidate,raw,config):{changes:[],issues:[],conflicts:[]};
  let status='skip';
  if(!candidate)status='review';
  else if(parsed.issues.length||parsed.conflicts.length)status='review';
  else if(parsed.changes.length)status='ready';
  rows.push({rowNumber:i+1,title,steamAppId:raw.steamAppId,gameMatch:match,gameId:candidate?.id??null,
   originalGameSha256:candidate?fingerprintGame(candidate):null,raw, ...parsed,status});
 }
 return {rows,mapping};
}
// Хеш звіту залежить від рішень та вихідних даних, а не від дати генерації.
// Зміни іншої гри в каталозі також не анулюють рішення для незмінних рядків.
export function fingerprintPreview(report){
 return sha(JSON.stringify({
  schemaVersion:report.schemaVersion,
  sourceSha256:report.meta?.sourceSha256,
  sheet:report.meta?.sheet,
  config:report.meta?.config,
  mapping:report.meta?.mapping,
  rows:report.rows.map(row=>({
   rowNumber:row.rowNumber,
   gameId:row.gameId,
   status:row.status,
   raw:row.raw,
   gameMatch:row.gameMatch,
   originalGameSha256:row.originalGameSha256,
   changes:row.changes,
   issues:row.issues,
   conflicts:row.conflicts,
  })),
 }));
}
export async function loadPreview(){
 const text=await readFile(FILES.preview,'utf8');const report=JSON.parse(text);
 if(report.schemaVersion!==1||!Array.isArray(report.rows)||!report.meta?.sourceSha256)throw Error('Некоректний excel-details-preview.json.');
 return {report,previewSha256:fingerprintPreview(report)};
}
export async function loadDecisions(previewSha256){
 let data;try{data=JSON.parse(await readFile(FILES.decisions,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;data={schemaVersion:1,previewSha256,approvedRows:[],skippedRows:[]};}
 if(data.schemaVersion!==1||data.previewSha256!==previewSha256||!Array.isArray(data.approvedRows)||!Array.isArray(data.skippedRows))throw Error('Рішення створено для іншого попереднього звіту.');
 return data;
}
export function applyApproved(report,decisions,games,developers,matcher){
 const map=new Map(games.map((g,i)=>[g.id,i]));const next=structuredClone(games);
 const sourceRows=new Set(report.rows.map(r=>r.rowNumber));
 const approved=new Set(decisions.approvedRows);
 if(approved.size!==decisions.approvedRows.length||[...approved].some(n=>!sourceRows.has(n)))throw Error('Некоректні номери затверджених рядків.');
 const seenGameIds=new Set();const operations=[];
 for(const row of report.rows){
  if(!approved.has(row.rowNumber))continue;
  if(row.status!=='ready'||row.issues.length||row.conflicts.length||!row.gameId||!row.changes.length)throw Error(`Рядок ${row.rowNumber}: неможливо застосувати безпечне доповнення.`);
  if(seenGameIds.has(row.gameId))throw Error(`Одна гра в кількох затверджених рядках Excel (${row.gameId}). Перевір вручну.`);
  seenGameIds.add(row.gameId);
  const index=map.get(row.gameId);if(index===undefined)throw Error(`Гру ${row.gameId} видалено.`);
  const current=next[index];
  const check=matcher({title:row.raw.title,originalTitle:row.raw.originalTitle,steamAppId:row.raw.steamAppId},next,developers);
  if(check.status!=='matched'||check.candidates.length!==1||check.candidates[0].id!==row.gameId)throw Error(`Рядок ${row.rowNumber}: зіставлення гри змінилося.`);
  if(fingerprintGame(current)!==row.originalGameSha256)throw Error(`Рядок ${row.rowNumber}: гра змінилася після попереднього перегляду.`);
  const recalculated=makeChanges(current,row.raw,report.meta.config);
  if(!same(recalculated.changes,row.changes)||recalculated.issues.length||recalculated.conflicts.length)throw Error(`Рядок ${row.rowNumber}: зміни не відповідають попередньому звіту.`);
  next[index]=addChanges(current,row.changes);
  operations.push({rowNumber:row.rowNumber,gameId:row.gameId,fields:row.changes.map(x=>x.field)});
 }
 return {next,operations};
}
export const info=()=>({root:ROOT,name:basename(ROOT)});
