// Adds past applied edits to the public edit history: values from the local review queue
// (data/review/catalog-edits.json) and, for older edits, the changed fields from the audit logs.
// Safe to run again: entries already in the history are not duplicated.
import {readFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {appendHistory, entriesFromAudit, entriesFromQueue, readHistory} from "./edit-history.mjs";

const path = relative => fileURLToPath(new URL(`../${relative}`, import.meta.url));

async function readOptional(relative) {
  try { return await readFile(path(relative), "utf8"); }
  catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

const queue = await readOptional("data/review/catalog-edits.json");
const lines = text => (text ?? "").split("\n").filter(line => line.trim());
const incoming = [
  ...entriesFromQueue(queue ? JSON.parse(queue) : null),
  ...entriesFromAudit(lines(await readOptional("data/review/developer-edits.jsonl")), "developer"),
  ...entriesFromAudit(lines(await readOptional("data/review/manual-edits.jsonl")), "game"),
];
const current = await readHistory();
const before = current.length;
const dated = current.filter(entry => entry.submittedAt).length;
await appendHistory(incoming);
const history = await readHistory();
const after = history.length;
console.log(`Історія правок · знайдено ${incoming.length}, додано ${after - before}, усього ${after}; дату подання доповнено: ${history.filter(entry => entry.submittedAt).length - dated}.`);
if (!queue) console.log("Локальної черги data/review/catalog-edits.json немає: значення минулих правок не перенесено.");
