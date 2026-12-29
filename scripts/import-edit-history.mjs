// Adds past applied edits to the public edit history: values from the local review queue
// (data/review/catalog-edits.json) and, for older edits, the changed fields from the audit logs.
// Rejected visitors' suggestions of the queue get their public record (src/data/rejected-edits.json) the safe way —
// fields, the explanation and dictionary values only — when asked: `--rejected=<number>[,<number>…]` for those
// suggestions, `--rejected=all` for every one rejected before the record existed.
// Safe to run again: entries already in the history are not duplicated, records already there stay as they are.
import {readFile, writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {appendHistory, entriesFromAudit, entriesFromQueue, readHistory} from "./edit-history.mjs";
import {mergeRejected, readRejected, rejectedFromQueue, rejectedPath} from "./rejected-edits.mjs";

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
else {
  const asked = process.argv.find(arg => arg.startsWith("--rejected="))?.slice("--rejected=".length);
  const refs = asked && asked !== "all" ? new Set(asked.split(",").map(ref => ref.trim().toUpperCase()).filter(Boolean)) : null;
  const rejected = await readRejected();
  const known = new Set(rejected.map(entry => entry.proposalId));
  const available = rejectedFromQueue(JSON.parse(queue)).filter(entry => !known.has(entry.proposalId));
  const chosen = !asked ? [] : refs ? available.filter(entry => refs.has(entry.ref)) : available;
  const merged = mergeRejected(rejected, chosen);
  if (merged.length !== rejected.length) {
    await writeFile(rejectedPath, JSON.stringify(merged.toSorted((a, b) => a.decidedAt.localeCompare(b.decidedAt)), null, 2) + "\n");
  }
  console.log(`Відхилені пропозиції відвідувачів · додано записів ${merged.length - rejected.length}, усього ${merged.length}.`);
  if (refs) for (const ref of refs) if (!chosen.some(entry => entry.ref === ref)) console.log(`№ ${ref}: відхиленої пропозиції без запису в черзі немає.`);
  const left = available.length - chosen.length;
  if (left) console.log(`Ще без запису: ${left} (${[...new Set(available.filter(entry => !chosen.includes(entry)).map(entry => entry.ref ? `№ ${entry.ref}` : entry.proposalId))].join(", ")}). Додати: --rejected=<номер> чи --rejected=all.`);
}
