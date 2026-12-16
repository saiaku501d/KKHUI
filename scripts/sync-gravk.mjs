// npm run sync:gravk: pages of catalog games and developers on GRAVK (gravk.com) → data/external/gravk.json; the site
// shows them among «Неофіційні ресурси». Light on GRAVK: at most 30 games a run, one request a second, and only
// records whose time has come (scripts/gravk-core.mjs). A 429 stops the run; what was found is kept.
import {readFile, rename, rm, writeFile} from "node:fs/promises";
import {setTimeout as pause} from "node:timers/promises";
import {fileURLToPath} from "node:url";
import {
  checkedEntry, developerFromGames, developerFromSearch, developerKey, dueForCheck, emptyGravkSnapshot, gameKey, gamesPerRun, gravkApi,
  gravkPath, gravkSnapshotSchema, searchCandidates, steamAppOf,
} from "./gravk-core.mjs";

const at = path => fileURLToPath(new URL(`../${path}`, import.meta.url));
const [games, developers] = await Promise.all(["src/data/games.json", "src/data/developers.json"].map(path => readFile(at(path), "utf8").then(JSON.parse)));
const snapshot = gravkSnapshotSchema.parse(await readFile(at(gravkPath), "utf8").then(JSON.parse, error => {
  if (error.code === "ENOENT") return emptyGravkSnapshot();
  throw error;
}));

class Stop extends Error {}
let requests = 0;
/** One GRAVK request: a pause before each but the first; 404 → null; 429 or a server error stops the run. */
async function api(path, params = {}) {
  if (requests++) await pause(1000);
  const url = new URL(`${gravkApi}/${path}`);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, String(value));
  const response = await fetch(url, {headers: {accept: "application/json"}, signal: AbortSignal.timeout(20000)});
  if (response.status === 404) return null;
  // 403: GRAVK's protection turns this machine away (it does so to GitHub's servers) — no use asking further.
  if (response.status === 403) throw new Stop("GRAVK відмовив (HTTP 403): схоже, його захист не пускає цей комп'ютер чи сервер. Запусти на своєму комп'ютері: npm run sync:gravk.");
  if (response.status === 429 || response.status >= 500) throw new Stop(`GRAVK відповів HTTP ${response.status}: решту перевіримо наступного разу.`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

const now = new Date();
const checkedAt = now.toISOString();
const problems = [];
const details = new Map();
let stopped = null;
let looked = 0;

try {
  // Games: those with a Steam app (the AppId confirms the match); new and due ones, at most gamesPerRun.
  const due = games.filter(game => game.steam?.appId != null && dueForCheck(snapshot.games[game.id], gameKey(game), now)).slice(0, gamesPerRun);
  for (const game of due) {
    const key = gameKey(game);
    const previous = snapshot.games[game.id];
    try {
      let found = null;
      // A found page is opened again to see that it is still there and still this game.
      if (previous?.key === key && previous.slug) {
        const detail = await api(`game/${previous.slug}`);
        if (detail && steamAppOf(detail) === String(game.steam.appId)) { found = previous.slug; details.set(game.id, detail); }
      }
      if (!found) {
        const results = await api("games/search", {search: game.originalTitle || game.title, limit: 5});
        for (const item of searchCandidates(results, game)) {
          const detail = await api(`game/${item.slug}`);
          if (detail && steamAppOf(detail) === String(game.steam.appId)) { found = item.slug; details.set(game.id, detail); break; }
        }
      }
      snapshot.games[game.id] = checkedEntry(previous, key, found, checkedAt);
      looked++;
    } catch (error) {
      if (error instanceof Stop) throw error;
      problems.push(`${game.title || game.originalTitle}: ${error.message}`);
    }
  }

  // Developers: from the games found this run (no request of their own), then a search for those whose time has come.
  for (const developer of developers) {
    const key = developerKey(developer);
    const previous = snapshot.developers[developer.id];
    const own = games.filter(game => game.developerIds.includes(developer.id)).map(game => details.get(game.id)).filter(Boolean);
    const fromGames = developerFromGames(developer, own);
    if (fromGames) {
      snapshot.developers[developer.id] = checkedEntry(previous, key, fromGames, checkedAt, "game");
      continue;
    }
    if (!dueForCheck(previous, key, now)) continue;
    // A page found before by a search is kept until its next check finds it gone.
    try {
      const results = await api("games/taxonomy-search", {q: developer.name, limit: 10});
      const knownGames = new Set(Object.values(snapshot.games).map(item => item.slug).filter(Boolean));
      const found = developerFromSearch(developer, results, knownGames);
      snapshot.developers[developer.id] = checkedEntry(previous, key, found, checkedAt, "search");
    } catch (error) {
      if (error instanceof Stop) throw error;
      problems.push(`${developer.name}: ${error.message}`);
    }
  }
} catch (error) {
  if (!(error instanceof Stop)) throw error;
  stopped = error.message;
}

// Records of games and developers no longer in the catalog go.
const gameIds = new Set(games.map(game => game.id));
const developerIds = new Set(developers.map(developer => developer.id));
const sorted = entries => Object.fromEntries(Object.entries(entries).sort(([a], [b]) => a.localeCompare(b)));
const next = gravkSnapshotSchema.parse({
  schemaVersion: 1,
  games: sorted(Object.fromEntries(Object.entries(snapshot.games).filter(([id]) => gameIds.has(id)))),
  developers: sorted(Object.fromEntries(Object.entries(snapshot.developers).filter(([id]) => developerIds.has(id)))),
});
const path = at(gravkPath);
const tmp = `${path}.${process.pid}.tmp`;
try {
  await writeFile(tmp, JSON.stringify(next, null, 2) + "\n", {flag: "wx"});
  await rename(tmp, path);
} finally { await rm(tmp, {force: true}); }

const count = entries => Object.values(entries).filter(item => item.slug).length;
const waiting = games.filter(game => game.steam?.appId != null && !next.games[game.id]).length;
console.log(`GRAVK: запитів — ${requests}, переглянуто ігор — ${looked}. Знайдено: ігор — ${count(next.games)}, розробників — ${count(next.developers)}.` +
  (waiting ? ` Ще не переглянуто ігор: ${waiting} — наступного запуску.` : ""));
if (stopped) {
  console.error(stopped);
  process.exitCode = 1;
}
if (problems.length) {
  console.error(`Не вдалося (${problems.length}):`);
  for (const line of problems) console.error(`  ${line}`);
  process.exitCode = 1;
}
