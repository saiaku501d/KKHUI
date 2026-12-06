// npm run sync:steam-curator: downloads every review of the curator «Кривавий GameDev» and keeps those of
// catalog games in data/external/steam-curator.json. The catalog shows them as automatic statements.
import {readFile, rename, rm, writeFile} from "node:fs/promises";
import {setTimeout as pause} from "node:timers/promises";
import {fileURLToPath} from "node:url";
import {curatorSnapshot, fetchCuratorReviews} from "./steam-curator-core.mjs";

const gamesPath = new URL("../src/data/games.json", import.meta.url);
const snapshotPath = fileURLToPath(new URL("../data/external/steam-curator.json", import.meta.url));

const games = JSON.parse(await readFile(gamesPath, "utf8"));
let requests = 0;
const throttled = async (url, options) => {
  if (requests++) await pause(1200, undefined, {signal: options.signal});
  return fetch(url, options);
};

const now = new Date();
const result = await fetchCuratorReviews({fetcher: throttled, now});
const snapshot = curatorSnapshot(games, result, now.toISOString());
const tmp = `${snapshotPath}.${process.pid}.tmp`;
try {
  await writeFile(tmp, JSON.stringify(snapshot, null, 2) + "\n", {flag: "wx"});
  await rename(tmp, snapshotPath);
} finally { await rm(tmp, {force: true}); }

const counts = Object.values(snapshot.entries).reduce((all, entry) => ({...all, [entry.rating]: (all[entry.rating] ?? 0) + 1}), {});
const withSteam = games.filter(game => game.steam?.appId != null).length;
console.log(`Відгуків куратора: ${result.reviews.length} із ${result.total}. Ігор каталогу зі Steam: ${withSteam}, з відгуком: ${Object.keys(snapshot.entries).length}.`);
console.log(`Рекомендує: ${counts.recommended ?? 0}, інформаційні: ${counts.informational ?? 0}, не рекомендує: ${counts.not_recommended ?? 0}.`);
