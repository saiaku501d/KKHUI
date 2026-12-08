import { readFile, writeFile, mkdir, copyFile, rename, rm, appendFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  sha256, esc, normalizeAppId, makeSteamRequestUrl, resolveSteamImage,
  validSourceUrl, limitedImageFetch, explainMissingSteamImage, sameSteamImage
} from './steam-cover-lib.mjs';
import { withCoverSource } from './covers-core.mjs';

const run = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const p = (...parts) => join(root, ...parts);
const GAMES = p('src','data','games.json');
const REPORT = p('data','review','steam-cover-candidates.json');
const PREVIEW = p('data','review','steam-cover-preview.html');
const DECISIONS = p('data','review','steam-cover-decisions.json');
const AUDIT = p('data','review','steam-covers-applied.jsonl');
const VALIDATOR = p('scripts','validate-data.mjs');
const BACKUPS = p('data','backups','manual');
const COVERS = p('public','covers','steam');

const usage = () => `Steam Cover Pipeline — локальна редакторська перевірка
  node scripts/steam-cover-pipeline.mjs scan [--refresh]
  node scripts/steam-cover-pipeline.mjs approve --all
  node scripts/steam-cover-pipeline.mjs approve --game GAME_ID
  node scripts/steam-cover-pipeline.mjs exclude --game GAME_ID
  node scripts/steam-cover-pipeline.mjs list
  node scripts/steam-cover-pipeline.mjs apply --url         (dry-run: Steam CDN URL)
  node scripts/steam-cover-pipeline.mjs apply --url --write (зберегти URL без завантаження)
  node scripts/steam-cover-pipeline.mjs apply --write       (старий режим: завантажити файли)

Створення кандидата / схвалення зображення НЕ засвідчує права на нього.
`;
async function loadJson(path) { return JSON.parse(await readFile(path, 'utf8')); }
async function loadPreviousReport() {
  try { return await loadJson(REPORT); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}
async function writeJson(path, data) {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(temp, JSON.stringify(data, null, 2) + '\n', 'utf8');
    await rename(temp,path);
  } finally {
    await rm(temp,{force:true});
  }
}
function fail(message) { throw new Error(message); }
function titleOf(game) { return String(game.title || game.originalTitle || game.id); }
function rowFingerprint(game) {
  // The Steam source and the local one (a downloaded image goes there): a change of either outdates the report.
  return sha256(JSON.stringify({ id:game.id, appId:game.steam?.appId ?? null, cover:game.covers?.steam ?? null, local:game.covers?.local ?? null }));
}

function htmlReport(report) {
  const totals = report.entries.reduce((acc, e) => {
    acc[e.status] = (acc[e.status] || 0) + 1;
    return acc;
  }, {});
  const image = (url, label) => `<figure><figcaption>${label}</figcaption><img loading="lazy" referrerpolicy="no-referrer" src="${esc(url)}" alt="${label}"></figure>`;
  const cards = report.entries.filter(e => e.status !== 'unchanged').map(e => `<article class="card">
    ${e.status === 'ready' ? `<div class="thumb">${e.currentCover ? image(e.currentCover,'Поточна') : ''}${image(e.sourceUrl,'Зі Steam')}</div>` : ''}
    <div class="body"><h2>${esc(e.title)}</h2><p>AppID: ${esc(e.appId)} · ${esc(e.status)}</p>
    <p class="tiny">ID: ${esc(e.gameId)}</p>
    ${e.reason ? `<p>${esc(e.reason)}</p>` : ''}
    ${e.sourceUrl ? `<p><a href="${esc(e.sourceUrl)}" rel="noreferrer">Перевірити джерело</a></p>` : ''}</div></article>`).join('\n');
  return `<!doctype html><html lang="uk"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Кандидати Steam-обкладинок</title>
<style>body{background:#101319;color:#f0f3f8;font:15px system-ui;margin:25px auto;padding:0 20px;max-width:1200px}a{color:#aebfff}p{line-height:1.4}.note{background:#202733;border:1px solid #495264;border-radius:9px;padding:12px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,280px),1fr));gap:16px}.card{overflow:hidden;border:1px solid #3b4353;border-radius:10px;background:#1c222e}.thumb{display:flex;gap:8px;padding:8px;background:#2a303a}.thumb figure{flex:1;min-width:0;margin:0}.thumb img{display:block;width:100%;height:210px;object-fit:contain}.thumb figcaption{font-size:.85rem;color:#abb4c4}.body{padding:12px}.body h2{font-size:16px;margin:0 0 8px;overflow-wrap:anywhere}.body p{font-size:12px}.tiny{color:#9ca6b6;overflow-wrap:anywhere}</style>
<h1>Попередній перегляд Steam-обкладинок</h1>
<p>Згенеровано ${esc(report.generatedAt)}. Перевірено записів — ${report.entries.length}. Нових або змінених — ${totals.ready || 0}, без змін — ${totals.unchanged || 0}, недоступних — ${totals.missing || 0}, помилок — ${totals.error || 0}.</p>
<p class="note">ПЕРЕГЛЯД БЕЗ ЗМІН У КАТАЛОЗІ. Перевір обкладинки та права на їхнє використання. Схвалення в CLI не є ліцензією. Зображення завантажуються браузером зі Steam CDN, якщо перегляд відкрито онлайн.</p>
<div class="grid">${cards || '<p>Кандидатів для застосування немає.</p>'}</div></html>`;
}

