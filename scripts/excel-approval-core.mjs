import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nameKey, looseKey, analyzeRows, normalizeSteamId } from './excel-import-matcher.mjs';
import { generateIdentifiers } from './id-utils.mjs';

export const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const PATHS = {
  preview: join(ROOT, 'data/review/excel-preview.json'),
  decisions: join(ROOT, 'data/review/excel-decisions.json'),
  games: join(ROOT, 'src/data/games.json'),
  developers: join(ROOT, 'src/data/developers.json'),
  validator: join(ROOT, 'scripts/validate-data.mjs'),
  backups: join(ROOT, 'data/backups/manual'),
  audit: join(ROOT, 'data/review/excel-import-applied.jsonl'),
};
export const sha = value => createHash('sha256').update(value).digest('hex');
export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
export const allowedTypes = ['person','studio','team','unknown'];

function problem(message) { throw new Error(message); }
export async function readJson(path) { return JSON.parse(await readFile(path, 'utf8')); }
export async function loadPreview(paths = PATHS) {
  const raw = await readFile(paths.preview,'utf8');
  const report = JSON.parse(raw);
  if (!report?.meta?.readOnly || !/^[a-f0-9]{64}$/.test(report.meta.sourceSha256 ?? '') ||
      !Array.isArray(report.rows) || !Number.isInteger(report.summary?.total) || report.rows.length !== report.summary.total) {
    problem('Формат excel-preview.json некоректний. Повторно запусти попередній перегляд.');
  }
  const numbers = report.rows.map(r => r.rowNumber);
  if (new Set(numbers).size !== numbers.length || numbers.some(n => !Number.isInteger(n))) {
    problem('У попередньому перегляді повторюються номери рядків.');
  }
  return { report, fingerprint: sha(raw) };
}
export async function loadDecisions(previewHash, paths = PATHS) {
  let decisions;
  try { decisions = await readJson(paths.decisions); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    decisions = { schemaVersion: 1, previewSha256: previewHash, rows: {} };
  }
  if (decisions.schemaVersion !== 1 || typeof decisions.rows !== 'object' || Array.isArray(decisions.rows) ||
      decisions.previewSha256 !== previewHash) {
    problem('Рішення належать іншому excel-preview.json. Спочатку архівуй попередні рішення і створюй нові.');
  }
  return decisions;
}
export async function saveDecisions(decisions, paths = PATHS) {
  await mkdir(dirname(paths.decisions), { recursive:true });
  await writeFile(paths.decisions, JSON.stringify(decisions,null,2)+'\n', 'utf8');
}

function assertString(value, label, max=300) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) problem(`Некоректне поле «${label}».`);
  return value.trim();
}
function assertDecisionShape(row, decision) {
  if (!decision || !['skip','create','attach'].includes(decision.action)) problem(`Excel №${row.rowNumber}: не обрано дію.`);
  if (decision.action === 'skip') return;
  if (decision.action === 'create' && row.gameMatch.status !== 'new') {
    problem(`Excel №${row.rowNumber}: створення дозволене лише для гри зі статусом «Новий кандидат».`);
  }
  if (decision.action === 'attach' && (row.gameMatch.status !== 'matched' || row.gameMatch.candidates.length !== 1 ||
      decision.gameId !== row.gameMatch.candidates[0].id)) {
    problem(`Excel №${row.rowNumber}: прив'язка дозволена лише до однозначно знайденої гри.`);
  }
  if (decision.action === 'create' && !(String(row.title ?? '').trim() || String(row.originalTitle ?? '').trim())) {
    problem(`Excel №${row.rowNumber}: немає назви нової гри.`);
  }
  if (!Array.isArray(decision.developers) || decision.developers.length !== row.developerMatches.length) {
    problem(`Excel №${row.rowNumber}: потрібно визначити дію для кожного розробника.`);
  }
  decision.developers.forEach((choice,i) => {
    const match = row.developerMatches[i];
    if (!choice || !['existing','new','ignore'].includes(choice.mode)) problem(`Excel №${row.rowNumber}, розробник №${i+1}: немає рішення.`);
    if (choice.mode === 'existing') assertString(choice.id,'ID розробника',200);
    if (choice.mode === 'new') {
      if (match.status !== 'new') problem(`Excel №${row.rowNumber}: не можна створювати розробника, який має кандидатів на збіг.`);
      if (!allowedTypes.includes(choice.type)) problem(`Excel №${row.rowNumber}: некоректний тип розробника.`);
      assertString(choice.country, 'країна розробника', 150);
    }
  });
}

