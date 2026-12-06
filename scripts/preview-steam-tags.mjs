import { readFile, mkdir, writeFile, rename, rm } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  createSteamTagsURL, extractSteamTagIds, extractStoreItem, escapeHtml,
  readGameAppId, readSteamTagId, mergeSteamTagPreview,
} from './steam-tags-core.mjs';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argumentsList = process.argv.slice(2);
const flagValue = (flag, fallback) => {
  const pos = argumentsList.indexOf(flag);
  return pos >= 0 ? argumentsList[pos + 1] : fallback;
};
const limitArg = Number(flagValue('--limit', 0));
const limit = Number.isInteger(limitArg) && limitArg > 0 ? limitArg : Infinity;
const key = process.env.STEAM_API_KEY ?? '';
const outputJson = resolve(projectRoot, 'data/review/steam-tag-preview.json');
const outputHtml = resolve(projectRoot, 'data/review/steam-tag-preview.html');

async function fetchTags(appId) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(createSteamTagsURL(appId, key), {
      headers: {accept: 'application/json'}, signal: controller.signal
    });
    if (!response.ok) return {status:'error', tags:[], reason:`HTTP ${response.status}`};
    const body = await response.json();
    const item = extractStoreItem(body, appId);
    if (!item) return {status:'missing',tags:[],reason:'Steam не повернув цей AppID'};
    if (item.success !== undefined && item.success !== 1 && item.success !== true)
      return {status:'missing',tags:[],reason:`Steam item success=${item.success}`};
    if (!Array.isArray(item.tags))
      return {status:'missing',tags:[],reason:'Відповідь не містить масиву tags (не плутати з genres)'};
    if (item.tags.some(tag => readSteamTagId(tag) === null))
      return {status:'error', tags:[], reason:'Некоректні ідентифікатори теґів'};
    const tags = extractSteamTagIds(item);
    return {status:'ready', tags, reason:tags.length ? '' : 'Steam повернув порожній список теґів'};
  } catch (error) {
    return {status:'error',tags:[],reason:String(error?.message ?? error).slice(0,180)};
  } finally { clearTimeout(timeout); }
}

function renderHtml(rows, checkedAt) {
  const counts = rows.reduce((totals,row) => (totals[row.status]=(totals[row.status]||0)+1,totals), {});
  const body = rows.map(row => `<tr><td><a href="https://store.steampowered.com/app/${row.appId}/" rel="noopener noreferrer" target="_blank">${escapeHtml(row.title)}</a><small>${escapeHtml(row.gameId)} · ${row.appId}</small></td><td>${escapeHtml(row.status)}</td><td>${row.tags.map(t => `<span class="chip">${escapeHtml(t.name || `#${t.steamTagId}`)}</span>`).join(' ') || escapeHtml(row.reason)}</td></tr>`).join('');
  return `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Steam — теги кандидатів</title><style>body{font:15px system-ui;background:#111318;color:#eff2f7;max-width:1250px;margin:25px auto;padding:0 18px}a{color:#a9c8ff}h1{font-size:26px}p{color:#b6c2d6}table{width:100%;border-collapse:collapse}td{border-top:1px solid #323b49;padding:13px;vertical-align:top}td:first-child{width:28%}small{display:block;margin-top:5px;color:#aab5c8}.chip{display:inline-block;border:1px solid #52617a;background:#253348;border-radius:6px;padding:5px 7px;margin:2px;font-size:12px}</style></head><body><h1>Steam — кандидати тегів</h1><p>Перевірено: ${rows.length} · ready: ${counts.ready??0} · missing: ${counts.missing??0} · error: ${counts.error??0}</p><p>Каталог відображає теґи з цього імпорту за правилами словника. Якщо відображаються тільки #ID, Steam не надав текстових назв.</p><table><tbody>${body}</tbody></table><p>Дата спостереження: ${escapeHtml(checkedAt)}</p></body></html>`;
}

const games = JSON.parse(await readFile(resolve(projectRoot,'src/data/games.json'),'utf8'));
const selectedGames = games.filter(game => readGameAppId(game) !== null).slice(0, limit);
const checkedAt = new Date().toISOString();
const rows = [];
for (let i=0;i<selectedGames.length;i++) {
  const game = selectedGames[i];
  const appId = readGameAppId(game);
  const result = await fetchTags(appId);
  rows.push({gameId:game.id,appId,title:game.originalTitle||game.title,...result});
  console.log(`${i+1}/${selectedGames.length} ${appId}: ${result.status} ${result.tags.length} тегів${result.reason ? ` — ${result.reason}` : ''}`);
  if (i+1 < selectedGames.length) await new Promise(done => setTimeout(done,250));
}
await mkdir(dirname(outputJson),{recursive:true});
let previous = {schemaVersion:1,rows:[]};
try {
  previous = JSON.parse(await readFile(outputJson,'utf8'));
  if (previous.schemaVersion !== 1 || !Array.isArray(previous.rows)) throw Error('Невідома схема Steam-звіту');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const next = mergeSteamTagPreview(previous,rows,games,checkedAt);
const temp = `${outputJson}.${randomUUID()}.tmp`;
try {
  await writeFile(temp,JSON.stringify(next,null,2)+'\n','utf8');
  await rename(temp,outputJson);
} finally {
  await rm(temp,{force:true});
}
await writeFile(outputHtml,renderHtml(rows,checkedAt),'utf8');
console.log(`Звіт: ${outputHtml}\nJSON: ${outputJson}`);
console.log('Каталог оновлює фільтри за збереженим знімком і правилами словника.');