async function scan(refresh) {
  const games = await loadJson(GAMES);
  if (!Array.isArray(games)) fail('games.json повинен бути масивом.');
  const eligible = games.filter(g => normalizeAppId(g.steam?.appId) &&
    (!g.covers?.steam || refresh));
  const byApp = new Map();
  for (const g of eligible) {
    const id = normalizeAppId(g.steam.appId);
    if (!byApp.has(id)) byApp.set(id, []);
    byApp.get(id).push(g);
  }
  const results = new Map();
  const appIds = [...byApp.keys()];
  let responded = false;
  let blocked;
  for (let i = 0; i < appIds.length; i += 20) {
    const batch = appIds.slice(i, i + 20);
    try {
      const res = await fetch(makeSteamRequestUrl(batch), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) {
        if ([403,429].includes(res.status)) blocked = `Steam HTTP ${res.status}`;
        throw new Error(`Steam HTTP ${res.status}`);
      }
      const json = await res.json();
      const items = json?.response?.store_items;
      if (!Array.isArray(items)) throw new Error('Steam повернув неочікувану структуру даних.');
      responded = true;
      const byId = new Map(items.map(item => [normalizeAppId(item.appid), item]));
      for (const id of batch) {
        const cover = resolveSteamImage(byId.get(id), id);
        results.set(id, cover
          ? { ...cover, status:'ready' }
          : { status:'missing', reason:explainMissingSteamImage(byId.get(id), id) });
      }
    } catch (error) {
      for (const id of batch) results.set(id, { status:'error', reason: String(error.message).slice(0,300) });
      if (blocked) {
        for (const id of appIds.slice(i + batch.length)) results.set(id, {status:'error',reason:blocked});
        break;
      }
    }
    process.stdout.write(`Перевірено ${Math.min(i+20, appIds.length)}/${appIds.length} AppID\r`);
  }
  if (appIds.length) process.stdout.write('\n');
  if (appIds.length && !responded) {
    fail(`Звіт обкладинок не оновлено. ${results.get(appIds[0]).reason}`);
  }
  const entries = eligible.map(g => {
    const appId = normalizeAppId(g.steam.appId);
    const result = results.get(appId);
    return {
      gameId:g.id, title:titleOf(g), appId, currentCover:g.covers?.steam ?? null,
      recordFingerprint:rowFingerprint(g), ...result,
      ...(result.status === 'ready' && sameSteamImage(result.sourceUrl, g.covers?.steam) ? {status:'unchanged'} : {}),
    };
  });
  const previous = await loadPreviousReport();
  const sameEntries = JSON.stringify(previous?.entries) === JSON.stringify(entries);
  const report = sameEntries ? previous : { schemaVersion:1, generatedAt:new Date().toISOString(), entries };
  if (!sameEntries) await writeJson(REPORT, report);
  await writeFile(PREVIEW, htmlReport(report), 'utf8');
  console.log(`Нових або змінених обкладинок: ${entries.filter(x=>x.status==='ready').length} з ${entries.length} ігор.`);
  const byStatus = entries.reduce((summary, entry) => {
    summary[entry.status] = (summary[entry.status] ?? 0) + 1;
    return summary;
  }, {});
  console.log('Статуси:', JSON.stringify(byStatus));
  if (byStatus.missing || byStatus.error) {
    console.log('Перші причини відсутності:');
    for (const entry of entries.filter(e => e.status !== 'ready').slice(0, 8)) {
      console.log(`  ${entry.appId}: ${entry.reason}`);
    }
  }
  console.log('Перегляд: data\\review\\steam-cover-preview.html');
  console.log('Після перегляду схвали конкретні ігри або явно виконай approve --all.');
  if (byStatus.error) process.exitCode = 1;
}

