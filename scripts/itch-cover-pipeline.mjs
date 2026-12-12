import { readFile, writeFile, mkdir, copyFile, rename, rm, appendFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  sha256, esc, validItchPageUrl, validItchCoverUrl,
  extractItchCover, itchLinks, activeItchLinks,
} from './itch-cover-lib.mjs';
import { withCoverSource } from './covers-core.mjs';

const run = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const p = (...parts) => join(root, ...parts);
const GAMES = p('src','data','games.json');
const REPORT = p('data','review','itch-cover-candidates.json');
const PREVIEW = p('data','review','itch-cover-preview.html');
const DECISIONS = p('data','review','itch-cover-decisions.json');
const AUDIT = p('data','review','itch-covers-applied.jsonl');
const VALIDATOR = p('scripts','validate-data.mjs');
const BACKUPS = p('data','backups','manual');

const usage = () => `Itch Cover Pipeline — URL без локальних зображень
  node scripts/itch-cover-pipeline.mjs scan
  node scripts/itch-cover-pipeline.mjs list
  node scripts/itch-cover-pipeline.mjs approve --game GAME_ID
  node scripts/itch-cover-pipeline.mjs approve --all
  node scripts/itch-cover-pipeline.mjs exclude --game GAME_ID
  node scripts/itch-cover-pipeline.mjs apply --url          (dry-run)
  node scripts/itch-cover-pipeline.mjs apply --url --write  (записати URL)
  Схвалення відповідності гри й обкладинки НЕ означає дозволу на її використання.
`;
const fail = (msg) => { throw new Error(msg); };
const loadJson = async (path) => JSON.parse(await readFile(path,'utf8'));
async function writeJson(path, data) {
  await mkdir(dirname(path), {recursive:true});
  await writeFile(path, JSON.stringify(data, null, 2)+'\n','utf8');
}
const gameTitle = g => String(g.title || g.originalTitle || g.id);
function recordHash(g) {
  return sha256(JSON.stringify({id:g.id, cover:g.covers?.itch ?? null, itchPages:itchLinks(g)}));
}
function reportHash(report) {
  // Deliberately ignore generatedAt. Re-scanning identical candidates keeps approvals usable.
  return sha256(JSON.stringify(report.entries));
}

async function readPageHtml(pageUrl, fetchImpl = fetch) {
  const response = await fetchImpl(pageUrl, {
    redirect:'error',
    headers:{accept:'text/html,application/xhtml+xml'},
    signal:AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const mime = String(response.headers.get('content-type') ?? '').toLowerCase();
  if (mime && !mime.includes('text/html') && !mime.includes('application/xhtml+xml')) {
    throw new Error(`Не HTML-сторінка: ${mime.slice(0,80)}`);
  }
  const max = 2*1024*1024;
  if (Number(response.headers.get('content-length') || 0) > max) {
    throw new Error('HTML-сторінка перевищує 2 МБ.');
  }
  if (!response.body) throw new Error('Порожня відповідь сторінки.');
  let size = 0;
  const chunks = [];
  const reader = response.body.getReader();
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) { await reader.cancel(); throw new Error('HTML-сторінка перевищує 2 МБ.'); }
      chunks.push(Buffer.from(value));
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks).toString('utf8');
}

function htmlReport(report) {
  const counts = report.entries.reduce((a,e)=>(a[e.status]=(a[e.status]||0)+1,a),{});
  const cards = report.entries.map(e => `<article class="card">
<div class="cover">${e.status === 'ready'
  ? `<img src="${esc(e.sourceUrl)}" loading="lazy" referrerpolicy="no-referrer" alt="Обкладинка ${esc(e.title)}">`
  : `<span>${esc(e.status)}</span>`}</div>
<div class="body"><h2>${esc(e.title)}</h2><p>ID: <code>${esc(e.gameId)}</code></p>
<p>${esc(e.status)}${e.reason ? ` · ${esc(e.reason)}` : ''}</p>
<p><a href="${esc(e.pageUrl || '')}" target="_blank" rel="noopener noreferrer">Сторінка itch.io</a></p>
${e.sourceUrl ? `<p><a href="${esc(e.sourceUrl)}" target="_blank" rel="noopener noreferrer">URL зображення</a></p>` : ''}</div></article>`).join('\n');
  return `<!doctype html><html lang="uk"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><title>Itch.io — кандидати обкладинок</title>
<style>body{background:#111318;color:#f1f3f8;font:15px system-ui;margin:25px auto;max-width:1250px;padding:0 18px}a{color:#acbfff}.lead{color:#c2cbdb}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:16px}.card{background:#1d222b;border:1px solid #3b4555;border-radius:10px;overflow:hidden}.cover{width:100%;aspect-ratio:2/3;background:#28313d;display:flex;align-items:center;justify-content:center;overflow:hidden}.cover img{width:100%;height:100%;object-fit:cover}.body{padding:12px;overflow-wrap:anywhere}.body h2{font-size:15px;margin:0 0 10px}.body p{font-size:12px}.body code{font-size:11px}.status{font-weight:bold}</style>
<h1>Кандидати обкладинок itch.io</h1><p class="lead">Перевірено ${report.entries.length} ігор · Готово ${counts.ready||0} · Немає ${counts.missing||0} · Помилка ${counts.error||0} · Ручна перевірка ${counts.review||0}</p>
<p>Звіт лише для перегляду. Обкладинки обрізаються як на картках (object-fit: cover). Зображення відображаються із CDN itch.io. Права на використання не перевірено. Генеровано ${esc(report.generatedAt)}.</p>
<div class="grid">${cards}</div></html>`;
}

