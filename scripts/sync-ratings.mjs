// npm run sync:ratings [-- --source steam|itch]: ratings of catalog games — the share of positive Steam reviews and
// the average itch.io rating — kept in data/external/game-ratings.json for their pages. Each source of each game is
// replaced only when it was read, so a failed or skipped one keeps what it had. Steam answers for all games in a few
// requests; itch.io limits frequent requests, so its pages are read slowly.
import {readFile, rename, rm, writeFile} from "node:fs/promises";
import {setTimeout as pause} from "node:timers/promises";
import {fileURLToPath} from "node:url";
import {emptyRatingsSnapshot, fetchSteamRatings, parseItchRating, ratingsSnapshotSchema, steamRatingsBatch} from "./game-ratings-core.mjs";
import {ItchRateLimit, fetchItchPage, itchPageLinks} from "./itch-descriptions-core.mjs";
import {retrying} from "./steam-curator-core.mjs";

const args = process.argv.slice(2);
const source = args[0] === "--source" ? args[1] : "all";
if (args.length && !(args.length === 2 && ["steam", "itch"].includes(source))) {
  console.error("Команда: npm run sync:ratings [-- --source steam|itch]");
  process.exit(1);
}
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

if (source !== "itch") {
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

if (source !== "steam") {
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

for (const [id, entry] of Object.entries(snapshot.entries)) if (!entry.steam && !entry.itch) delete snapshot.entries[id];
const tmp = `${snapshotPath}.${process.pid}.tmp`;
try {
  await writeFile(tmp, JSON.stringify(ratingsSnapshotSchema.parse(snapshot), null, 2) + "\n", {flag: "wx"});
  await rename(tmp, snapshotPath);
} finally { await rm(tmp, {force: true}); }
console.log(`Прочитано джерел: ${read}, невдалих: ${failed}. Ігор з оцінками: ${Object.keys(snapshot.entries).length}.`);
if (failed) process.exitCode = 1;
