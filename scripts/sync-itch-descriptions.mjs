// npm run sync:itch-descriptions [-- --limit 3]: reads the descriptions of catalog games from their itch.io pages
// and puts the new or changed ones into the review queue as edits of the games («Описи з джерел»).
import {readFile} from "node:fs/promises";
import {setTimeout as pause} from "node:timers/promises";
import {makeCatalogEdit, queueImportedEdits} from "./catalog-edits.mjs";
import {fetchItchPage, ItchRateLimit, itchPageLinks, parseItchDescription, withItchDescription} from "./itch-descriptions-core.mjs";

const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== "--limit" || !/^[1-9]\d*$/.test(args[1]))) {
  console.error("Команда: npm run sync:itch-descriptions [-- --limit 3]");
  process.exit(1);
}
const limit = args.length ? Number(args[1]) : Infinity;
const games = JSON.parse(await readFile(new URL("../src/data/games.json", import.meta.url), "utf8"));
// All itch.io pages of a game go into one edit, so that its descriptions do not compete with each other.
const targets = games.filter(game => itchPageLinks(game).length > 0).slice(0, limit);

const observations = new Map();
const today = new Date().toISOString().slice(0, 10);
let pages = 0;
let found = 0;
let failed = 0;
let stopped = false;
for (const game of targets) {
  const title = game.title || game.originalTitle || game.id;
  let after = game;
  let pageFailed = false;
  for (const link of itchPageLinks(game)) {
    // itch.io limits frequent requests: a few seconds between pages.
    if (pages++) await pause(4000);
    try {
      const text = parseItchDescription(await fetchItchPage(link.url));
      if (!text) {
        console.log(`${title}: на ${link.url} опису не знайдено`);
        continue;
      }
      found++;
      after = withItchDescription(after, link, text, today);
    } catch (error) {
      failed++;
      pageFailed = true;
      console.error(`${title}: ${error.message}`);
      if (error instanceof ItchRateLimit) stopped = true;
    }
    if (stopped) break;
  }
  if (stopped) break;
  const id = `itch-description:${game.id}`;
  const edit = makeCatalogEdit({
    id, origin: "itch", kind: "game", recordId: game.id, before: game, after, title,
    sourceUrl: itchPageLinks(game)[0].url, observedAt: new Date().toISOString(),
  });
  // A failed page proposes nothing for the game this time, but does not withdraw an earlier proposal.
  if (edit || !pageFailed) observations.set(id, edit);
  console.log(`${title}: ${edit ? "нова правка" : "без змін"}`);
}

const queued = await queueImportedEdits(observations);
console.log(`Ігор з itch.io: ${targets.length}, сторінок прочитано з описом: ${found}. Нових правок у черзі: ${queued}. Невдалих запитів: ${failed}.`);
if (failed) process.exitCode = 1;