async function scan() {
  const games = await loadJson(GAMES);
  if (!Array.isArray(games)) fail('games.json повинен бути масивом.');
  // Only pages that still work are read.
  const eligible = games.filter(g=>!g.covers?.itch && activeItchLinks(g).length > 0);
  const entries=[];
  for (let i=0; i<eligible.length; i++) {
    const g=eligible[i];
    const pages=activeItchLinks(g);
    const base = { gameId:g.id, title:gameTitle(g), pageUrl:pages[0], recordFingerprint:recordHash(g) };
    let outcome;
    if (pages.length > 1) {
      outcome={status:'review', reason:`Знайдено ${pages.length} itch.io-сторінок. Потрібно вибрати правильну вручну.`};
    } else {
      try {
        const html = await readPageHtml(pages[0]);
        const cover = extractItchCover(html, pages[0]);
        outcome=cover ? { ...cover, status:'ready' } :
          {status:'missing', reason:'У публічних метаданих немає обкладинки із CDN itch.io.'};
      } catch (err) {
        outcome={status:'error', reason:String(err.message).slice(0,240)};
      }
      // Deliberate request pacing. Don't try to evade blocks or login walls.
      if (i < eligible.length-1) await new Promise(resolve => setTimeout(resolve, 350));
    }
    entries.push({...base, ...outcome});
    process.stdout.write(`Перевірено ${i+1}/${eligible.length}\r`);
  }
  if (eligible.length) process.stdout.write('\n');
  const report={schemaVersion:1, generatedAt:new Date().toISOString(), entries};
  await writeJson(REPORT,report);
  await writeFile(PREVIEW,htmlReport(report),'utf8');
  const tally=entries.reduce((a,e)=>(a[e.status]=(a[e.status]||0)+1,a),{});
  console.log(`Готово: ${tally.ready||0} кандидатів з ${eligible.length} ігор без обкладинки, які мають itch.io-посилання.`);
  console.log(`Статуси: ${JSON.stringify(tally)}`);
  for (const e of entries.filter(x=>x.status!=='ready').slice(0,8)) console.log(`  ${e.gameId}: ${e.reason}`);
  console.log('Звіт: data\\review\\itch-cover-preview.html');
}

async function state() {
  const report=await loadJson(REPORT);
  if (report.schemaVersion!==1 || !Array.isArray(report.entries)) fail('Невідома структура звіту.');
  const hash=reportHash(report);
  let decisions=null;
  try { decisions=await loadJson(DECISIONS); }
  catch (err) { if (err.code!=='ENOENT') throw err; }
  if (!decisions || decisions.reportHash!==hash) {
    if (decisions) console.warn('Звіт змінився: попередні схвалення не застосовуються. Нові рішення почнуться з порожнього списку.');
    decisions={schemaVersion:1, reportHash:hash, approvedGameIds:[], updatedAt:null};
  }
  return {report,decisions};
}

async function saveDecisions(decisions) {
  try {
    const previous=await loadJson(DECISIONS);
    if (previous.reportHash!==decisions.reportHash) {
      const nonce=randomBytes(4).toString('hex');
      await copyFile(DECISIONS, `${DECISIONS}.old-${nonce}.json`);
    }
  } catch (err) { if (err.code!=='ENOENT') throw err; }
  await writeJson(DECISIONS, decisions);
}

async function approval(command,args) {
  const {report,decisions}=await state();
  const ready=report.entries.filter(e=>e.status==='ready' && validItchPageUrl(e.pageUrl) && validItchCoverUrl(e.sourceUrl));
  const ids=new Set(decisions.approvedGameIds);
  if (args.includes('--all')) {
    if (command!=='approve') fail('Параметр --all доступний лише для approve.');
    for (const e of ready) ids.add(e.gameId);
  } else {
    const idx=args.indexOf('--game');
    if (idx<0 || !args[idx+1]) fail('Потрібно вказати --game GAME_ID або --all.');
    if (!ready.some(e=>e.gameId===args[idx+1])) fail('Не знайдено готового кандидата з таким ID.');
    if (command==='approve') ids.add(args[idx+1]); else ids.delete(args[idx+1]);
  }
  decisions.approvedGameIds=[...ids].sort();
  decisions.updatedAt=new Date().toISOString();
  await saveDecisions(decisions);
  console.log(`Схвалено ${ids.size} кандидатів (статус прав: unverified).`);
}

