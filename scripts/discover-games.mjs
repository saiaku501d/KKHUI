// npm run discover:games [-- --source itch|steam|bundles]: new games for the catalog, from three places:
// - itch: the itch.io profiles of the catalog's developers (age gate and tags of each new game);
// - bundles: the Steam bundles of the catalog's games, read through «Ігровий пристанок» — no Steam login needed;
// - steam: the Steam pages of the catalog's developers (developer, publisher, curator page, search by name) — Steam
//   shows games for adults only to a signed-in user, so this part needs STEAM_LOGIN_SECURE in .env (never commit it).
// Steam apps are looked at through «Ігровий пристанок» (in hundreds at once): Steam's «adult only» mark and signs of
// Ukrainian origin. A game for adults with such a sign (a developer the catalog has counts) goes to the review queue
// as «Можлива нова гра»; a rejected one does not come back. The register data/discovery/seen.json keeps only
// addresses, names and decisions — commit it.
import {readFile, rename, rm, writeFile, mkdir} from "node:fs/promises";
import {dirname} from "node:path";
import {setTimeout as pause} from "node:timers/promises";
import {fileURLToPath} from "node:url";
import {
  bundleSeeds, catalogKeys, readRegister, developerNames, developerSources, discoveryMessage, dueForCheck, parseItchGame, parseItchProfile,
  parseSteamApp, parseSteamList, prystanokApp, relatedGame, seenEntry, seenPath, steamListUrl, steamNameSources, withDecisions,
} from "./discovery-core.mjs";
import {ItchRateLimit, fetchItchPage} from "./itch-descriptions-core.mjs";
import {fetchPrystanokGames} from "./kuli-core.mjs";
import {retrying, validSteamSession} from "./steam-curator-core.mjs";
import {addToInbox, inboxPath} from "./suggestions-sync.mjs";

const at = path => fileURLToPath(new URL(`../${path}`, import.meta.url));
const read = (path, fallback) => readFile(at(path), "utf8").then(JSON.parse, error => {
  if (error.code === "ENOENT" && fallback !== undefined) return fallback;
  throw error;
});
try { process.loadEnvFile(at(".env")); } catch (error) { if (error.code !== "ENOENT") throw error; }

const parts = ["itch", "bundles", "steam"];
const args = process.argv.slice(2);
const only = args[0] === "--source" ? args[1] : null;
if (args.length && !(args.length === 2 && parts.includes(only))) {
  console.error(`Команда: npm run discover:games [-- --source ${parts.join("|")}]`);
  process.exit(1);
}
const wanted = name => !only || only === name;

const [games, developers, steamSnapshot, registerText, queueDecisions] = await Promise.all([
  read("src/data/games.json"), read("src/data/developers.json"), read("data/external/steam.json", {entries: {}}),
  readFile(at(seenPath), "utf8").catch(error => (error.code === "ENOENT" ? null : Promise.reject(error))),
  read("data/review/queue-decisions.json", {decisions: {}}),
]);
// The register changed here and in the branch at once: git leaves both versions in the file. They are merged.
const {register, merged} = registerText === null ? {register: {schemaVersion: 1, entries: {}}, merged: false} : readRegister(registerText);
if (merged) console.log(`Реєстр ${seenPath} мав конфлікт злиття git — обидві версії об'єднано. Після запуску: git add ${seenPath} і заверши злиття (git commit).`);
const seen = withDecisions(register.entries, queueDecisions.decisions);
const known = catalogKeys(games);
const names = developerNames(developers);
const developerById = new Map(developers.map(item => [item.id, item]));
const now = new Date();
const checkedAt = now.toISOString();
const found = [];
const problems = [];
const sources = developerSources(developers);
const allSources = [...sources, ...steamNameSources(developers, games, steamSnapshot, sources)];
let looked = 0;

function look(key, details) {
  const previous = seen[key];
  const entry = seenEntry(previous, details, checkedAt);
  seen[key] = entry;
  looked++;
  if (entry.candidate && !previous?.candidate) found.push({key, entry});
}
const knownDeveloper = developerId => `розробник уже в каталозі (${developerById.get(developerId)?.name ?? developerId})`;

