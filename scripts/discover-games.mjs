// npm run discover:games [-- --source itch|steam]: new games of the catalog's developers. Reads their itch.io profiles
// and Steam pages (developer, publisher, their curator page, a search by name), leaves out the games the catalog has
// and those already looked at (data/discovery/seen.json), and looks at the new ones: itch.io's age gate and tags,
// Steam's content descriptors. Games for adults go to the review queue as «Можлива нова гра» with «Створити гру»;
// a rejected one does not come back. The register keeps only addresses and decisions — commit it.
//
// Steam shows games for adults only to a signed-in user who allows such content: the Steam part needs
// STEAM_LOGIN_SECURE in .env, as npm run sync:steam-curator does (never commit it). Without it only itch.io is read.
import {readFile, rename, rm, writeFile, mkdir} from "node:fs/promises";
import {dirname} from "node:path";
import {setTimeout as pause} from "node:timers/promises";
import {fileURLToPath} from "node:url";
import {
  catalogKeys, developerSources, discoveryMessage, dueForCheck, parseItchGame, parseItchProfile, parseSteamApp, parseSteamList,
  relatedGame, seenEntry, seenPath, steamListUrl, steamNameSources, withDecisions,
} from "./discovery-core.mjs";
import {ItchRateLimit, fetchItchPage} from "./itch-descriptions-core.mjs";
import {retrying, validSteamSession} from "./steam-curator-core.mjs";
import {addToInbox, inboxPath} from "./suggestions-sync.mjs";

const at = path => fileURLToPath(new URL(`../${path}`, import.meta.url));
const read = (path, fallback) => readFile(at(path), "utf8").then(JSON.parse, error => {
  if (error.code === "ENOENT" && fallback !== undefined) return fallback;
  throw error;
});
try { process.loadEnvFile(at(".env")); } catch (error) { if (error.code !== "ENOENT") throw error; }

const args = process.argv.slice(2);
const only = args[0] === "--source" ? args[1] : null;
if (args.length && !(args.length === 2 && ["itch", "steam"].includes(only))) {
  console.error("Команда: npm run discover:games [-- --source itch|steam]");
  process.exit(1);
}
const wanted = name => !only || only === name;

const [games, developers, steamSnapshot, register, queueDecisions] = await Promise.all([
  read("src/data/games.json"), read("src/data/developers.json"), read("data/external/steam.json", {entries: {}}),
  read(seenPath, {schemaVersion: 1, entries: {}}), read("data/review/queue-decisions.json", {decisions: {}}),
]);
const seen = withDecisions(register.entries, queueDecisions.decisions);
const known = catalogKeys(games);
const now = new Date();
const checkedAt = now.toISOString();
const found = [];
const problems = [];
const sources = developerSources(developers);
const allSources = [...sources, ...steamNameSources(developers, games, steamSnapshot, sources)];
let looked = 0;

function look(key, details, source) {
  const previous = seen[key];
  const entry = seenEntry(previous, {...details, developerId: source.developerId}, checkedAt);
  seen[key] = entry;
  looked++;
  if (entry.candidate && !previous?.candidate) found.push({key, entry, source});
}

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
          look(game.key, {url: game.url, title: details.title ?? game.title, signs: details.signs,
            ukrainian: details.languages.some(language => /ukrainian|українськ/i.test(language))}, source);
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

