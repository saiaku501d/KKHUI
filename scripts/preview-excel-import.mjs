#!/usr/bin/env node
// Локальний попередній імпорт Excel. НІКОЛИ не записує в src/data/*.
import { readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { basename, dirname, extname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeRows, nameKey, splitDeveloperNames } from "./excel-import-matcher.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const HEADERS = {
  title: ["українська назва", "назва українською", "назва (укр)", "назва укр", "назва гри", "назва", "ukrainian title", "title uk", "uk title"],
  originalTitle: ["оригінальна назва", "назва оригіналу", "англійська назва", "назва (англ)", "original title", "originaltitle", "english title", "title en", "name en"],
  developerNames: ["розробник", "розробники", "розробник гри", "студія", "автор", "автори", "developer", "developers", "developer(s)", "studio", "author"],
  steamAppId: ["steam appid", "steam id", "appid", "steamapp id", "steamapp id", "ід steam", "ідентифікатор steam", "steam url", "steam link", "посилання steam", "steam"],
  year: ["рік", "рік виходу", "рік випуску", "year", "release year"],
};
const FIELDS = Object.keys(HEADERS);
const MAX_BYTES = 15 * 1024 * 1024;
const MAX_ROWS = 20000;
const MAX_COLS = 200;
const MAX_CELL_CHARS = 5000;

const help = `Перегляд імпорту Excel (без змін каталогу)\n\n` +
`node scripts/preview-excel-import.mjs --file "data/inbox/catalog.xlsx"\n` +
`node scripts/preview-excel-import.mjs --file "data/inbox/catalog.xlsx" --sheets\n` +
`node scripts/preview-excel-import.mjs --file "data/inbox/catalog.xlsx" --sheet "Ігри" --columns\n` +
`node scripts/preview-excel-import.mjs --file "data/inbox/catalog.xlsx" --config "config/excel-import.json"\n\n` +
`Доступні прапорці: --file, --sheet, --header-row, --config, --sheets, --columns, --help.\n` +
`Підтримуються .xlsx, UTF-8 .csv і .tsv. .xls спочатку перезбережи як .xlsx.\n` +
`Результати: data/review/excel-preview.json і excel-preview.html.`;

function argsFromCli(args) {
  const out = {};
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith("--")) throw new Error(`Невідомий параметр: ${args[i]}`);
    const key = args[i].slice(2);
    if (["help", "sheets", "columns"].includes(key)) {
      out[key] = true;
      continue;
    }
    if (!["file", "sheet", "header-row", "config"].includes(key)) throw new Error(`Невідомий прапорець: --${key}`);
    const value = args[++i];
    if (!value || value.startsWith("--")) throw new Error(`Для --${key} потрібне значення.`);
    out[key] = value;
  }
  return out;
}

function localPath(value) {
  return isAbsolute(value) ? value : resolve(ROOT, value);
}

function stringCell(value) {
  if (value == null) return "";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString().slice(0, 10);
  if (["string", "number", "boolean"].includes(typeof value)) return String(value).trim();
  return JSON.stringify(value).slice(0, MAX_CELL_CHARS).trim();
}

// RFC4180-подібний розбір CSV: лапки, роздільники й переноси всередині комірок.
function parseDelimited(text, delimiter) {
  const rows = [];
  let row = [], value = "", inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') { value += '"'; i++; }
      else if (inQuotes) inQuotes = false;
      else if (value === "") inQuotes = true;
      else value += ch;
    } else if (ch === delimiter && !inQuotes) {
      row.push(value); value = "";
    } else if ((ch === "\n" || ch === "\r") && !inQuotes) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(value); rows.push(row); row = []; value = "";
    } else value += ch;
  }
  if (inQuotes) throw new Error("CSV містить незакриту лапку.");
  if (row.length || value) { row.push(value); rows.push(row); }
  return rows;
}