// ── itch.io ──────────────────────────────────────────────────────────────────────────────────────────────────────
if (wanted("itch")) {
  let first = true;
  // itch.io limits frequent requests: one page at a time with a pause, and a 429 stops this part.
  const page = async url => {
    if (!first) await pause(4000);
    first = false;
    return fetchItchPage(url);
  };
  try {
    for (const source of allSources.filter(item => item.kind === "itch")) {
      let listed;
      try { listed = parseItchProfile(await page(source.list)); }
      catch (error) {
        if (error instanceof ItchRateLimit) throw error;
        problems.push(`${source.developerName} (itch.io): ${error.message}`);
        continue;
      }
      for (const game of listed.filter(item => !known.has(item.key) && dueForCheck(seen[item.key], now))) {
        try {
          const details = parseItchGame(await page(game.url));
          look(game.key, {url: game.url, title: details.title ?? game.title, developerId: source.developerId, via: `профіль itch.io ${source.url}`,
            signs: details.signs, origin: [knownDeveloper(source.developerId)],
            ukrainian: details.languages.some(language => /ukrainian|українськ/i.test(language))});
        } catch (error) {
          if (error instanceof ItchRateLimit) throw error;
          problems.push(`${game.url}: ${error.message}`);
        }
      }
    }
  } catch (error) {
    problems.push(`${error.message} Решту сторінок itch.io перевіримо наступного разу.`);
  }
}

// ── Steam apps to look at: app ID → where found (and the developer whose page listed it). ────────────────────────
const pending = new Map();
const prystanok = retrying(fetch, {onRetry: (url, reason, wait, attempt) => console.log(`«Ігровий пристанок»: ${reason}, повтор ${attempt} за ${wait / 1000} с…`)});

if (wanted("bundles")) {
  try {
    const catalogApps = [...new Set(games.filter(game => game.steam?.appId != null).map(game => String(game.steam.appId)))];
    const answers = await fetchPrystanokGames(catalogApps, {fetcher: prystanok});
    for (const [appId, via] of bundleSeeds(answers, games, known)) {
      if (dueForCheck(seen[`steam:${appId}`], now) && !pending.has(appId)) pending.set(appId, {via});
    }
  } catch (error) {
    problems.push(`Комплекти Steam через «Ігровий пристанок»: ${error.message}`);
  }
}

const session = process.env.STEAM_LOGIN_SECURE?.trim();
if (wanted("steam") && !session) {
  console.log("STEAM_LOGIN_SECURE не задано: Steam без входу не показує ігор для дорослих, тож сторінки розробників у Steam пропущено.");
} else if (wanted("steam") && !validSteamSession(session)) {
  problems.push("STEAM_LOGIN_SECURE має неправильний формат: сторінки розробників у Steam пропущено.");
} else if (wanted("steam")) {
  let requests = 0;
  const steam = retrying(async (url, options) => {
    if (requests++) await pause(1500);
    return fetch(url, options);
  }, {onRetry: (url, reason, wait, attempt) => console.log(`Steam: ${reason}, повтор ${attempt} за ${wait / 1000} с…`)});
  // Only the login: Steam shows a signed-in user what the account allows.
  const headers = {Accept: "application/json", Cookie: `steamLoginSecure=${session}`};
  for (const source of allSources.filter(item => item.kind === "steam")) {
    try {
      for (let start = 0, total = Infinity; start < total; start += 50) {
        const response = await steam(steamListUrl(source, start), {headers, signal: AbortSignal.timeout(20000)});
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const body = await response.json();
        if (typeof body?.results_html !== "string" || !Number.isInteger(body.total_count)) throw new Error("неочікувана відповідь");
        total = body.total_count;
        const ids = parseSteamList(body.results_html);
        for (const appId of ids) {
          // A developer's own page says more than a bundle about where the game comes from.
          if (!known.has(`steam:${appId}`) && dueForCheck(seen[`steam:${appId}`], now)) {
            pending.set(appId, {via: `сторінка розробника в Steam ${source.url}`, developerId: source.developerId});
          }
        }
        if (!ids.length) break;
      }
    } catch (error) {
      problems.push(`${source.developerName} (Steam): ${error.message}`);
    }
  }

  // Apps «Ігровий пристанок» does not know: Steam's own details, as the signed-in user sees them.
  var steamDetails = async appId => {
    const response = await steam(`https://store.steampowered.com/api/appdetails?appids=${appId}&l=english`, {headers, signal: AbortSignal.timeout(20000)});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const answer = (await response.json())?.[appId];
    return answer?.success ? parseSteamApp(answer.data) : null;
  };
}