async function list() {
  const {report,decisions}=await state();
  console.table(report.entries.map(e=>({gameId:e.gameId,title:e.title.slice(0,32),status:e.status,approved:decisions.approvedGameIds.includes(e.gameId)})));
}

async function apply(write,urlMode) {
  if (!urlMode) fail('Підтримується тільки режим URL. Додай --url.');
  const {report,decisions}=await state();
  const selected=report.entries.filter(e=>decisions.approvedGameIds.includes(e.gameId));
  if (!selected.length) fail('Немає схвалених кандидатів. Спочатку approve --game ... або approve --all.');
  if (selected.length!==decisions.approvedGameIds.length || new Set(selected.map(e=>e.gameId)).size!==selected.length) {
    fail('Неприпустимі або дубльовані рішення.');
  }
  const raw=await readFile(GAMES,'utf8');
  const games=JSON.parse(raw);
  if (!Array.isArray(games)) fail('games.json повинен бути масивом.');
  for (const e of selected) {
    if (e.status!=='ready' || !validItchCoverUrl(e.sourceUrl) || !validItchPageUrl(e.pageUrl)) fail(`Недійсний кандидат: ${e.gameId}`);
    const game=games.find(g=>g.id===e.gameId);
    if (!game || game.covers?.itch || !itchLinks(game).includes(e.pageUrl) || recordHash(game)!==e.recordFingerprint) {
      fail(`Гра ${e.gameId} змінилася після сканування. Переглянь її та онови кандидати.`);
    }
    game.covers=withCoverSource(game.covers,'itch',e.sourceUrl);
    game.updatedAt=new Date().toISOString().slice(0,10);
  }
  if (!write) {
    console.log(`DRY-RUN: ${selected.length} URL буде записано в games.json. Нічого не змінено.`);
    selected.forEach(e=>console.log(`  ${e.title} — ${e.gameId}`));
    return;
  }
  const beforeHash=sha256(raw);
  const nonce=randomBytes(6).toString('hex');
  const now=new Date().toISOString();
  const temp=`${GAMES}.${process.pid}-${nonce}.tmp`;
  const backup=join(BACKUPS,`games-before-itch-covers-${now.replace(/[:.]/g,'-')}-${nonce}.json`);
  try {
    await writeFile(temp,JSON.stringify(games,null,2)+'\n',{flag:'wx'});
    try {
      await run(process.execPath,[VALIDATOR],{
        cwd:root, env:{...process.env,GAMES_JSON_PATH:temp},
        timeout:30000,windowsHide:true,maxBuffer:2*1024*1024,
      });
    } catch (err) {
      fail(`Zod-валідатор відхилив зміни: ${String(err.stderr||err.stdout||err.message).slice(0,2500)}`);
    }
    if (sha256(await readFile(GAMES,'utf8'))!==beforeHash) fail('games.json змінився під час підготовки.');
    await mkdir(BACKUPS,{recursive:true});
    await copyFile(GAMES,backup);
    if (sha256(await readFile(GAMES,'utf8'))!==beforeHash) fail('games.json змінився перед записом.');
    await rename(temp,GAMES);
  } finally { await rm(temp,{force:true}); }
  try {
    await mkdir(dirname(AUDIT),{recursive:true});
    await appendFile(AUDIT, selected.map(e=>JSON.stringify({
      action:'itch_cover_url_applied',gameId:e.gameId,pageUrl:e.pageUrl,
      sourceUrl:e.sourceUrl,storageMode:'external_url',rightsStatus:'unverified',
      approvedAt:decisions.updatedAt,appliedAt:now,backup:relative(root,backup).replaceAll('\\','/'),
    })).join('\n')+'\n','utf8');
  } catch(err) { fail(`Каталог оновлено, але журнал не записано: ${err.message}`); }
  console.log(`Записано ${selected.length} URL у games.json. Резервна копія: ${relative(root,backup)}`);
}

async function main() {
  const [command,...args]=process.argv.slice(2);
  if (command==='scan') return scan();
  if (command==='list') return list();
  if (command==='approve'||command==='exclude') return approval(command,args);
  if (command==='apply') return apply(args.includes('--write'),args.includes('--url'));
  console.log(usage());
  if (command) process.exitCode=2;
}
main().catch(err=>{console.error(`ПОМИЛКА: ${err.message}`);process.exitCode=1;});
