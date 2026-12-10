// npm run sync:ratings [-- --source steam|itch]: ratings of catalog games — the share of positive Steam reviews and
// the average itch.io rating — kept in data/external/game-ratings.json for their pages. Each source of each game is
// replaced only when it was read, so a failed or skipped one keeps what it had. Run it on your own computer:
// Steam does not answer this request from some networks, and itch.io limits frequent requests.
import {readFile, rename, rm, writeFile} from "node:fs/promises";
import {setTimeout as pause} from "node:timers/promises";
import {fileURLToPath} from "node:url";
import {emptyRatingsSnapshot, fetchSteamRating, parseItchRating, ratingsSnapshotSchema} from "./game-ratings-core.mjs";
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
  let requests = 0;
  const fetcher = retrying(async (url, options) => {
    if (requests++) await pause(1200);
    return fetch(url, options);
  }, {onRetry: (url, reason, wait, attempt) => console.log(`Steam: ${reason}, повтор ${attempt} за ${wait / 1000} с…`)});
  for (const game of games.filter(item => item.steam?.appId != null)) {
    try {
      const rating = await fetchSteamRating(String(game.steam.appId), {fetcher});
      const entry = snapshot.entries[game.id] ??= {};
      if (rating) entry.steam = {checkedAt: now, ...rating};
      else delete entry.steam;
      read++;
    } catch (error) {
      failed++;
      console.error(`${name(game)} (Steam): ${error.message}`);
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