// ── Looking at the Steam apps through «Ігровий пристанок». ──────────────────────────────────────────────────────
if (pending.size) {
  let answers = new Map();
  try { answers = await fetchPrystanokGames([...pending.keys()], {fetcher: prystanok}); }
  catch (error) { problems.push(`«Ігровий пристанок»: ${error.message} Застосунки Steam перевіримо наступного разу.`); }
  let unknown = 0;
  for (const [appId, {via, developerId}] of pending) {
    let app = prystanokApp(answers.get(appId), names);
    if (!app && developerId && steamDetails) {
      try {
        const details = await steamDetails(appId);
        if (details) app = {...details, origin: [], developers: details.developers, type: details.type === "game" ? "Game" : details.type};
      } catch (error) { problems.push(`Steam ${appId}: ${error.message}`); }
    }
    // Not known anywhere now (hidden, or not shown to this account): looked at again next time.
    if (!app) { unknown++; continue; }
    const origin = developerId && !app.origin.some(item => item.startsWith("розробник уже в каталозі"))
      ? [knownDeveloper(developerId), ...app.origin] : app.origin;
    look(`steam:${appId}`, {
      url: `https://store.steampowered.com/app/${appId}/`, title: app.title, developerId: developerId ?? app.developerId,
      developers: app.developers, via, signs: app.type === "Game" ? app.signs : [], origin, ukrainian: app.ukrainian,
      ...(app.type && app.type !== "Game" ? {skip: `not_game:${app.type.toLowerCase()}`} : {}),
    });
  }
  if (unknown) console.log(`Нічого не відомо про ${unknown} застосунків Steam — перевіримо наступного разу.`);
}

// ── The register and the queue. ─────────────────────────────────────────────────────────────────────────────────
const sorted = Object.fromEntries(Object.entries(seen).sort(([a], [b]) => a.localeCompare(b)));
await mkdir(dirname(at(seenPath)), {recursive: true});
const tmp = `${at(seenPath)}.${process.pid}.tmp`;
try {
  await writeFile(tmp, JSON.stringify({schemaVersion: 1, entries: sorted}, null, 2) + "\n", {flag: "wx"});
  await rename(tmp, at(seenPath));
} finally { await rm(tmp, {force: true}); }

// Every open candidate is in this computer's queue: the register travels with git, the queue does not. The inbox keeps
// one message per candidate, so those already there stay as they are.
const message = ([key, entry]) => discoveryMessage(key, entry, {
  developerName: entry.developerId ? developerById.get(entry.developerId)?.name ?? null : null,
  related: entry.developerId ? relatedGame(entry.title, entry.developerId, games) : null,
});
const open = Object.entries(sorted).filter(([key, entry]) => entry.candidate && !entry.decision && !known.has(key));
await addToInbox(open.map(message), at(inboxPath));

console.log(`Сторінок розробників: itch.io — ${allSources.filter(item => item.kind === "itch").length}, Steam — ${allSources.filter(item => item.kind === "steam").length}. ` +
  `Переглянуто нових ігор: ${looked}. Відкритих кандидатів: ${open.length}.`);
if (found.length) {
  console.log(`Нові можливі ігри (${found.length}) — у черзі: npm run admin:local → http://127.0.0.1:4311/`);
  for (const {entry} of found) console.log(`  ${entry.title ?? entry.url} — ${entry.origin.join("; ")}`);
} else console.log("Нових ігор не знайдено.");
if (problems.length) {
  console.error(`Не вдалося (${problems.length}):`);
  for (const line of problems) console.error(`  ${line}`);
  process.exitCode = 1;
}
