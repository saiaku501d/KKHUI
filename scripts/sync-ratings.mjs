// npm run sync:ratings [-- --source steam|itch|dlsite|f95zone]: ratings of catalog games — the share of positive
// Steam reviews and the averages of itch.io, DLsite and F95zone — kept in data/external/game-ratings.json for their pages. Each source of each game is
// replaced only when it was read, so a failed or skipped one keeps what it had. Steam answers for all games in a few
// requests; itch.io limits frequent requests, so its pages are read slowly.
import {activeLinks} from "./link-status.mjs";
import {readFile, rename, rm, writeFile} from "node:fs/promises";
import {setTimeout as pause} from "node:timers/promises";
import {fileURLToPath} from "node:url";
import {
  dlsiteProductOf, dropEmptyEntries, emptyRatingsSnapshot, fetchDlsiteRating, fetchF95Rating, fetchSteamRatings, isF95Thread, parseItchRating,
  ratingsSnapshotSchema, steamRatingsBatch,
} from "./game-ratings-core.mjs";
import {ItchRateLimit, fetchItchPage, itchPageLinks} from "./itch-descriptions-core.mjs";
import {retrying} from "./steam-curator-core.mjs";

const args = process.argv.slice(2);
const sources = ["steam", "itch", "dlsite", "f95zone"];
// --debug prints what DLsite and F95zone answered about the rating of each page.
const debug = args.includes("--debug");
const rest = args.filter(arg => arg !== "--debug");
const source = rest[0] === "--source" ? rest[1] : "all";
if (rest.length && !(rest.length === 2 && sources.includes(source))) {
  console.error(`Команда: npm run sync:ratings [-- --source ${sources.join("|")}] [--debug]`);
  process.exit(1);
}
const wanted = name => source === "all" || source === name;
const games = JSON.parse(await readFile(new URL("../src/data/games.json", import.meta.url), "utf8"));
const snapshotPath = fileURLToPath(new URL("../data/external/game-ratings.json", import.meta.url));
const snapshot = ratingsSnapshotSchema.parse(await readFile(snapshotPath, "utf8").then(JSON.parse, error => {
  if (error.code === "ENOENT") return emptyRatingsSnapshot();
  throw error;
}));
const now = new Date().toISOString();
const name = game => game.title || game.originalTitle || game.id;
let read = 0;
let failed = 0;

if (wanted("steam")) {
  const fetcher = retrying(fetch, {onRetry: (url, reason, wait, attempt) => console.log(`Steam: ${reason}, повтор ${attempt} за ${wait / 1000} с…`)});
  const withSteam = games.filter(item => item.steam?.appId != null);
  for (let start = 0; start < withSteam.length; start += steamRatingsBatch) {
    const batch = withSteam.slice(start, start + steamRatingsBatch);
    if (start) await pause(1500);
    try {
      const ratings = await fetchSteamRatings(batch.map(game => String(game.steam.appId)), {fetcher});
      for (const game of batch) {
        const appId = String(game.steam.appId);
        if (!ratings.has(appId)) {
          failed++;
          console.error(`${name(game)} (Steam): Steam не повернув відомостей про гру ${appId}.`);
          continue;
        }
        const rating = ratings.get(appId);
        const entry = snapshot.entries[game.id] ??= {};
        if (rating) entry.steam = {checkedAt: now, ...rating};
        else delete entry.steam;
        read++;
      }
    } catch (error) {
      failed += batch.length;
      console.error(`Steam (${batch.length} ігор): ${error.message}`);
    }
  }
}

if (wanted("itch")) {
  // itch.io limits frequent requests: a few seconds between pages, and a 429 stops the run.
  let requests = 0;
  outer: for (const game of games) {
    for (const link of itchPageLinks(game).slice(0, 1)) {
      if (requests++) await pause(4000);
      try {
        const rating = parseItchRating(await fetchItchPage(link.url));
        const entry = snapshot.entries[game.id] ??= {};
        if (rating) entry.itch = {checkedAt: now, ...rating, url: link.url};
        else delete entry.itch;
        read++;
      } catch (error) {
        failed++;
        console.error(`${name(game)} (itch.io): ${error.message}`);
        if (error instanceof ItchRateLimit) break outer;
      }
    }
  }
}

/**
 * One store page per game for a source read page by page: the rating is replaced only when the page was read,
 * removed when it shows none, kept when reading failed.
 */
async function readPages(platform, label, pagesOf, read1, wait) {
  let requests = 0;
  for (const game of games) {
    const page = pagesOf(game)[0];
    if (!page) continue;
    if (requests++) await pause(wait);
    try {
      const rating = await read1(page, debug ? answer => console.log(`${name(game)} (${label}), що відповів сайт: ${answer}`) : undefined);
      const entry = snapshot.entries[game.id] ??= {};
      if (rating) entry[platform] = {checkedAt: now, ...rating, ...(page.keepUrl ? {url: page.url} : {})};
      else {
        if (entry[platform]) console.log(`${name(game)} (${label}): оцінки більше немає — прибрано.`);
        else console.log(`${name(game)} (${label}): оцінки не знайдено.`);
        delete entry[platform];
      }
      read++;
    } catch (error) {
      failed++;
      console.error(`${name(game)} (${label}): ${error.message}`);
    }
  }
}

// Pages that no longer work are not read; ratings taken from them earlier stay.
const linksOf = (game, platform) => activeLinks(game.links).filter(link => link.platform === platform);

if (wanted("dlsite")) {
  await readPages("dlsite", "DLsite",
    game => linksOf(game, "dlsite").map(link => ({url: link.url, product: dlsiteProductOf(link.url), keepUrl: true})).filter(page => page.product),
    (page, onAnswer) => fetchDlsiteRating(page.product, {onAnswer}), 1500);
}

if (wanted("f95zone")) {
  // F95zone threads of games carry downloads: the rating is kept without the address, and the page shows none.
  await readPages("f95zone", "F95zone",
    game => linksOf(game, "f95zone").filter(link => isF95Thread(link.url)).map(link => ({url: link.url, keepUrl: false})),
    (page, onAnswer) => fetchF95Rating(page.url, {onAnswer}), 4000);
}

dropEmptyEntries(snapshot);
const tmp = `${snapshotPath}.${process.pid}.tmp`;
try {
  await writeFile(tmp, JSON.stringify(ratingsSnapshotSchema.parse(snapshot), null, 2) + "\n", {flag: "wx"});
  await rename(tmp, snapshotPath);
} finally { await rm(tmp, {force: true}); }
console.log(`Прочитано джерел: ${read}, невдалих: ${failed}. Ігор з оцінками: ${Object.keys(snapshot.entries).length}.`);
if (failed) process.exitCode = 1;