const session = process.env.STEAM_LOGIN_SECURE?.trim();
if (wanted("steam") && !session) {
  console.log("STEAM_LOGIN_SECURE не задано: Steam без входу не показує ігор для дорослих, тож сторінки розробників у Steam пропущено.");
} else if (wanted("steam") && !validSteamSession(session)) {
  problems.push("STEAM_LOGIN_SECURE має неправильний формат: Steam пропущено.");
} else if (wanted("steam")) {
  let requests = 0;
  const steam = retrying(async (url, options) => {
    if (requests++) await pause(1500);
    return fetch(url, options);
  }, {onRetry: (url, reason, wait, attempt) => console.log(`Steam: ${reason}, повтор ${attempt} за ${wait / 1000} с…`)});
  // Only the login: Steam shows a signed-in user what the account allows.
  const headers = accept => ({Accept: accept, Cookie: `steamLoginSecure=${session}`});
  let unknownApps = 0;
  for (const source of allSources.filter(item => item.kind === "steam")) {
    const appIds = [];
    try {
      for (let start = 0, total = Infinity; start < total; start += 50) {
        const response = await steam(steamListUrl(source, start), {headers: headers("application/json"), signal: AbortSignal.timeout(20000)});
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const body = await response.json();
        if (typeof body?.results_html !== "string" || !Number.isInteger(body.total_count)) throw new Error("неочікувана відповідь");
        total = body.total_count;
        const ids = parseSteamList(body.results_html);
        appIds.push(...ids);
        if (!ids.length) break;
      }
    } catch (error) {
      problems.push(`${source.developerName} (Steam): ${error.message}`);
      continue;
    }
    for (const appId of [...new Set(appIds)].filter(id => !known.has(`steam:${id}`) && dueForCheck(seen[`steam:${id}`], now))) {
      try {
        const response = await steam(`https://store.steampowered.com/api/appdetails?appids=${appId}&l=english`, {
          headers: headers("application/json"), signal: AbortSignal.timeout(20000),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const answer = (await response.json())?.[appId];
        const app = answer?.success ? parseSteamApp(answer.data) : null;
        // Steam gave nothing for the app (hidden, or not shown to this account): looked at again next time.
        if (!app) { unknownApps++; continue; }
        const url = `https://store.steampowered.com/app/${appId}/`;
        look(`steam:${appId}`, {url, title: app.title, signs: app.type === "game" ? app.signs : [], ukrainian: app.ukrainian,
          ...(app.type && app.type !== "game" ? {skip: `not_game:${app.type}`} : {})}, source);
      } catch (error) {
        problems.push(`Steam ${appId}: ${error.message}`);
      }
    }
  }
  if (unknownApps) console.log(`Steam не віддав відомостей про ${unknownApps} застосунків — перевіримо наступного разу.`);
}

// The register: sorted, so that a run changes only what it looked at.
const sorted = Object.fromEntries(Object.entries(seen).sort(([a], [b]) => a.localeCompare(b)));
await mkdir(dirname(at(seenPath)), {recursive: true});
const tmp = `${at(seenPath)}.${process.pid}.tmp`;
try {
  await writeFile(tmp, JSON.stringify({schemaVersion: 1, entries: sorted}, null, 2) + "\n", {flag: "wx"});
  await rename(tmp, at(seenPath));
} finally { await rm(tmp, {force: true}); }
// Every open candidate is in this computer's queue: the register travels with git, the queue does not. The inbox keeps
// one message per candidate, so those already there stay as they are.
const sourceOf = entry => allSources.find(source => source.developerId === entry.developerId);
const open = Object.entries(sorted).filter(([key, entry]) => entry.candidate && !entry.decision && !known.has(key));
await addToInbox(open.map(([key, entry]) => {
  const source = sourceOf(entry);
  const developer = developers.find(item => item.id === entry.developerId);
  return discoveryMessage(key, entry, developer?.name ?? entry.developerId, source?.url ?? entry.url, relatedGame(entry.title, entry.developerId, games));
}), at(inboxPath));

const sourceCount = kind => allSources.filter(item => item.kind === kind).length;
console.log(`Сторінок розробників: itch.io — ${sourceCount("itch")}, Steam — ${sourceCount("steam")}. Переглянуто нових ігор: ${looked}.`);
if (found.length) {
  console.log(`Можливі нові ігри (${found.length}) — у черзі: npm run admin:local → http://127.0.0.1:4311/`);
  for (const {entry, source} of found) {
    const related = relatedGame(entry.title, source.developerId, games);
    console.log(`  ${entry.title ?? entry.url} — ${source.developerName}: ${entry.signs.join("; ")}${related ? ` (схоже на «${related.title || related.originalTitle}» з каталогу)` : ""}`);
  }
} else console.log("Нових ігор для дорослих не знайдено.");
if (problems.length) {
  console.error(`Не вдалося (${problems.length}):`);
  for (const line of problems) console.error(`  ${line}`);
  process.exitCode = 1;
}
