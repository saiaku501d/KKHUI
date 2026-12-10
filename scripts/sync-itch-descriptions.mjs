// npm run sync:itch-descriptions [-- --limit 3]: reads the descriptions of catalog games from their itch.io pages
// and puts the new or changed ones into the review queue as edits of the games («Описи з джерел»).
import {readFile, rename, rm, writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {setTimeout as pause} from "node:timers/promises";
import {makeCatalogEdit, queueImportedEdits} from "./catalog-edits.mjs";
import {emptyItchSnapshot, fetchItchPage, itchDescriptionChange, ItchRateLimit, itchPageLinks, parseItchDescription, withItchDescription}
  from "./itch-descriptions-core.mjs";
import {parseItchAuthors} from "./developer-detection.mjs";

const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== "--limit" || !/^[1-9]\d*$/.test(args[1]))) {
  console.error("Команда: npm run sync:itch-descriptions [-- --limit 3]");
  process.exit(1);
}
const limit = args.length ? Number(args[1]) : Infinity;
const games = JSON.parse(await readFile(new URL("../src/data/games.json", import.meta.url), "utf8"));
// The raw texts read last time: a change is looked for there, not in the corrected text of the catalog.
const snapshotPath = fileURLToPath(new URL("../data/external/itch-descriptions.json", import.meta.url));
const snapshot = await readFile(snapshotPath, "utf8").then(JSON.parse, error => {
  if (error.code === "ENOENT") return emptyItchSnapshot();
  throw error;
});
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
  const sourceChanges = [];
  for (const link of itchPageLinks(game)) {
    // itch.io limits frequent requests: a few seconds between pages.
    if (pages++) await pause(4000);
    try {
      const html = await fetchItchPage(link.url);
      const text = parseItchDescription(html);
      // The page's authors: the game editor offers them as the game's developers.
      const authors = parseItchAuthors(html);
      if (!text) {
        console.log(`${title}: на ${link.url} опису не знайдено`);
        if (authors.length) (snapshot.entries[game.id] ??= {})[link.id] = {...snapshot.entries[game.id]?.[link.id], authors};
        continue;
      }
      found++;
      const previous = snapshot.entries[game.id]?.[link.id]?.text;
      const change = itchDescriptionChange(game, link, text, previous);
      (snapshot.entries[game.id] ??= {})[link.id] = {text, readOn: today, ...(authors.length ? {authors} : {})};
      if (change) {
        after = withItchDescription(after, link, text, today);
        if (change.before !== undefined) sourceChanges.push({linkId: link.id, url: link.url, ...change});
      }
    } catch (error) {
      failed++;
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
  // Only new proposals go to the queue: an unchanged page leaves a proposal still waiting there as it is.
  if (edit) {
    // What changed on itch.io itself, for carrying it over into a corrected text.
    if (sourceChanges.length) edit.sourceChanges = sourceChanges;
    observations.set(id, edit);
  }
  console.log(`${title}: ${edit ? (sourceChanges.length ? "опис на itch.io змінився — нова правка" : "нова правка") : "без змін"}`);
}

const queued = await queueImportedEdits(observations);
const tmp = `${snapshotPath}.${process.pid}.tmp`;
try {
  await writeFile(tmp, JSON.stringify(snapshot, null, 2) + "\n", {flag: "wx"});
  await rename(tmp, snapshotPath);
} finally { await rm(tmp, {force: true}); }
console.log(`Ігор з itch.io: ${targets.length}, сторінок прочитано з описом: ${found}. Нових правок у черзі: ${queued}. Невдалих запитів: ${failed}.`);
if (failed) process.exitCode = 1;
