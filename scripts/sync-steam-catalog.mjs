import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {esc, normalizeAppId} from './steam-cover-lib.mjs';
import {matchesSteamApp} from '../src/lib/warning-scores.ts';
import {availabilityLabels} from '../src/lib/labels.ts';

const root = fileURLToPath(new URL('../',import.meta.url));
const at = path => join(root,path);
const startedAt = new Date().toISOString();
const steps = [];

function run(label, script, args = []) {
  console.log(`\n${label}`);
  const result = spawnSync(process.execPath,[at(`scripts/${script}`),...args], {
    cwd:root, stdio:'inherit', windowsHide:true,
    env:{...process.env, NODE_USE_ENV_PROXY:process.env.NODE_USE_ENV_PROXY ?? '1'},
  });
  const ok = result.status === 0 && !result.error;
  steps.push({label, status:ok ? 'Готово' : 'Помилка', ok});
  if (!ok) console.error(`${label} · ${result.error?.message ?? result.signal ?? `код ${result.status}`}`);
  return ok;
}

async function readJson(path, fallback) {
  try { return JSON.parse(await readFile(at(path),'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw error;
  }
}

async function writeCoverage() {
  const [games, facts, metadata, languages, tableCheck] = await Promise.all([
    readJson('src/data/games.json'),
    readJson('data/derived/steam-facts.json',{entries:{}}),
    readJson('data/reports/steam-changes.json',{}),
    readJson('data/reports/steam-language-changes.json',{}),
    readJson('data/reports/steam-localization-check.json',{}),
  ]);
  const regionCheck = await readJson('data/reports/steam-region-check.json',{});
  const regionLabels = {available:'так', unavailable:'ні', unknown:'невідомо', not_applicable:'безкоштовна'};
  const regionLabel = fact => fact?.regions
    ? `сторінка: ${regionLabels[fact.regions.ru.access] ?? '—'}, продаж: ${regionLabels[fact.regions.ru.purchase] ?? '—'}`
    : 'Даних немає';
  const stateLabels = {
    listed:'Зазначена в Steam',
    not_listed:'У Steam не зазначена',
    unknown:'Не підтверджено Steam',
  };
  function languageLabel(fact, code) {
    if (!fact) return 'Знімка немає';
    const state = fact.states?.[code];
    if (state === 'not_listed' && fact.languageSource !== 'storebrowse') return stateLabels.unknown;
    return stateLabels[state] ?? stateLabels.unknown;
  }
  const targets = games.filter(game => normalizeAppId(game.steam?.appId));
  const errors = new Map((metadata.checkedAt >= startedAt ? metadata.errors ?? [] : []).map(item=>[item.gameId,item.message]));
  const tableErrors = new Map((tableCheck.checkedAt >= startedAt ? tableCheck.errors ?? [] : [])
    .map(item=>[item.appId,item.message]));
  const retained = new Set(languages.generatedAt >= startedAt ? languages.retained ?? [] : []);
  const table = targets.map(game => {
    const id = normalizeAppId(game.steam.appId);
    const url = `https://store.steampowered.com/app/${id}/`;
    const entry = facts.entries?.[game.id];
    const fact = String(entry?.appId) === String(id) && matchesSteamApp(entry.sourceUrl,id) ? entry : undefined;
    const freshTable = fact?.languageSource === 'storebrowse' && fact.checkedAt >= startedAt;
    const outcome = freshTable ? 'Оновлено за таблицею мов' : tableErrors.get(id) ?? errors.get(game.id) ??
      (retained.has(game.id) ? 'Збережено попередній список' : fact?.checkedAt >= startedAt ? 'Оновлено зі скороченого списку' : '—');
    return `<tr><th scope="row"><a href="${url}">${esc(game.title || game.originalTitle || game.id)}</a></th>
      <td>${esc(availabilityLabels[game.localization?.ru] ?? 'Невідомо')}</td>
      <td>${esc(languageLabel(fact,'ru'))}</td>
      <td>${esc(languageLabel(fact,'uk'))}</td>
      <td>${esc(regionLabel(fact))}</td>
      <td>${fact ? esc(fact.checkedAt.slice(0,10)) : '—'}</td>
      <td>${esc(outcome)}</td></tr>`;
  }).join('');
  const stepSummary = steps.map(step => `<li>${esc(step.label)} · ${step.status}</li>`).join('');
  const metadataSummary = metadata.checkedAt >= startedAt
    ? `<p>Відповіді Steam отримано для ${esc(metadata.successful)} із ${targets.length} ігор.</p>` : '';
  const tableSummary = (tableCheck.checkedAt >= startedAt
    ? `<p>Повні таблиці мов Steam отримано для ${esc(tableCheck.successful)} із ${esc(tableCheck.targets)} AppID.</p>` : '') +
    (regionCheck.checkedAt >= startedAt
      ? `<p>Доступність у російському регіоні отримано для ${esc(regionCheck.successful)} із ${esc(regionCheck.targets)} AppID.</p>` : '');
  const reportLinks = [
    ['data/review/steam-cover-preview.html','../review/steam-cover-preview.html',
      coversChecked ? 'Звіт обкладинок' : 'Останній збережений звіт обкладинок'],
    ['data/reports/steam-language-changes.json','steam-language-changes.json','Зміни мовних статусів'],
  ].filter(([path]) => existsSync(at(path))).map(([,href,label]) => `<a href="${href}">${label}</a>`).join(' · ');
  await mkdir(at('data/reports'),{recursive:true});
  await writeFile(at('data/reports/steam-sync.html'),`<!doctype html><html lang="uk"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Синхронізація Steam</title>
<style>html{color-scheme:dark}body{margin:28px auto;padding:0 16px;max-width:1100px;background:#111722;color:#eff3fa;font:15px system-ui}a{color:#bacaff}.results{overflow:auto}table{width:100%;border-collapse:collapse;background:#1c2533}th,td{text-align:left;padding:10px;border-bottom:1px solid #3d485a}td{min-width:110px}li{margin:5px 0}</style>
<h1>Синхронізація Steam</h1><p>Початок запуску · ${esc(startedAt)}</p><ul>${stepSummary}</ul>${metadataSummary}${tableSummary}
${reportLinks ? `<p>${reportLinks}</p>` : ''}
<h2>Мови й російський регіон · ${targets.length} ігор зі Steam AppID</h2>
<p>Достатньо підтримки тексту, звуку або субтитрів. «У Steam не зазначена» означає, що у повній таблиці Steam немає підтримки цієї мови. Інші видання гри можуть мати власні локалізації.</p>
<div class="results"><table><thead><tr><th scope="col">Гра</th><th scope="col">Російська в каталозі</th><th scope="col">Російська в Steam</th><th scope="col">Українська в Steam</th><th scope="col">Росія в Steam</th><th scope="col">Дата знімка UTC</th><th scope="col">Останній запуск</th></tr></thead><tbody>${table}</tbody></table></div>
</html>\n`,'utf8');
  console.log('Звіт про Steam · data/reports/steam-sync.html');
}

run('Оновлення даних Steam','check-steam.mjs');
run('Отримання повних таблиць мов Steam','check-steam-localizations.mjs');
run('Отримання доступності в російському регіоні','check-steam-regions.mjs');
if (existsSync(at('data/external/steam.json')) || existsSync(at('data/external/steam-localizations.json')) ||
    existsSync(at('data/external/steam-regions.json')) || existsSync(at('data/derived/steam-facts.json'))) {
  const normalized = run('Нормалізація мов і регіону','normalize-steam.mjs');
  if (normalized) run('Пропозиції для перевірки мов','reconcile-steam.mjs');
}
if (existsSync(at('data/history/steam/observations.json'))) run('Зміни в історії Steam','diff-steam-history.mjs');
const coversChecked = run('Перевірка наявних і відсутніх обкладинок Steam','steam-cover-pipeline.mjs',['scan','--refresh']);
run('Оновлення редакторської черги','review-queue.mjs',['build']);
await writeCoverage();
if (steps.some(step=>!step.ok)) process.exitCode = 1;