async function state() {
  const raw = await readFile(REPORT, 'utf8');
  const report = JSON.parse(raw);
  if (report.schemaVersion !== 1 || !Array.isArray(report.entries)) fail('Некоректний файл кандидатів.');
  const reportHash = sha256(raw);
  let decisions;
  try { decisions = await loadJson(DECISIONS); }
  catch (err) { if (err.code !== 'ENOENT') throw err; }
  if (!decisions || decisions.reportHash !== reportHash) {
    decisions = { schemaVersion:1, reportHash, approvedGameIds:[], updatedAt:null };
  }
  return { report, decisions };
}

async function approve(command, args) {
  const { report, decisions } = await state();
  const candidates = report.entries.filter(x=>x.status === 'ready' && validSourceUrl(x.sourceUrl,x.appId));
  const ids = new Set(decisions.approvedGameIds);
  if (args.includes('--all')) {
    if (command !== 'approve') fail('--all дозволено лише для approve.');
    for (const item of candidates) ids.add(item.gameId);
  } else {
    const index = args.indexOf('--game');
    if (index < 0 || !args[index+1]) fail('Вкажи --game GAME_ID або --all.');
    const selected = args[index+1];
    if (!candidates.some(x=>x.gameId === selected)) fail(`Немає допустимого кандидата ${selected}.`);
    if (command === 'approve') ids.add(selected);
    else ids.delete(selected);
  }
  decisions.approvedGameIds = [...ids].sort();
  decisions.updatedAt = new Date().toISOString();
  await writeJson(DECISIONS, decisions);
  console.log(`Схвалено для завантаження: ${ids.size}. Керування правами залишається окремим.`);
}

async function list() {
  const { report, decisions } = await state();
  console.table(report.entries.map(x=>({
    gameId:x.gameId, title:x.title.slice(0,35), appId:x.appId,
    status:x.status, approved: decisions.approvedGameIds.includes(x.gameId),
  })));
}