function detectDelimiter(text, ext) {
  if (ext === ".tsv") return "\t";
  const firstLine = text.split(/\r?\n/, 1)[0];
  const options = [";", ",", "\t"];
  return options.sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
}

async function loadTable(path, options) {
  const ext = extname(path).toLowerCase();
  const stats = await stat(path);
  if (!stats.isFile() || stats.size > MAX_BYTES) throw new Error(`Файл повинен існувати та бути не більшим ніж ${MAX_BYTES / (1024 * 1024)} МБ.`);
  const sourceBytes = await readFile(path);
  const sha256 = createHash("sha256").update(sourceBytes).digest("hex");
  if ([".csv", ".tsv"].includes(ext)) {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(sourceBytes).replace(/^\uFEFF/, "");
    if (options.sheets) return { sheetNames: ["CSV / TSV"] };
    return { rows: parseDelimited(text, detectDelimiter(text, ext)), sheetName: "CSV / TSV", sha256 };
  }
  if (ext !== ".xlsx") throw new Error("Підтримуються лише .xlsx, .csv, .tsv. Формат .xls перезбережи як .xlsx.");
  let module;
  try { module = await import("read-excel-file/node"); }
  catch (error) {
    if (error.code === "ERR_MODULE_NOT_FOUND") throw new Error("Потрібна залежність: npm install -D read-excel-file@9.3.20");
    throw error;
  }
  // read-excel-file v9: експорт default повертає ВСІ аркуші
  // у форматі [{ sheet: "Назва", data: [[...], ...] }].
  // На відміну від старих версій, readSheetNames() у v9 відсутній.
  const readWorkbook = module.default;
  if (typeof readWorkbook !== "function") {
    throw new Error("Несумісна версія read-excel-file; установи 9.3.20.");
  }
  const book = await readWorkbook(path);
  if (!Array.isArray(book) || !book.every(s => typeof s.sheet === "string" && Array.isArray(s.data))) {
    throw new Error("Некоректний результат читання XLSX.");
  }
  const sheets = book.map(s => s.sheet);
  if (options.sheets) return { sheetNames: sheets };
  const selected = options.sheet ?? 1;
  const sheet = /^\d+$/.test(String(selected)) ? Number(selected) : selected;
  if (typeof sheet === "number" && (sheet < 1 || sheet > sheets.length)) throw new Error(`Номер аркуша поза діапазоном 1..${sheets.length}.`);
  if (typeof sheet === "string" && !sheets.includes(sheet)) throw new Error(`Аркуш «${sheet}» не знайдено. Доступні: ${sheets.join(", ")}`);
  const target = typeof sheet === "number" ? book[sheet - 1] : book.find(s => s.sheet === sheet);
  return { rows: target.data, sheetName: target.sheet, sha256 };
}

function normalizedHeader(text) {
  return nameKey(text).replace(/[_–—-]/g, " ").replace(/\s+/g, " ").trim();
}

function resolveMapping(headers, columns = {}) {
  const normalized = headers.map(normalizedHeader);
  const result = {}, missing = [];
  for (const field of FIELDS) {
    const explicit = columns[field];
    let position = -1;
    if (typeof explicit === "number" && Number.isInteger(explicit)) {
      position = explicit - 1;  // 1-based
      if (position < 0 || position >= headers.length) throw new Error(`Колонка ${field} №${explicit} поза діапазоном.`);
    } else if (typeof explicit === "string" && explicit.trim()) {
      const hits = normalized.flatMap((h, i) => h === normalizedHeader(explicit) ? [i] : []);
      if (hits.length !== 1) throw new Error(`Для ${field} не знайдено однозначну колонку «${explicit}». Знайдено: ${hits.length}.`);
      position = hits[0];
    } else if (explicit != null) throw new Error(`Некоректна конфігурація columns.${field}`);
    else {
      const candidates = HEADERS[field].map(normalizedHeader);
      const hits = normalized.flatMap((h, i) => candidates.includes(h) ? [i] : []);
      if (hits.length === 1) position = hits[0];
      if (hits.length > 1) throw new Error(`Неоднозначні колонки для ${field}: ${hits.map(i => `№${i + 1} ${headers[i]}`).join(", ")}. Вкажи одну у config/excel-import.json.`);
    }
    if (position >= 0) result[field] = { index: position, header: headers[position] };
    else missing.push(field);
  }
  if (!result.title && !result.originalTitle && !result.steamAppId) {
    throw new Error(`Не знайдено колонки з назвою гри або Steam AppID. Колонки: ${headers.map((s, i) => `№${i + 1} ${s}`).join(" | ")}. Налаштуй config/excel-import.json.`);
  }
  if (new Set(Object.values(result).map(v => v.index)).size !== Object.keys(result).length) {
    throw new Error("Одну колонку прив'язано до кількох різних полів. Виправ config/excel-import.json.");
  }
  return { mapping: result, missing };
}

