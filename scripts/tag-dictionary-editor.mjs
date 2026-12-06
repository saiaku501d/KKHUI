/** Local tag editorial center. Start: npm run admin:tags */
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, copyFile, rename, rm, appendFile } from 'node:fs/promises';
import { resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  GROUPS, SUGGESTED_TAGS, validateVocabulary, validateMappings,
  addDefinition, updateDefinition, seedDefinitions,
  summarize, reviewSteamCandidate, createSteamDisplayRule,
} from './tag-dictionary-core.mjs';
import { buildApprovedTagCatalog } from './steam-tag-approval-core.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const vocabularyFile = resolve(root, 'src/data/catalog-tags.json');
const mappingFile = resolve(root, 'config/steam-tag-map.json');
const previewFile = resolve(root, 'data/review/steam-tag-preview.json');
const gamesFile = resolve(root, 'src/data/games.json');
const backupDir = resolve(root, 'data/backups/manual');
const auditFile = resolve(root, 'data/review/tag-dictionary-edits.jsonl');
const portArg = Number(process.env.TAG_EDITOR_PORT ?? 4313);
if (!Number.isInteger(portArg) || portArg < 0 || portArg > 65535) throw Error('Некоректний TAG_EDITOR_PORT');
const csrf = randomBytes(32).toString('hex');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const htmlFile = (s) => `<span class="mono">${esc(s)}</span>`;
const opts = (values, selected) => values.map(([id,label]) => `<option value="${esc(id)}"${id === selected ? ' selected' : ''}>${esc(label)}</option>`).join('');
const groupOptions = (selected) => opts(Object.entries(GROUPS),selected);

