// npm run sync:game-news [-- --source steam|itch]: the latest news of catalog games from Steam announcements and
// itch.io devlogs, kept in data/external/game-news.json for their pages. Each source of each game is replaced only
// when it was read, so a failed or skipped source keeps what it had.
import {readFile, rename, rm, writeFile} from "node:fs/promises";
import {setTimeout as pause} from "node:timers/promises";
import {fileURLToPath} from "node:url";
import {emptyNewsSnapshot, fetchSteamNews, itchDevlogFeed, parseItchDevlog} from "./game-news-core.mjs";
import {ItchRateLimit, fetchItchPage, itchPageLinks} from "./itch-descriptions-core.mjs";

const args = process.argv.slice(2);
const source = args[0] === "--source" ? args[1] : "all";
if ((args.length && !(args.length === 2 && ["steam", "itch"].includes(source)))) {
  console.error("Команда: npm run sync:game-news [-- --source steam|itch]");
  process.exit(1);
}
const games = JSON.parse(await readFile(new URL("../src/data/games.json", import.meta.url), "utf8"));
const snapshotPath = fileURLToPath(new URL("../data/external/game-news.json", import.meta.url));
const snapshot = await readFile(snapshotPath, "utf8").then(JSON.parse, error => {
  if (error.code === "ENOENT") return emptyNewsSnapshot();
  throw error;
});
const today = new Date().toISOString();
let read = 0;
let failed = 0;

if (source !== "itch") {
  for (const game of games.filter(item => item.steam?.appId != null)) {
    if (read + failed) await pause(1000);
    try {
      const items = await fetchSteamNews(String(game.steam.appId));
      (snapshot.entries[game.id] ??= {}).steam = {checkedAt: today, items};
      read++;
    } catch (error) {
      failed++;
      console.error(`${game.title || game.originalTitle || game.id} (Steam): ${error.message}`);
    }
  }
}

if (source !== "steam") {
  // itch.io limits frequent requests: a few seconds between feeds, and a 429 stops the run.
  let requests = 0;
  outer: for (const game of games) {
    const items = [];
    let ok = false;
    for (const link of itchPageLinks(game)) {
      if (requests++) await pause(4000);
      try {
        items.push(...parseItchDevlog(await fetchItchPage(itchDevlogFeed(link.url))));
        ok = true;
      } catch (error) {
        // A game without a devlog has no feed: not an error.
        if (error.status === 404) { ok = true; continue; }
        failed++;
        console.error(`${game.title || game.originalTitle || game.id} (itch.io): ${error.message}`);
        if (error instanceof ItchRateLimit) break outer;
      }
    }
    if (ok) {
      (snapshot.entries[game.id] ??= {}).itch = {checkedAt: today, items: items.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5)};
      read++;
    }
  }
}

const tmp = `${snapshotPath}.${process.pid}.tmp`;
try {
  await writeFile(tmp, JSON.stringify(snapshot, null, 2) + "\n", {flag: "wx"});
  await rename(tmp, snapshotPath);
} finally { await rm(tmp, {force: true}); }
const withNews = Object.values(snapshot.entries).filter(entry => (entry.steam?.items.length ?? 0) + (entry.itch?.items.length ?? 0)).length;
console.log(`Прочитано джерел: ${read}, невдалих: ${failed}. Ігор із новинами: ${withNews}.`);
if (failed) process.exitCode = 1;