function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}

const statusLabel = { matched: "Знайдено", review: "Перевірити", new: "Новий кандидат", missing: "Немає даних" };

function renderMatch(match, type) {
  const candidates = match.candidates.map(c => {
    const label = type === "game" ? `${c.title} (${c.id})` : `${c.name} (${c.id})`;
    return `<li>${escapeHtml(label)}${c.evidence?.length ? ` — ${escapeHtml(c.evidence.join(", "))}` : ""}</li>`;
  }).join("");
  const notes = (match.notes ?? []).map(x => `<li>${escapeHtml(x)}</li>`).join("");
  return `<span class="status ${match.status}">${escapeHtml(statusLabel[match.status])}</span>` +
    `<div class="reason">${escapeHtml(match.reason)}</div>` +
    ((candidates || notes) ? `<details><summary>Кандидати та примітки</summary><ul>${candidates}${notes}</ul></details>` : "");
}

function renderHtml(report) {
  const { meta, summary, rows } = report;
  const tr = rows.slice(0, 1500).map(row => `<tr>
<td class="num">${row.rowNumber}</td>
<td><strong>${escapeHtml(row.title || row.originalTitle || "—")}</strong>${row.title && row.originalTitle ? `<div class="muted">${escapeHtml(row.originalTitle)}</div>` : ""}${row.steamAppId ? `<div class="muted">Steam: ${escapeHtml(row.steamAppId)}</div>` : ""}</td>
<td>${renderMatch(row.gameMatch, "game")}</td>
<td>${row.developerMatches.length ? row.developerMatches.map(match => `<div class="dev"><strong>${escapeHtml(match.name)}</strong>${renderMatch(match, "dev")}</div>`).join("") : "<span class='muted'>Не зазначено</span>"}</td>
<td>${row.warnings.map(w => `<p>${escapeHtml(w)}</p>`).join("") || "—"}</td>
</tr>`).join("\n");
  return `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Excel — попередній перегляд</title>
<style>
:root{color-scheme:dark}*{box-sizing:border-box}body{background:#111318;color:#f1f3f8;font-family:system-ui,-apple-system,sans-serif;margin:0;line-height:1.45}main{max-width:1420px;margin:0 auto;padding:28px 18px}h1{font-size:1.75rem;margin:0 0 8px}h2{font-size:1.1rem}p{margin:5px 0}.muted,.meta,.reason{color:#a9b4c4}.meta{font-size:.85rem;margin-bottom:24px}.notice{padding:13px 16px;border:1px solid #424c5d;border-radius:8px;background:#202633;margin:18px 0}.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;margin:14px 0 20px}.metric{border:1px solid #303541;border-radius:8px;background:#1c2029;padding:13px}.metric b{font-size:1.5rem;display:block}.metric span{color:#a9b4c4;font-size:.85rem}.tablewrap{overflow-x:auto;border:1px solid #303541;border-radius:8px}table{border-collapse:collapse;width:100%;min-width:1000px}th,td{text-align:left;border-bottom:1px solid #303541;padding:12px 10px;vertical-align:top}th{position:sticky;top:0;background:#252b38;color:#e7ebf5;font-size:.85rem}td{font-size:.86rem}tr:hover{background:#1a1f29}td:nth-child(2){min-width:220px}.num{color:#9ba4b5;width:54px}.status{display:inline-block;padding:2px 7px;border:1px solid #596779;border-radius:5px;font-size:.76rem;white-space:nowrap}.status.matched{border-color:#477b66;color:#9ee6c2}.status.review{border-color:#a87c40;color:#f4d3a0}.status.new{border-color:#526ca6;color:#b6c9ff}.status.missing{color:#bbb}.reason{font-size:.77rem;margin-top:5px}details{margin-top:6px;font-size:.78rem}summary{cursor:pointer;color:#a7baff}li{margin:3px 0}ul{padding-left:18px;margin:4px 0}.dev{border-bottom:1px solid #303541;padding-bottom:9px;margin-bottom:8px}.dev:last-child{border:0;margin-bottom:0;padding-bottom:0}code{font-size:.85rem}footer{color:#a9b4c4;font-size:.82rem;padding:20px 0}
</style></head><body><main><h1>Excel — попередній перегляд</h1><div class="meta">Файл: ${escapeHtml(meta.filename)} · Аркуш: ${escapeHtml(meta.sheet)} · Рядок заголовків: ${meta.headerRow} · Створено: ${escapeHtml(meta.generatedAt)}</div>
<div class="notice"><strong>Лише перегляд.</strong> Цей звіт не створює ігор, не додає розробників і не змінює дані сайту. Збіги та псевдоніми — кандидати для редакторського підтвердження. Спільна сторінка Steam не доводить тотожність розробників.</div>
<div class="metrics"><div class="metric"><b>${summary.total}</b><span>Рядків Excel</span></div><div class="metric"><b>${summary.games.matched}</b><span>Ігор знайдено</span></div><div class="metric"><b>${summary.games.review}</b><span>Ігор для перевірки</span></div><div class="metric"><b>${summary.games.new}</b><span>Кандидатів на нові ігри</span></div><div class="metric"><b>${summary.developers.review + summary.developers.new}</b><span>Назв розробників для опрацювання</span></div></div>
<h2>Рядки імпорту</h2>${rows.length > 1500 ? `<p class="meta">На сторінці показано перші 1500 рядків. Повні дані — в JSON.</p>` : ""}
<div class="tablewrap"><table><thead><tr><th>Excel</th><th>Назва гри</th><th>Зіставлення гри</th><th>Розробники</th><th>Попередження</th></tr></thead><tbody>${tr}</tbody></table></div>
<footer>Звіт локальний. Не публікуй його, якщо Excel містить непублічну редакторську інформацію.</footer></main></body></html>`;
}

