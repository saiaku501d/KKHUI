// When each game was proposed to the catalog in the public table «Ігри від українців» (its «Ігри» tab, column
// «Позначка часу»), written to the game as `proposal: {at, source: "sheet"}`. The history of the game shows it as
// «Запропоновано до каталогу». Rows are matched to games by SteamID, then by the original or Ukrainian title; a game
// that has its time already keeps it. The table's times are Kyiv time. A time later than the game's addition to the
// catalog is not a proposal (those games went into the table while the catalog was being made): it is left out, and
// such a time already written is taken away — the history of those games starts with their addition.
//
//   npm run sheet:proposals              — read the table, write the times
//   npm run sheet:proposals -- --dry-run — only show what would be written
import {readFile, rename, rm, writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";

export const sheetUrl = "https://docs.google.com/spreadsheets/d/14vb_DMTWn2njdFrNn5LgXSfFHZn1TGrT-JRTxv4JBjA";
const gamesTab = "231805118";
const gamesPath = fileURLToPath(new URL("../src/data/games.json", import.meta.url));
const historyPath = fileURLToPath(new URL("../src/data/edit-history.json", import.meta.url));

/** The Kyiv date of an ISO time: «2026-11-21». */
const kyivDate = iso => new Intl.DateTimeFormat("en-CA", {timeZone: "Europe/Kyiv"}).format(new Date(iso));

/**
 * Whether a proposal came after the game was added to the catalog: after its adding in the history (to the second),
 * or on a later day than its `createdAt` (a date only).
 */
export function laterThanAddition(at, game, addedAt) {
  if (addedAt) return at > addedAt;
  return Boolean(game.createdAt) && kyivDate(at) > game.createdAt;
}

/** Rows of a CSV text (quoted fields, doubled quotes, line breaks inside quotes). */
export function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { row.push(field); field = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += char;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/** «15.11.2026 13:34:53» in Kyiv time as an ISO time; null for anything else. */
export function kyivTime(stamp) {
  const match = /^(\d{1,2})\.(\d{1,2})\.(\d{4}) (\d{1,2}):(\d{2}):(\d{2})$/.exec(String(stamp ?? "").trim());
  if (!match) return null;
  const [, day, month, year, hour, minute, second] = match.map(Number);
  const asUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  // Kyiv's offset on that day (+2 in winter, +3 in summer), from the time zone itself.
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {timeZone: "Europe/Kyiv", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit"})
    .formatToParts(new Date(asUtc)).map(part => [part.type, part.value]));
  const offset = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - asUtc;
  return new Date(asUtc - offset).toISOString();
}

const norm = value => String(value ?? "").toLocaleLowerCase("uk").replace(/[^\p{L}\p{N}]/gu, "");

/**
 * The proposal time of each game the table names: {gameId: iso}. `unmatched` — rows that name no game (or several).
 */
export function proposalsFromSheet(rows, games) {
  const [header, ...body] = rows;
  const column = name => header.indexOf(name);
  const [stampAt, originalAt, titleAt, steamAt] = ["Позначка часу", "Оригінальна назва", "Назва", "SteamID"].map(column);
  if ([stampAt, originalAt, titleAt].some(index => index < 0)) throw new Error("У вкладці «Ігри» немає потрібних колонок.");
  const proposals = {};
  const unmatched = [];
  for (const row of body.filter(cells => cells.some(cell => cell.trim()))) {
    const steamId = steamAt >= 0 ? row[steamAt]?.trim() : "";
    const names = [row[originalAt], row[titleAt]].map(norm).filter(Boolean);
    const bySteam = steamId ? games.filter(game => String(game.steam?.appId ?? "") === steamId) : [];
    const candidates = bySteam.length ? bySteam
      : games.filter(game => names.some(name => [game.originalTitle, game.title].map(norm).includes(name)));
    const at = kyivTime(row[stampAt]);
    if (candidates.length !== 1 || !at) { unmatched.push(row[originalAt] || row[titleAt]); continue; }
    const id = candidates[0].id;
    // A game named twice keeps its earliest time.
    if (!proposals[id] || at < proposals[id]) proposals[id] = at;
  }
  return {proposals, unmatched};
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const response = await fetch(`${sheetUrl}/gviz/tq?tqx=out:csv&gid=${gamesTab}`);
  if (!response.ok) throw new Error(`Таблиця не відповіла: ${response.status}.`);
  const raw = await readFile(gamesPath, "utf8");
  const games = JSON.parse(raw);
  const added = new Map(JSON.parse(await readFile(historyPath, "utf8"))
    .filter(entry => entry.action === "created" && entry.subject.kind === "game").map(entry => [entry.subject.id, entry.appliedAt]));
  const {proposals, unmatched} = proposalsFromSheet(parseCsv(await response.text()), games);
  let written = 0, later = 0, removed = 0;
  for (const game of games) {
    const late = at => laterThanAddition(at, game, added.get(game.id));
    if (game.proposal?.source === "sheet" && late(game.proposal.at)) { delete game.proposal; removed++; continue; }
    if (!proposals[game.id] || game.proposal) continue;
    if (late(proposals[game.id])) { later++; continue; }
    game.proposal = {at: proposals[game.id], source: "sheet"};
    written++;
  }
  console.log(`Таблиця «Ігри від українців»: ігор ${Object.keys(proposals).length}; нових часів пропозиції ${written}; `
    + `пізніших за додавання до каталогу ${later + removed} (прибрано записаних: ${removed}).`);
  if (unmatched.length) console.log(`Не знайдено в каталозі: ${unmatched.join(", ")}`);
  if (dryRun || !(written + removed)) return;
  const tmp = `${gamesPath}.${process.pid}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(games, null, 2) + "\n", {flag: "wx"});
    await rename(tmp, gamesPath);
  } finally { await rm(tmp, {force: true}); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(error => { console.error(error.message); process.exit(1); });
}
