// npm run sync:steam-curator: downloads the reviews of the curator «Кривавий GameDev» and keeps those of catalog
// games in data/external/steam-curator.json. The catalog shows them as automatic statements.
//
// Steam leaves games for adults out of the curator's list. Their reviews are read from each game's store page
// as the signed-in user sees it: put the value of the steamLoginSecure cookie into STEAM_LOGIN_SECURE in .env
// (never commit it). Without it, reviews found that way before are kept as they are.
import {readFile, rename, rm, writeFile} from "node:fs/promises";
import {setTimeout as pause} from "node:timers/promises";
import {fileURLToPath} from "node:url";
import {curatorSnapshot, curatorSnapshotSchema, fetchCuratorReviews, fetchStorePageReview, retrying} from "./steam-curator-core.mjs";

const gamesPath = new URL("../src/data/games.json", import.meta.url);
const snapshotPath = fileURLToPath(new URL("../data/external/steam-curator.json", import.meta.url));
try { process.loadEnvFile(fileURLToPath(new URL("../.env", import.meta.url))); }
catch (error) { if (error.code !== "ENOENT") throw error; }
const session = process.env.STEAM_LOGIN_SECURE?.trim();

const games = JSON.parse(await readFile(gamesPath, "utf8"));
const previous = curatorSnapshotSchema.parse(JSON.parse(await readFile(snapshotPath, "utf8")));
let requests = 0;
const throttled = async (url, options) => {
  if (requests++) await pause(1200);
  return fetch(url, options);
};
// Steam now and then answers 502 or 503 or drops the connection: such requests are tried again after a pause.
const fetcher = retrying(throttled, {
  onRetry: (url, reason, wait, attempt) => console.log(`Steam: ${reason} для ${new URL(url).pathname}, повтор ${attempt} за ${wait / 1000} с…`),
});

const now = new Date();
const list = await fetchCuratorReviews({fetcher, now});
const listed = new Set(list.reviews.map(review => review.appId));
const unlisted = games.filter(game => game.steam?.appId != null && !listed.has(String(game.steam.appId)));
const fromPages = [];
const failed = [];
// What the store page showed last time for a game, kept when its page cannot be read now.
const keptFromPage = game => {
  const kept = previous.entries[game.id];
  return kept?.via === "page" && kept.appId === String(game.steam.appId) ? kept : null;
};
if (session) {
  for (const game of unlisted) {
    const name = `${game.title || game.originalTitle || game.id} (AppID ${game.steam.appId})`;
    let review;
    try {
      review = await fetchStorePageReview(String(game.steam.appId), {session, fetcher});
    } catch (error) {
      // A login Steam does not know fails every page: stop. Anything else concerns this game only.
      if (error.session) throw new Error(`${name}: ${error.message}`, {cause: error});
      failed.push(`${name}: ${error.message}`);
      review = keptFromPage(game);
    }
    if (review) fromPages.push(review);
  }
} else {
  // Without the login, keep what the store pages showed last time for games that are still not in the list.
  for (const game of unlisted) {
    const kept = keptFromPage(game);
    if (kept) fromPages.push(kept);
  }
}

const snapshot = curatorSnapshot(games, {total: list.total, reviews: [...list.reviews, ...fromPages]}, now.toISOString());
const tmp = `${snapshotPath}.${process.pid}.tmp`;
try {
  await writeFile(tmp, JSON.stringify(snapshot, null, 2) + "\n", {flag: "wx"});
  await rename(tmp, snapshotPath);
} finally { await rm(tmp, {force: true}); }

const entries = Object.values(snapshot.entries);
const count = rating => entries.filter(entry => entry.rating === rating).length;
const withSteam = games.filter(game => game.steam?.appId != null).length;
console.log(`Відгуків у списку куратора: ${list.reviews.length} із ${list.total}. Ігор каталогу зі Steam: ${withSteam}, з відгуком: ${entries.length}` +
  ` (зі сторінок ігор: ${entries.filter(entry => entry.via === "page").length}).`);
console.log(`Рекомендує: ${count("recommended")}, інформаційні: ${count("informational")}, не рекомендує: ${count("not_recommended")}.`);
if (!session) {
  console.log(`STEAM_LOGIN_SECURE не задано: сторінки ${unlisted.length} ігор, яких немає в списку (зокрема ігор для дорослих), не перевірено; ` +
    "раніше знайдені на них відгуки збережено.");
}
if (failed.length) {
  console.error(`Не вдалося прочитати сторінки ${failed.length} ігор навіть після повторів; для них збережено попередні відгуки (якщо були):`);
  for (const line of failed) console.error(`  ${line}`);
  console.error("Запусти команду ще раз пізніше.");
  process.exitCode = 1;
}