async function main() {
  const options = argsFromCli(process.argv.slice(2));
  if (options.help) { console.log(help); return; }
  if (!options.file) throw new Error(`Вкажи --file.\n\n${help}`);
  const configPath = localPath(options.config || "config/excel-import.json");
  let config = { sheet: 1, headerRow: 1, developerSeparator: ";", columns: {} };
  try {
    const rawConfig = JSON.parse(await readFile(configPath, "utf8"));
    config = { ...config, ...rawConfig, columns: { ...config.columns, ...rawConfig.columns } };
  } catch (error) {
    if (error.code !== "ENOENT" || options.config) throw new Error(`Не вдалося прочитати конфігурацію ${configPath}: ${error.message}`);
  }
  const input = localPath(options.file);
  const loaded = await loadTable(input, { sheet: options.sheet ?? config.sheet, sheets: options.sheets });
  if (options.sheets) {
    console.log("Аркуші:\n" + loaded.sheetNames.map((x, i) => `${i + 1}. ${x}`).join("\n"));
    return;
  }
  const headerRow = Number(options["header-row"] ?? config.headerRow);
  if (!Number.isInteger(headerRow) || headerRow < 1 || headerRow > loaded.rows.length) throw new Error("Некоректний headerRow (перший рядок заголовків). ");
  if (loaded.rows.length > MAX_ROWS) throw new Error(`Забагато рядків: ${loaded.rows.length}, максимум ${MAX_ROWS}.`);
  if (loaded.rows.some(r => !Array.isArray(r) || r.length > MAX_COLS || r.some(v => stringCell(v).length > MAX_CELL_CHARS))) {
    throw new Error(`Перевищено обмеження: максимум ${MAX_COLS} колонок і ${MAX_CELL_CHARS} символів у комірці.`);
  }
  const headers = (loaded.rows[headerRow - 1] ?? []).map(stringCell);
  if (options.columns) {
    console.log(`Аркуш: ${loaded.sheetName}\nКолонки рядка №${headerRow}:\n` + headers.map((h, i) => `${i + 1}. ${h || "(порожня)"}`).join("\n"));
    return;
  }
  const { mapping, missing } = resolveMapping(headers, config.columns ?? {});
  const getValue = (row, field) => mapping[field] ? stringCell(row[mapping[field].index]) : "";
  const sourceRows = loaded.rows.slice(headerRow).flatMap((r, i) => {
    if (!r.some(v => stringCell(v))) return [];
    const names = splitDeveloperNames(getValue(r, "developerNames"), config.developerSeparator);
    return [{
      rowNumber: headerRow + 1 + i,
      title: getValue(r, "title"),
      originalTitle: getValue(r, "originalTitle"),
      developerNames: names,
      steamAppId: getValue(r, "steamAppId"),
      year: getValue(r, "year"),
    }];
  });
  const games = JSON.parse(await readFile(join(ROOT, "src/data/games.json"), "utf8"));
  const developers = JSON.parse(await readFile(join(ROOT, "src/data/developers.json"), "utf8"));
  if (!Array.isArray(games) || !Array.isArray(developers)) throw new Error("games.json і developers.json мають бути масивами.");
  const analyzed = analyzeRows(sourceRows, games, developers);
  const report = {
    meta: {
      generatedAt: new Date().toISOString(),
      filename: basename(input),
      sourceSha256: loaded.sha256,
      sheet: loaded.sheetName,
      headerRow,
      columns: Object.fromEntries(Object.entries(mapping).map(([k, v]) => [k, v.header])),
      missingColumns: missing,
      developerSeparator: config.developerSeparator,
      readOnly: true,
      note: "Попередній перегляд, не інструкція автоматичного імпорту. Усі збіги підтверджує редактор.",
    },
    ...analyzed,
  };
  const outDir = join(ROOT, "data/review");
  await mkdir(outDir, { recursive: true });
  const jsonPath = join(outDir, "excel-preview.json");
  const htmlPath = join(outDir, "excel-preview.html");
  await writeFile(jsonPath, JSON.stringify(report, null, 2) + "\n", "utf8");
  await writeFile(htmlPath, renderHtml(report), "utf8");
  console.log(`Файл: ${report.meta.filename} | Аркуш: ${report.meta.sheet}`);
  console.log(`Рядків: ${analyzed.summary.total}; збігів ігор: ${analyzed.summary.games.matched}; на перевірку: ${analyzed.summary.games.review}; нових кандидатів: ${analyzed.summary.games.new}`);
  console.log(`Збігів розробників: ${analyzed.summary.developers.matched}; на перевірку: ${analyzed.summary.developers.review}; нових кандидатів: ${analyzed.summary.developers.new}`);
  if (missing.length) console.log(`Колонки не знайдено (не імпортовано): ${missing.join(", ")}`);
  console.log(`\nПерегляд: ${htmlPath}\nJSON: ${jsonPath}\nКаталог НЕ змінено.`);
}

main().catch(error => { console.error(`Помилка попереднього імпорту: ${error.message}`); process.exitCode = 1; });
