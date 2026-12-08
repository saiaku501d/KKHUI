/**
 * Convert browser-collected itch.io page URL + og:image URL pairs (TSV)
 * into the EXACT report structure used by scripts/itch-cover-pipeline.mjs.
 * Does not fetch itch.io pages and does not change games.json.
 *
 * Usage: node scripts/import-itch-cover-urls.mjs --file "data/inbox/itch-cover-urls.tsv"
 */
import { readFile, writeFile, mkdir, copyFile, rename, rm } from 'node:fs/promises';
import { join, dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import {
  sha256, esc, itchLinks, canonicalPageUrl,
  validItchPageUrl, itchCoverUrlIssue,
} from './itch-cover-lib.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const projectPath = (...parts) => join(root, ...parts);
const GAMES = projectPath('src', 'data', 'games.json');
const REPORT = projectPath('data', 'review', 'itch-cover-candidates.json');
const PREVIEW = projectPath('data', 'review', 'itch-cover-preview.html');
const DECISIONS = projectPath('data', 'review', 'itch-cover-decisions.json');
const BACKUPS = projectPath('data', 'backups', 'manual');

function fail(message) { throw new Error(message); }
const titleFor = (game) => String(game.title || game.originalTitle || game.id);
function recordHash(game) {
  return sha256(JSON.stringify({
    id: game.id,
    cover: game.covers?.itch ?? null,
    itchPages: itchLinks(game),
  }));
}

function parseTsv(raw) {
  const result = [];
  const urls = new Map();
  const problems = [];
  const lines = raw.replace(/^\uFEFF/, '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;
    if (/^pageurl\t(?:coverurl|imageurl)$/i.test(line)) continue;
    const fields = line.split('\t');
    if (fields.length !== 2) {
      problems.push(`Рядок ${i + 1}: очікується рівно 2 колонки, розділені TAB.`);
      continue;
    }
    const pageInput = fields[0].trim();
    const sourceUrl = fields[1].trim();
    let pageUrl;
    try {
      const u = new URL(pageInput);
      u.hash = '';
      u.search = '';
      pageUrl = canonicalPageUrl(u.toString());
    } catch {
      problems.push(`Рядок ${i + 1}: некоректний URL сторінки.`);
      continue;
    }
    if (!validItchPageUrl(pageUrl)) {
      problems.push(`Рядок ${i + 1}: очікується публічна сторінка на *.itch.io (HTTPS).`);
      continue;
    }
    const imageUrlIssue = itchCoverUrlIssue(sourceUrl);
    if (imageUrlIssue) {
      problems.push(`Рядок ${i + 1}: некоректний URL обкладинки. ${imageUrlIssue}`);
      continue;
    }
    if (urls.has(pageUrl)) {
      if (urls.get(pageUrl) !== sourceUrl) {
        problems.push(`Рядок ${i + 1}: для тієї самої сторінки вказані різні обкладинки.`);
      }
      continue;
    }
    urls.set(pageUrl, sourceUrl);
    result.push({pageUrl, sourceUrl, lineNumber: i + 1});
  }
  if (problems.length) {
    fail(`Знайдено ${problems.length} некоректних рядків у TSV (звіт не змінено):\n${problems.join('\n')}`);
  }
  if (!result.length) fail('Файл не містить пар URL. Скопіюй хоча б один рядок з консолі браузера.');
  return result;
}

function makePreview(entries) {
  const cards = entries.map((entry) => `<article>
    <div class="cover"><img src="${esc(entry.sourceUrl)}" alt="Обкладинка ${esc(entry.title)}" loading="lazy" referrerpolicy="no-referrer"></div>
    <div class="meta"><h2>${esc(entry.title)}</h2><p><code>${esc(entry.gameId)}</code></p>
      <p><a href="${esc(entry.pageUrl)}" target="_blank" rel="noopener noreferrer">Сторінка гри</a></p>
      <p><a href="${esc(entry.sourceUrl)}" target="_blank" rel="noopener noreferrer">URL зображення</a></p>
    </div>
  </article>`).join('\n');
  return `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Itch — обкладинки з браузера</title><style>
    body{background:#111318;color:#f1f3f8;font:15px system-ui;margin:25px auto;max-width:1200px;padding:0 18px}
    a{color:#a7baff} .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:16px}
    article{border:1px solid #394252;border-radius:10px;overflow:hidden;background:#1d222b}
    .cover{aspect-ratio:2/3;background:#282d39;overflow:hidden}.cover img{width:100%;height:100%;object-fit:cover}
    .meta{padding:12px;overflow-wrap:anywhere}.meta h2{font-size:15px}.meta p{font-size:12px}
    </style></head><body><h1>Кандидати itch.io (з браузера)</h1>
    <p>Знайдено ${entries.length} пар. Відповідність зображень іграм потрібно перевірити вручну перед схваленням. Дозвіл на використання не підтверджено.</p>
    <div class="grid">${cards}</div></body></html>`;
}

async function atomicWrite(path, text) {
  const tmp = `${path}.${process.pid}-${randomBytes(4).toString('hex')}.tmp`;
  await mkdir(dirname(path), {recursive:true});
  try {
    await writeFile(tmp, text, {encoding:'utf8', flag:'wx'});
    await rename(tmp, path);
  } finally { await rm(tmp, {force:true}); }
}

async function backupIfExists(path, tag) {
  try {
    await mkdir(BACKUPS, {recursive:true});
    const dest = join(BACKUPS, `itch-browser-import-${tag}-${new Date().toISOString().replace(/[:.]/g,'-')}-${randomBytes(4).toString('hex')}.bak`);
    await copyFile(path, dest);
    return relative(root, dest);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const fileIndex = args.indexOf('--file');
  if (fileIndex < 0 || !args[fileIndex + 1] || args.some(a => a === '--write')) {
    console.log('Команда: node scripts\\import-itch-cover-urls.mjs --file "data\\inbox\\itch-cover-urls.tsv"');
    if (fileIndex < 0) { process.exitCode = 2; return; }
    fail('Використовуй --file без --write. Скрипт створює лише звіт, не редагує games.json.');
  }
  const file = resolve(root, args[fileIndex + 1]);
  const pairs = parseTsv(await readFile(file, 'utf8'));
  const catalog = JSON.parse(await readFile(GAMES, 'utf8'));
  if (!Array.isArray(catalog)) fail('games.json має містити масив ігор.');

  const byPage = new Map();
  for (const game of catalog) {
    for (const page of itchLinks(game)) {
      const matches = byPage.get(page) ?? [];
      matches.push(game);
      byPage.set(page, matches);
    }
  }
  const entries = [];
  const problems = [];
  let covered = 0;
  for (const pair of pairs) {
    const matches = byPage.get(pair.pageUrl) ?? [];
    if (matches.length !== 1) {
      problems.push(`Рядок ${pair.lineNumber}: ${matches.length ? 'декілька ігор мають однакову itch-адресу' : 'сторінку не знайдено серед посилань ігор'}: ${pair.pageUrl}`);
      continue;
    }
    const game = matches[0];
    if (game.covers?.itch) { covered++; continue; }
    if (entries.some(e => e.gameId === game.id)) {
      problems.push(`Рядок ${pair.lineNumber}: кілька itch-сторінок для гри ${game.id}. Потрібно вибрати одну.`);
      continue;
    }
    entries.push({
      gameId: game.id,
      title: titleFor(game),
      pageUrl: pair.pageUrl,
      recordFingerprint: recordHash(game),
      sourceUrl: pair.sourceUrl,
      metadataKey: 'browser:og:image',
      status: 'ready',
    });
  }
  if (problems.length) {
    fail(`Імпорт скасовано, каталог і звіт не змінено:\n${problems.join('\n')}`);
  }
  if (!entries.length) fail(`Немає нових кандидатів: уже мають обкладинку ${covered} ігор.`);
  entries.sort((a,b) => a.gameId.localeCompare(b.gameId));
  const report = {schemaVersion:1, generatedAt:new Date().toISOString(), entries};
  const previousReport = await backupIfExists(REPORT,'candidates');
  const previousPreview = await backupIfExists(PREVIEW,'preview');
  const previousDecisions = await backupIfExists(DECISIONS,'decisions');
  await atomicWrite(REPORT, JSON.stringify(report,null,2)+'\n');
  await atomicWrite(PREVIEW, makePreview(entries));
  console.log(`Кандидатів: ${entries.length}; уже мають обкладинку: ${covered}.`);
  console.log('HTML: data\\review\\itch-cover-preview.html');
  console.log('JSON: data\\review\\itch-cover-candidates.json');
  if (previousReport || previousPreview || previousDecisions) {
    console.log('Попередній звіт/рішення збережено в data\\backups\\manual\\.');
  }
  console.log('Далі: перевір HTML, потім itch-cover-pipeline.mjs approve та apply --url. Не запускай scan між ними.');
}

main().catch(error => {console.error(`ПОМИЛКА: ${error.message}`);process.exitCode = 1;});