export function buildPlan(report, decisions, games, developers) {
  if (![games, developers].every(Array.isArray)) problem('Некоректні games.json/developers.json.');
  const current = analyzeRows(report.rows.map(r => ({
    rowNumber:r.rowNumber, title:r.title, originalTitle:r.originalTitle,
    developerNames:r.developerNames, steamAppId:r.steamAppId, year:r.year,
  })), games, developers);
  const oldGameIds = new Set(games.map(g => g.id));
  const devById = new Map(developers.map(d => [d.id,d]));
  const decisionsRows = decisions.rows ?? {};
  for (const number of Object.keys(decisionsRows)) {
    if (!report.rows.some(row => String(row.rowNumber) === number)) problem(`Є рішення для відсутнього рядка Excel №${number}.`);
  }
  const nextGames = structuredClone(games);
  const nextDevelopers = structuredClone(developers);
  const createdDevByName = new Map();
  const newGameKeys = new Map();
  const metrics = { skipped:0, createdGames:0, updatedGames:0, createdDevelopers:0, unchangedGames:0 };
  const operations = [];

  // Перевіряємо всі рішення та зміни зіставлення, ДО створення жодного запису.
  report.rows.forEach((row, i) => {
    const decision = decisionsRows[String(row.rowNumber)];
    if (!decision) problem(`Рядок Excel №${row.rowNumber} не переглянуто. Познач «Пропустити» або підтвердь імпорт.`);
    assertDecisionShape(row, decision);
    if (decision.action === 'skip') return;
    const fresh = current.rows[i];
    const beforeCandidates = (row.gameMatch.candidates ?? []).map(x=>x.id).sort().join('|');
    const afterCandidates = (fresh.gameMatch.candidates ?? []).map(x=>x.id).sort().join('|');
    if (fresh.gameMatch.status !== row.gameMatch.status || beforeCandidates !== afterCandidates) {
      problem(`Excel №${row.rowNumber}: каталог змінився після попереднього перегляду. Перезапусти аналіз та підтвердження.`);
    }
    row.developerMatches.forEach((d,j) => {
      const f = fresh.developerMatches[j];
      if (!f || f.status !== d.status || f.candidates.map(x=>x.id).sort().join('|') !== d.candidates.map(x=>x.id).sort().join('|')) {
        problem(`Excel №${row.rowNumber}, «${d.name}»: змінилося зіставлення розробника.`);
      }
    });
  });

  for (const row of report.rows) {
    const decision = decisionsRows[String(row.rowNumber)];
    if (decision.action === 'skip') { metrics.skipped++; continue; }
    const resolved = [];
    for (let i=0;i<row.developerMatches.length;i++) {
      const match = row.developerMatches[i];
      const choice = decision.developers[i];
      if (choice.mode === 'ignore') continue;
      if (choice.mode === 'existing') {
        if (!devById.has(choice.id)) problem(`Excel №${row.rowNumber}: ID розробника ${choice.id} не існує.`);
        if (!match.candidates.some(c=>c.id === choice.id) || match.status !== 'matched') {
          problem(`Excel №${row.rowNumber}: можна прив'язувати лише до однозначно знайденого розробника. Псевдоніми та неоднозначні назви спершу перевір вручну.`);
        }
        resolved.push(choice.id);
      } else {
        const key = nameKey(match.name);
        if (!key) problem(`Excel №${row.rowNumber}: порожня назва розробника.`);
        const saved = createdDevByName.get(key);
        if (saved) {
          if (saved.type !== choice.type || saved.country !== choice.country.trim()) {
            problem(`Excel №${row.rowNumber}: одна назва нового розробника має різні типи/країни в рішеннях.`);
          }
          resolved.push(saved.id); continue;
        }
        // Схожі варіанти назв не можна створювати без перевірки — ризик дублікатів.
        if (nextDevelopers.some(d => looseKey(d.name) === looseKey(match.name) || (d.aliases??[]).some(a=>looseKey(a.name)===looseKey(match.name)))) {
          problem(`Excel №${row.rowNumber}: «${match.name}» схожий на наявного розробника. Уточни назву в каталозі та перезапусти перегляд.`);
        }
        const { id,slug } = generateIdentifiers('developer', match.name, nextDevelopers);
        const dev = {id,slug,name:match.name,type:choice.type,country:choice.country.trim(),aliases:[],links:[]};
        nextDevelopers.push(dev);
        devById.set(id,dev);
        createdDevByName.set(key,dev);
        resolved.push(id);
        metrics.createdDevelopers++;
      }
    }
    const selected = [...new Set(resolved)];
    if (decision.action === 'attach') {
      const game = nextGames.find(g=>g.id===decision.gameId);
      if (!game || !oldGameIds.has(game.id)) problem(`Excel №${row.rowNumber}: гри ${decision.gameId} немає.`);
      const additions = selected.filter(id => !game.developerIds.includes(id));
      if (!additions.length) {metrics.unchangedGames++; continue;}
      game.developerIds = [...game.developerIds, ...additions];
      game.updatedAt = new Date().toISOString().slice(0,10);
      metrics.updatedGames++;
      operations.push({rowNumber:row.rowNumber,action:'attach',gameId:game.id,developerIds:additions});
      continue;
    }
    const title = String(row.title ?? '').trim();
    const originalTitle = String(row.originalTitle ?? '').trim();
    const steamId = normalizeSteamId(row.steamAppId);
    if (steamId === null || (String(row.steamAppId??'').trim() && !steamId)) problem(`Excel №${row.rowNumber}: некоректний Steam AppID.`);
    const yearRaw = String(row.year??'').trim();
    if (yearRaw && (!/^\d{4}$/.test(yearRaw) || Number(yearRaw)<1970 || Number(yearRaw)>2200)) {
      problem(`Excel №${row.rowNumber}: некоректний рік ${yearRaw}. Виправ джерело або пропусти запис.`);
    }
    const key = steamId ? `steam:${steamId}` : `name:${nameKey(originalTitle || title)}`;
    if (newGameKeys.has(key)) problem(`Excel №${row.rowNumber}: повторюється нова гра з рядком №${newGameKeys.get(key)}.`);
    newGameKeys.set(key,row.rowNumber);
    if (steamId && nextGames.some(g=>normalizeSteamId(g.steam?.appId) === steamId)) problem(`Excel №${row.rowNumber}: Steam ID уже використовується.`);
    if (nextGames.some(g=>nameKey(g.originalTitle || g.title) === nameKey(originalTitle || title))) problem(`Excel №${row.rowNumber}: назва гри вже існує в каталозі.`);
    const {id,slug} = generateIdentifiers('game', originalTitle || title, nextGames);
    const game = {
      id,slug,title,originalTitle,developerIds:selected,
      releaseStatus:'not_collected',year:yearRaw?Number(yearRaw):null,genres:[],adultContent:{level:'explicit'},
      localization:{uk:'not_collected',ru:'not_collected'},regionalAvailability:[],
      steam:{appId:steamId||null,listingStatus:steamId?'unknown':'not_collected'},
      links:[],
      createdAt:new Date().toISOString().slice(0,10),
    };
    nextGames.push(game);
    metrics.createdGames++;
    operations.push({rowNumber:row.rowNumber,action:'create',gameId:id,developerIds:selected});
  }
  return {nextGames,nextDevelopers,metrics,operations};
}

export function validateDecision(row, decision) {
  assertDecisionShape(row, decision);
}
