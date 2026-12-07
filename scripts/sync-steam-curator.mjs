// npm run sync:steam-curator: downloads the reviews of the curator «Кривавий GameDev» and keeps those of catalog
// games in data/external/steam-curator.json. The catalog shows them as automatic statements.
//
// Steam leaves games for adults out of the curator's list. Their reviews are read from each game's store page
// as the signed-in user sees it: put the value of the steamLoginSecure cookie into STEAM_LOGIN_SECURE in .env
// (never commit it). Without it, reviews found that way before are kept as they are.
import {readFile, rename, rm, writeFile} from "node:fs/promises";
import {setTimeout as pause} from "node:timers/promises";
import {fileURLToPath} from "node:url";
import {curatorSnapshot, curatorSnapshotSchema, fetchCuratorReviews, fetchStorePageReview} from "./steam-curator-core.mjs";

const gamesPath = new URL("../src/data/games.json", import.meta.url);
const snapshotPath = fileURLToPath(new URL("../data/external/steam-curator.json", import.meta.url));
try { process.loadEnvFile(fileURLToPath(new URL("../.env", import.meta.url))); }
catch (error) { if (error.code !== "ENOENT") throw error; }
const session = process.env.STEAM_LOGIN_SECURE?.trim();

const games = JSON.parse(await readFile(gamesPath, "utf8"));
const previous = curatorSnapshotSchema.parse(JSON.parse(await readFile(snapshotPath, "utf8")));
let requests = 0;
const throttled = async (url, options) => {
  if (requests++) await pause(1200, undefined, {signal: options.signal});
  return fetch(url, options);
};

const now = new Date();
const list = await fetchCuratorReviews({fetcher: throttled, now});
const listed = new Set(list.reviews.map(review => review.appId));
const unlisted = games.filter(game => game.steam?.appId != null && !listed.has(String(game.steam.appId)));
const fromPages = [];
if (session) {
  for (const game of unlisted) {
    let review;
    try {
      review = await fetchStorePageReview(String(game.steam.appId), {session, fetcher: throttled});
    } catch (error) {
      throw new Error(`${game.title || game.originalTitle || game.id} (AppID ${game.steam.appId}): ${error.message}`, {cause: error});
    }
    if (review) fromPages.push(review);
  }
} else {
  // Without the login, keep what the store pages showed last time for games that are still not in the list.
  for (const game of unlisted) {
    const kept = previous.entries[game.id];
    if (kept?.via === "page" && kept.appId === String(game.steam.appId)) fromPages.push(kept);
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
