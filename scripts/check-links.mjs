// npm run check:links [-- --limit 20]: opens the catalog's links (games, developers, materials) and keeps what each
// answered in data/reports/link-check.json. Nothing in the catalog changes: a link that failed on two runs in a row is
// listed as a candidate for «не працює», to be marked in the panel (http://127.0.0.1:4311/game-editor).
import {readFile, rename, rm, writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {checkTargets, deadCandidates, guardRun, linkCheckPath, linkTargets, nextState} from "./link-check-core.mjs";

const at = path => new URL(`../${path}`, import.meta.url);
const read = async (path, fallback) => readFile(at(path), "utf8").then(JSON.parse, error => {
  if (error.code === "ENOENT" && fallback !== undefined) return fallback;
  throw error;
});

const args = process.argv.slice(2);
const limitAt = args.indexOf("--limit");
const limit = limitAt === -1 ? Infinity : Number(args[limitAt + 1]);
if (limitAt !== -1 && !(limit > 0)) {
  console.error("Команда: npm run check:links [-- --limit 20]");
  process.exit(1);
}

const [games, developers, materials, previous] = await Promise.all([
  read("src/data/games.json"), read("src/data/developers.json"), read("src/data/game-materials.json", []),
  read(linkCheckPath, {schemaVersion: 1, entries: {}}),
]);
const targets = linkTargets(games, developers, materials).slice(0, limit);
console.log(`Посилань до перевірки: ${targets.length}.`);
const checked = await checkTargets(targets, {
  onResult: (target, outcome) => { if (outcome.result !== "ok") console.log(`  ${outcome.result === "dead" ? "✕" : "?"} ${target.url} — ${outcome.note}`); },
});
const {results, broken} = guardRun(checked);
if (broken) console.error("Забагато посилань не відкрилося за раз: схоже на збій мережі цього комп'ютера. Ці невдачі не враховано.");

const today = new Date().toISOString().slice(0, 10);
const entries = {};
for (const target of targets) {
  const outcome = results.get(target.url);
  entries[target.url] = {...nextState(previous.entries[target.url], outcome, today), where: target.where};
}
// With --limit, the links not checked this time keep what they had.
if (limit !== Infinity) {
  const known = new Set(linkTargets(games, developers, materials).map(target => target.url));
  for (const [url, entry] of Object.entries(previous.entries)) if (!entries[url] && known.has(url)) entries[url] = entry;
}
const sorted = Object.fromEntries(Object.entries(entries).sort(([a], [b]) => a.localeCompare(b)));
const path = fileURLToPath(at(linkCheckPath));
const tmp = `${path}.${process.pid}.tmp`;
try {
  await writeFile(tmp, JSON.stringify({schemaVersion: 1, entries: sorted}, null, 2) + "\n", {flag: "wx"});
  await rename(tmp, path);
} finally { await rm(tmp, {force: true}); }

const count = result => Object.values(sorted).filter(entry => entry.result === result).length;
console.log(`Працюють: ${count("ok")}, не відкрились: ${count("dead")}, невідомо: ${count("unsure")}, не перевіряються: ${count("skipped")}.`);
const candidates = deadCandidates(sorted);
if (candidates.length) {
  console.log(`Кандидати в «не працює» (не відкрились ${candidates[0].failures}+ разів поспіль) — познач у редакторі (npm run admin:local):`);
  for (const item of candidates) console.log(`  ${item.url} — ${item.note}; ${item.where.map(place => place.name).join(", ")}`);
}