async function apply(write, urlOnly = false) {
  const { report, decisions } = await state();
  const selected = report.entries.filter(e => decisions.approvedGameIds.includes(e.gameId));
  if (!selected.length) fail('Нічого не схвалено. Спочатку approve --game ... або approve --all.');
  if (new Set(selected.map(x=>x.gameId)).size !== selected.length ||
      selected.length !== decisions.approvedGameIds.length) fail('Суперечливі рішення щодо обкладинок.');
  const gamesRaw = await readFile(GAMES, 'utf8');
  const games = JSON.parse(gamesRaw);
  if (!Array.isArray(games)) fail('games.json повинен містити масив.');
  for (const item of selected) {
    if (item.status !== 'ready' || !validSourceUrl(item.sourceUrl, item.appId)) fail(`Некоректне джерело: ${item.gameId}`);
    const game = games.find(g=>g.id===item.gameId);
    if (!game || rowFingerprint(game)!==item.recordFingerprint ||
        (game.covers?.steam && (game.covers.steam !== item.currentCover || !validSourceUrl(game.covers.steam,item.appId)))) {
      fail(`Картка ${item.gameId} змінилася після сканування. Перескануй кандидати й переглянь рішення.`);
    }
  }
  if (!write) {
    console.log(`DRY-RUN: ${selected.length} обкладинок буде ${urlOnly ? "записано як URL Steam CDN" : "завантажено"} після --write. Нічого не змінено.`);
    selected.forEach(e=>console.log(`  ${e.title} [${e.gameId}]`));
    return;
  }
  const currentVersion = sha256(gamesRaw);
  const files = [];
  for (const item of selected) {
    let asset = null;
    let diskPath = null;
    let coverValue = item.sourceUrl;
    if (!urlOnly) {
      console.log(`Завантаження: ${item.title}`);
      asset = await limitedImageFetch(item.sourceUrl);
      const shortHash = sha256(asset.buffer).slice(0,16);
      const filename = `${item.appId}-${shortHash}.${asset.ext}`;
      coverValue = `/covers/steam/${filename}`;
      diskPath = join(COVERS, filename);
    } else {
      console.log(`Прив'язка Steam URL: ${item.title}`);
    }
    files.push({item, asset, diskPath, coverValue});
    const game = games.find(g=>g.id===item.gameId);
    // A downloaded file is a local cover; a Steam CDN address fills the Steam source.
    game.covers = withCoverSource(game.covers, urlOnly ? 'steam' : 'local', coverValue);
    game.updatedAt = new Date().toISOString().slice(0,10);
  }
  const nonce = randomBytes(6).toString('hex');
  const temp = `${GAMES}.${process.pid}-${nonce}.tmp`;
  const now = new Date().toISOString();
  const backup = join(BACKUPS, `games-before-steam-covers-${now.replace(/[:.]/g,'-')}-${nonce}.json`);
  const created = [];
  let committed = false;
  try {
    await writeFile(temp, JSON.stringify(games,null,2)+'\n', {flag:'wx'});
    try {
      await run(process.execPath, [VALIDATOR,'--editor-save'], {
        cwd:root,
        env:{...process.env, GAMES_JSON_PATH:temp},
        timeout:30000, windowsHide:true, maxBuffer:2*1024*1024,
      });
    } catch (error) {
      fail(`Перевірка валідатором не пройдена:\n${String(error.stderr || error.stdout || error.message).slice(0,2500)}`);
    }
    if (sha256(await readFile(GAMES,'utf8')) !== currentVersion) fail('games.json змінився під час підготовки. Перезапусти процес.');
    if (!urlOnly) {
      await mkdir(COVERS, {recursive:true});
      for (const f of files) {
        try {
          const existing = await readFile(f.diskPath);
          if (sha256(existing) !== sha256(f.asset.buffer)) fail(`Конфлікт файлу ${f.diskPath}`);
        } catch (err) {
          if (err.code !== 'ENOENT') throw err;
          await writeFile(f.diskPath, f.asset.buffer, {flag:'wx'});
          created.push(f.diskPath);
        }
      }
    }
    await mkdir(BACKUPS, {recursive:true});
    if (sha256(await readFile(GAMES,'utf8')) !== currentVersion) fail('games.json змінився перед записом.');
    await copyFile(GAMES, backup);
    if (sha256(await readFile(GAMES,'utf8')) !== currentVersion) fail('games.json змінився під час резервного копіювання.');
    await rename(temp, GAMES);
    committed = true;
  } finally {
    await rm(temp, {force:true});
    if (!committed) for (const path of created) await rm(path,{force:true});
  }
  try {
    await mkdir(dirname(AUDIT), {recursive:true});
    await appendFile(AUDIT, files.map(({item,coverValue,asset})=>JSON.stringify({
      action:'steam_cover_applied', gameId:item.gameId, appId:item.appId,
      sourceUrl:item.sourceUrl, assetKey:item.assetKey,
      storageMode:urlOnly ? 'steam_url' : 'local_file',
      coverValue, dimensions:asset ? `${asset.width}x${asset.height}` : null,
      rightsStatus:'unverified', editorialApprovedAt:decisions.updatedAt,
      appliedAt:now, backup:relative(root,backup).replaceAll('\\','/'),
    })).join('\n')+'\n', 'utf8');
  } catch (err) {
    fail(`Каталог уже оновлено, але журнал не записано: ${err.message}`);
  }
  console.log(`${urlOnly ? 'Збережено посилання для' : 'Завантажено'} ${files.length} обкладинок, резервна копія: ${relative(root,backup)}`);

  console.log('Статус прав у журналі: unverified (схвалення не є ліцензією).');
}

async function main() {
  const [command,...args] = process.argv.slice(2);
  if (command === 'scan') {
    if (args.some(arg => arg !== '--refresh')) fail('Використання: scan [--refresh]');
    return scan(args.includes('--refresh'));
  }
  if (command === 'list') return list();
  if (command === 'approve' || command === 'exclude') return approve(command,args);
  if (command === 'apply') return apply(args.includes('--write'), args.includes('--url'));
  console.log(usage());
  if (command) process.exitCode = 2;
}
main().catch(err=>{console.error(`ПОМИЛКА: ${err.message}`);process.exitCode=1;});