async function readJson(path, fallback) {
  try { return JSON.parse(await readFile(path,'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw error;
  }
}
async function load() {
  const mappingData = await readJson(mappingFile);
  const vocabulary = validateVocabulary(await readJson(vocabularyFile));
  const mappings = validateMappings(mappingData,vocabulary);
  const preview = await readJson(previewFile,{schemaVersion:1,rows:[]});
  return {vocabulary,mappings,preview,games:await readJson(gamesFile)};
}
async function saveJson(file, data, audit) {
  const suffix = `${new Date().toISOString().replace(/[:.]/g,'-')}-${randomBytes(4).toString('hex')}`;
  await mkdir(backupDir,{recursive:true});
  const backup = resolve(backupDir, `${basename(file)}.${suffix}.bak.json`);
  await copyFile(file,backup);
  const temp = `${file}.${suffix}.tmp`;
  try {
    await writeFile(temp,JSON.stringify(data,null,2)+'\n','utf8');
    await rename(temp,file);
  } finally { await rm(temp,{force:true}).catch(()=>{}); }
  try {
    await mkdir(dirname(auditFile),{recursive:true});
    await appendFile(auditFile,JSON.stringify({at:new Date().toISOString(),target:basename(file),...audit})+'\n');
  } catch (error) {
    console.warn('Зміни записані, але журнал недоступний:', error.message);
  }
}
function layout(body,notice='') {
  return `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Редакторський центр теґів</title><style>
:root{color-scheme:dark}*{box-sizing:border-box}body{font:15px/1.5 system-ui,sans-serif;background:#111318;color:#e8eef6;margin:0}main{max-width:1440px;margin:auto;padding:24px 20px 80px}h1{font-size:1.65rem;margin:0}h2{font-size:1.14rem;margin:0 0 13px}.muted,small{color:#b1bdd1}.muted{font-size:.88rem}.panel{background:#1b202a;border:1px solid #354052;border-radius:12px;padding:18px;margin-top:20px}.stats{display:flex;flex-wrap:wrap;gap:10px;margin-top:20px}.stat{min-width:130px;flex:1;border:1px solid #3a485b;border-radius:9px;padding:12px;background:#202937}.stat strong{display:block;font-size:1.45rem}.stat small{display:block}.notice{padding:10px 13px;border-radius:8px;border:1px solid #476b68;background:#213833;margin-top:18px}.warning{border-color:#766344;background:#383021}.error{border-color:#ad5867;background:#42242b}.topline{display:flex;gap:15px;justify-content:space-between;align-items:start;flex-wrap:wrap}a{color:#a6c5ff}code,.mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:.83rem}code{color:#d8e4f8}table{border-collapse:collapse;width:100%}th,td{padding:10px 8px;border-top:1px solid #303c4c;vertical-align:middle;text-align:left;font-size:.85rem}th{font-weight:600;color:#adbbce}td:first-child{max-width:320px}input,select,button{font:inherit;color:#e8eef6}input,select{background:#121822;border:1px solid #4b5b72;border-radius:7px;padding:7px 8px;min-height:36px}input[type=text]{width:100%;min-width:120px}select{max-width:250px;width:100%}button{cursor:pointer;border-radius:7px;padding:8px 12px;background:#304e79;border:1px solid #6685b1;font-weight:600}button:hover{background:#3c6396}.small{padding:6px 9px;font-size:.8rem}.secondary{background:transparent;border-color:#5a6779}.secondary:hover{background:#293544}.inline{display:flex;align-items:center;gap:7px;flex-wrap:wrap}.wrap{overflow:auto}.form-row{display:grid;grid-template-columns:minmax(180px,1fr) 180px auto;gap:10px;align-items:end}.field{display:flex;flex-direction:column;gap:5px}.field label{font-size:.78rem;color:#b9c4d6}.badges{display:flex;flex-wrap:wrap;gap:5px}.badge{border:1px solid #4c5c71;border-radius:5px;padding:3px 6px;font-size:.73rem;color:#cad5e8}.count{font-variant-numeric:tabular-nums;font-weight:600}.right{text-align:right}.id{color:#a2b4cc}.foot{margin-top:24px;border-top:1px solid #3a4859;padding-top:14px}.danger{background:#57343c;border-color:#90535b}.danger:hover{background:#713d46}hr{border:0;border-top:1px solid #354052;margin:18px 0}.evidence{display:block;font-size:.75rem;max-width:360px;color:#a6b8d0}details{margin-top:5px}summary{cursor:pointer;color:#b3c9ec;font-size:.8rem}.btnrow{white-space:nowrap}.intro{max-width:1000px}.help{max-width:850px}@media(max-width:840px){.form-row{grid-template-columns:1fr 1fr}.wrap{overflow:auto}table{min-width:760px}}@media(max-width:560px){.form-row{grid-template-columns:1fr}.stat{min-width:105px}}
</style></head><body><main>${body}${notice ? `<div class="notice">${esc(notice)}</div>`:''}</main></body></html>`;
}
function actionForm(fields,inner,{className=''}={}) {
  return `<form class="${esc(className)}" action="/action" method="post"><input type="hidden" name="token" value="${csrf}">${fields}${inner}</form>`;
}
const candidateStatuses = {
  pending:'Не зіставлено', mapped:'Зіставлено', deferred:'Відкладено', rejected:'Відхилено',
};
const eventLabels = {
  ...candidateStatuses, unmapped:'Зіставлення прибрано', shown:'Показ увімкнено', hidden:'Показ вимкнено',
};
const visibilityLabel = candidate => candidate.mappedId ? (candidate.visible ? 'Показується' : 'Приховано') : '—';
const hidden = (name,value) => `<input type="hidden" name="${esc(name)}" value="${esc(value)}">`;
function tagFields(button) {
  return `<div class="form-row">
    <label class="field">Назва українською<input name="label" type="text" maxlength="80" required></label>
    <label class="field">Категорія<select name="group">${groupOptions('mechanics')}</select></label>
    <button type="submit">${esc(button)}</button>
  </div>`;
}
const noteField = '<label>Примітка <input type="text" name="note" maxlength="500"></label>';
function renderHistory(history, labels) {
  return history.length
    ? `<ol>${history.slice().reverse().map(item => `<li><time datetime="${esc(item.at)}">${esc(item.at)}</time> · ${esc(labels[item.status])}${item.tagId ? ` · <code>${esc(item.tagId)}</code>` : ''}${item.note ? ` — ${esc(item.note)}` : ''}</li>`).join('')}</ol>`
    : '<p class="muted">Записів ще немає.</p>';
}

function renderCandidate(c, vocabulary, allOptions) {
  const fields = hidden('steamTagId',c.steamTagId)
    + hidden('previous',c.mappedId) + hidden('previousReview',c.history.at(-1)?.at ?? '');
  const reviewFields = hidden('action','review-candidate') + fields;
  const mapForm = actionForm(reviewFields + hidden('status','mapped'),`<div class="inline">
    <label>Теґ каталогу <select name="tagId" required><option value="">— Обрати —</option>${opts(allOptions,c.mappedId)}</select></label>
    ${noteField}<button type="submit">${c.mappedId ? 'Оновити зіставлення' : 'Зберегти зіставлення'}</button></div>`);
  const visibilityForm = c.mappedId ? actionForm(reviewFields,`<div class="inline">${noteField}
    <button name="status" value="${c.visible ? 'hidden' : 'shown'}">${c.visible ? 'Приховати в каталозі' : 'Показувати в каталозі'}</button></div>`) : '';
  const reviewForm = actionForm(reviewFields,`<div class="inline">${noteField}
    ${c.mappedId
      ? '<button name="status" value="unmapped" class="secondary">Прибрати зіставлення</button>'
      : '<button name="status" value="rejected" class="secondary">Відхилити кандидата</button><button name="status" value="pending" class="secondary">На розгляд</button>'}</div>`);
  const assigned = new Set(vocabulary.assignments.filter(a=>a.tags.some(t=>t.id===c.mappedId)).map(a=>a.gameId));
  const games = c.games.map(game => {
    const appId = Number(game.appId);
    const title = Number.isSafeInteger(appId) && appId > 0
      ? `<a href="https://store.steampowered.com/app/${appId}/?l=ukrainian" rel="noopener noreferrer" target="_blank">${esc(game.title)}</a>` : esc(game.title);
    return `<tr><td>${title}</td><td>${assigned.has(game.gameId) ? 'Є в каталозі' : 'Теґ не показується'}</td></tr>`;
  }).join('');
  return `<section class="panel" id="tag-detail"><h2>${esc(c.catalogLabel ?? (c.name !== `#${c.steamTagId}` ? c.name : 'Теґ'))} · Steam #${c.steamTagId}</h2>
    <p><a href="https://store.steampowered.com/search/?tags=${c.steamTagId}&amp;l=ukrainian" rel="noopener noreferrer" target="_blank">Відкрити фільтр у Steam</a>${c.name !== `#${c.steamTagId}` ? ` · назва у звіті: ${esc(c.name)}` : ''}</p>
    <p>${candidateStatuses[c.status]}${c.mappedId ? ` · ${visibilityLabel(c)}` : ''} · Ігор у звіті: ${c.usage} · Ігор із теґом у каталозі: ${assigned.size}</p>
    ${!c.mappedId ? `<h3>Українська назва для цього теґу</h3>
      ${actionForm(hidden('action','create-steam-tag') + fields,tagFields('Зберегти назву'))}` : ''}
    ${!c.mappedId ? `<details><summary>Вибрати зі словника</summary>${mapForm}</details>` : mapForm}
    ${visibilityForm}
    <details><summary>Інші дії</summary>${reviewForm}</details>
    <details><summary>Історія рішень</summary>${renderHistory(c.history,eventLabels)}</details>
    <h3>Ігри-кандидати</h3>
    ${games ? `<div class="wrap"><table><thead><tr><th>Гра</th><th>Показ у каталозі</th></tr></thead><tbody>${games}</tbody></table></div>` : '<p class="muted">Немає ігор у поточному звіті.</p>'}
  </section>`;
}

function renderPage(state,params) {
  const {mappings,preview} = state;
  const {next:vocabulary} = buildApprovedTagCatalog(state);
  const notice = params.get('ok') ?? '';
  const summary = summarize(preview,vocabulary,mappings);
  const tags = vocabulary.definitions;
  const allOptions = tags.map(x=>[x.id,x.label]);
  const labels = new Map(tags.map(item=>[item.id,item.label]));
  const candidatesByTag = new Map();
  for (const candidate of summary.candidates) {
    if (!candidate.mappedId) continue;
    const games = candidatesByTag.get(candidate.mappedId) ?? new Set();
    for (const game of candidate.games) games.add(game.gameId);
    candidatesByTag.set(candidate.mappedId,games);
  }
  const definitions = tags.map(x=>{
    const tagIds = mappings.mappings.filter(m=>m.tagId===x.id).map(m=>`<a href="/?steam=${m.steamTagId}#tag-detail">#${m.steamTagId}</a>`);
    return `<tr><td>${htmlFile(x.id)}</td><td colspan="2">${actionForm(`<input type="hidden" name="action" value="edit"><input type="hidden" name="id" value="${esc(x.id)}"><input type="hidden" name="previous" value="${esc(JSON.stringify(x))}">`, `<div class="inline"><input type="text" name="label" aria-label="Назва тегу ${esc(x.id)}" value="${esc(x.label)}" maxlength="80" required style="flex:1 1 180px"><select name="group" aria-label="Група тегу ${esc(x.id)}">${groupOptions(x.group)}</select><button type="submit" class="small">Зберегти</button></div>`)}</td><td class="right count">${candidatesByTag.get(x.id)?.size ?? 0}</td><td class="right count">${summary.assignedCounts.get(x.id)??0}</td><td>${tagIds.join(', ')||'—'}</td></tr>`;
  }).join('');
  const candidateRows = new Map(summary.candidates.map(candidate=>[candidate.steamTagId,candidate]));
  const historyById = new Map();
  for (const item of mappings.reviewHistory ?? []) {
    if (!historyById.has(item.steamTagId)) historyById.set(item.steamTagId,[]);
    historyById.get(item.steamTagId).push(item);
    if (!candidateRows.has(item.steamTagId)) candidateRows.set(item.steamTagId,{
      steamTagId:item.steamTagId,name:item.name,usage:0,games:[],mappedId:'',
    });
  }
  for (const mapping of mappings.mappings) {
    const item = candidateRows.get(mapping.steamTagId) ?? {
      steamTagId:mapping.steamTagId,name:`#${mapping.steamTagId}`,usage:0,games:[],
    };
    candidateRows.set(mapping.steamTagId,{...item,mappedId:mapping.tagId,visible:mapping.visible === true});
  }
  for (const candidate of candidateRows.values()) {
    candidate.history = historyById.get(candidate.steamTagId) ?? [];
    if (candidate.name === `#${candidate.steamTagId}`) {
      candidate.name = candidate.history.find(item=>item.name !== candidate.name)?.name ?? candidate.name;
    }
    candidate.status = candidate.mappedId ? 'mapped' : candidate.history.at(-1)?.status ?? 'pending';
    if (candidate.status === 'unmapped') candidate.status = 'pending';
  }
  const selected = candidateRows.get(Number(params.get('steam')));
  const search = (params.get('q') ?? '').trim().slice(0,120);
  const query = search.toLocaleLowerCase('uk');
  const status = params.get('status') ?? '';
  const sort = params.get('sort') ?? 'frequency';
  const visibility = params.get('visibility') ?? '';
  const candidateBody = [...candidateRows.values()]
    .filter(c=>(!status || c.status===status)
      && (!visibility || (c.mappedId && visibility === (c.visible ? 'shown' : 'hidden')))
      && [c.steamTagId,c.name,labels.get(c.mappedId),...c.games.map(game=>game.title)]
        .some(value=>String(value ?? '').toLocaleLowerCase('uk').includes(query)))
    .sort((a,b)=>(sort==='name' ? a.name.localeCompare(b.name,'uk') : b.usage-a.usage) || a.steamTagId-b.steamTagId)
    .map(c=>{
      const link = new URLSearchParams({q:search,status,sort,visibility,steam:String(c.steamTagId)});
      return `<tr><td><a href="/?${esc(link)}#tag-detail">${esc(c.name)}</a>${c.name !== `#${c.steamTagId}` ? ` <code>#${c.steamTagId}</code>` : ''}</td>
        <td class="right count">${c.usage}</td><td class="right count">${c.mappedId ? summary.assignedCounts.get(c.mappedId) ?? 0 : '—'}</td>
        <td>${esc(labels.get(c.mappedId) ?? '—')}</td><td>${candidateStatuses[c.status]}</td><td>${visibilityLabel(c)}</td></tr>`;
    }).join('');
  if (selected) selected.catalogLabel = labels.get(selected.mappedId);
  const seedList = SUGGESTED_TAGS.filter(t=>!tags.some(x=>x.id===t.id)).map(x=>x.label).join(', ');
  const body = `<div class="topline"><div><h1>Редакторський центр теґів</h1><p class="muted intro">Збережи українську назву для Steam ID й окремо виріши, чи показувати теґ у каталозі.</p></div><div class="badge">127.0.0.1 · локально</div></div>
  ${notice?`<div class="notice">${esc(notice)}</div>`:''}
  <div class="stats"><div class="stat"><strong>${tags.length}</strong><small>Тегів у словнику</small></div><div class="stat"><strong>${summary.observedRows}</strong><small>Ігор у останньому Steam-звіті</small></div><div class="stat"><strong>${summary.mappedCount}</strong><small>Відповідностей Steam</small></div><div class="stat"><strong>${summary.unassignedCount}</strong><small>Незіставлених тегів зі звіту</small></div></div>
  ${selected ? renderCandidate(selected,vocabulary,allOptions) : ''}
  <section class="panel" id="candidates"><h2>Кандидати Steam</h2><p class="muted">Остання спроба імпорту: ${esc(preview?.checkedAt ?? 'ще не сформовано')}. Якщо Steam не відповів, показано останні успішні дані.</p>
  <form class="inline" method="get" action="/"><label>Назва теґу або гри <input type="search" name="q" value="${esc(search)}" maxlength="120"></label>
    <label>Зіставлення <select name="status">${opts([['','Усі'],...Object.entries(candidateStatuses)],status)}</select></label>
    <label>Видимість <select name="visibility">${opts([['','Усі'],['shown','Показується'],['hidden','Зіставлено й приховано']],visibility)}</select></label>
    <label>Порядок <select name="sort">${opts([['frequency','За кількістю ігор'],['name','За назвою']],sort)}</select></label>
    <button>Показати</button></form>
  <div class="wrap"><table><thead><tr><th>Теґ Steam</th><th class="right">Ігор у звіті</th><th class="right">Ігор із теґом у каталозі</th><th>Теґ каталогу</th><th>Зіставлення</th><th>Видимість</th></tr></thead>
    <tbody>${candidateBody || '<tr><td colspan="6">Кандидатів не знайдено.</td></tr>'}</tbody></table></div></section>
  <section class="panel" id="dictionary"><h2>Словник каталогу</h2><div class="wrap"><table><thead><tr><th>ID</th><th colspan="2">Назва та категорія</th><th class="right">Ігор у звіті</th><th class="right">Ігор із теґом</th><th>Steam ID</th></tr></thead><tbody>${definitions || '<tr><td colspan="6">Теґи відсутні</td></tr>'}</tbody></table></div><hr><h2>Додати теґ до словника</h2>
  ${actionForm(hidden('action','add'),tagFields('Додати до словника'))}
  ${seedList ? `<hr><p class="muted">Необов’язковий стартовий набір (без Steam ID і без призначення іграм): ${esc(seedList)}.</p>${actionForm(`<input type="hidden" name="action" value="seed">`,`<button type="submit" class="secondary">Додати відсутні рекомендовані теги</button>`)}` : ''}</section>
  <footer class="foot muted">Файли: <code>src/data/catalog-tags.json</code> і <code>config/steam-tag-map.json</code>. Перед кожним записом створюється резервна копія в <code>data/backups/manual/</code>. Журнал: <code>data/review/tag-dictionary-edits.jsonl</code>.</footer>`;
  return layout(body);
}
const headers = {
  'Content-Type':'text/html; charset=utf-8',
  'Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'X-Frame-Options':'DENY',
  'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};
function send(res,status,body,extra={}) { res.writeHead(status,{...headers,...extra});res.end(body); }
async function postBody(req) {
  const chunks=[];let size=0;
  for await (const chunk of req) {
    size+=chunk.length;
    if (size>64*1024) throw Error('Форма перевищує обмеження 64 КБ');
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}
function isAllowedRequest(req,base) {
  const contentType = String(req.headers['content-type']??'').split(';')[0].trim().toLowerCase();
  const origin=req.headers.origin;
  const site=req.headers['sec-fetch-site'];
  return contentType==='application/x-www-form-urlencoded'
    && (!site||site==='same-origin')
    && (!origin||origin===base||(origin==='null'&&site==='same-origin'));
}
async function mutate(form) {
  const state = await load();
  const action = form.get('action');
  if (action === 'add') {
    const fields = Object.fromEntries(form);
    const id = fields.id || `tag-${randomUUID()}`;
    const next = addDefinition(state.vocabulary,{...fields,id});
    await saveJson(vocabularyFile,next,{action,id});
    return 'Новий тег додано до словника. Призначення ігор не змінено.';
  }
  if (action === 'edit') {
    const next = updateDefinition(state.vocabulary,Object.fromEntries(form));
    if (JSON.stringify(next)!==JSON.stringify(state.vocabulary)) await saveJson(vocabularyFile,next,{action,id:form.get('id')});
    return 'Назву або групу тегу збережено.';
  }
  if (action === 'seed') {
    const {next,added}=seedDefinitions(state.vocabulary);
    if (added) await saveJson(vocabularyFile,next,{action,added});
    return added ? `Додано ${added} тегів. Зіставлення з Steam і призначення ігор не змінювалися.`:'Усі рекомендовані теги вже існують.';
  }
  if (action === 'create-steam-tag') {
    const next = createSteamDisplayRule(state,Object.fromEntries(form),new Date().toISOString());
    // Publish the definition first so readers never see a rule pointing at a missing tag.
    if (next.vocabulary !== state.vocabulary)
      await saveJson(vocabularyFile,next.vocabulary,{action,id:next.id});
    await saveJson(mappingFile,next.mappings,{action,...next.mappings.reviewHistory.at(-1)});
    return 'Українську назву та зіставлення збережено.';
  }
  if (action === 'review-candidate') {
    const fields = Object.fromEntries(form);
    const next = reviewSteamCandidate(state,fields,new Date().toISOString());
    await saveJson(mappingFile,next,{action,...next.reviewHistory.at(-1)});
    return 'Рішення щодо теґу збережено.';
  }
  throw Error('Невідома дія');
}
let queue=Promise.resolve();
const server=createServer(async(req,res)=>{
  const base=`http://127.0.0.1:${server.address()?.port??portArg}`;
  const pathname=new URL(req.url??'/',base).pathname;
  try {
    if(req.method==='GET'&&pathname==='/') {
      send(res,200,renderPage(await load(),new URL(req.url,base).searchParams));
    } else if(req.method==='POST'&&pathname==='/action') {
      if(!isAllowedRequest(req,base)) return send(res,403,layout('<h1>Неприпустимий запит</h1>'));
      const form=await postBody(req);
      if(form.get('token')!==csrf) return send(res,403,layout('<h1>CSRF-токен не збігається. Перезапусти форму.</h1>'));
      const task=queue.then(()=>mutate(form));
      queue=task.catch(()=>{});
      const message=await task;
      const redirect = new URLSearchParams({ok:message});
      const steamTagId = Number(form.get('steamTagId'));
      if (Number.isSafeInteger(steamTagId) && steamTagId > 0) redirect.set('steam',String(steamTagId));
      res.writeHead(303,{...headers,Location:`/?${redirect}${redirect.has('steam') ? '#tag-detail' : ''}`});res.end();
    } else send(res,404,layout('<h1>Сторінку не знайдено</h1>'));
  } catch(error) {
    console.error('Помилка редактора:',error);
    send(res,400,layout(`<h1>Не вдалося зберегти</h1><p class="notice error">${esc(error.message)}</p><p><a href="/">Повернутися до словника</a></p>`));
  }
});
server.on('error',e=>{console.error('Не вдалося запустити редактор:',e.message);process.exitCode=1;});
server.listen(portArg,'127.0.0.1',()=>console.log(`Редакторський центр теґів: http://127.0.0.1:${server.address().port}`));
