// npm run history:restore [-- --dry-run] [-- --approximate]: gives the edits of the catalog's first weeks back their
// values. Their entries in the public history (src/data/edit-history.json, `fieldsOnly`) know only which fields changed:
// the panel's log (data/review/manual-edits.jsonl, developer-edits.jsonl) kept the names, not the values. But before each
// edit the panel saved a copy of the file (data/backups/manual/, this computer's own): the value «before» is in the copy
// made before the edit, the value «after» in the copy made before the next edit of the same file.
//
// Exact: the log keeps the checksum of the file before and after each edit; a copy or a first version of the file in git
// with that checksum is that very state. Only those are written, unless --approximate also takes the next copy of the
// file where no text of the «after» checksum is at hand (something else wrote the file in between: a sync, say).
// Nothing is written with --dry-run. Safe to run again: restored entries are not touched.
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {historyPath, readHistory, saveHistory} from "./edit-history.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const auditFiles = {game: "data/review/manual-edits.jsonl", developer: "data/review/developer-edits.jsonl"};

export const sha256 = text => createHash("sha256").update(text).digest("hex");
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const valueOf = (record, field) => field.split(".").reduce((value, key) => value?.[key], record);

/** Audit lines of one kind, with the record they changed and when, in the order they were made. */
export function auditTrail(lines, kind) {
  return lines.flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } })
    .map(audit => ({...audit, recordId: kind === "developer" ? audit.developerId : audit.gameId}))
    .filter(audit => audit.recordId && audit.editedAt)
    .sort((a, b) => a.editedAt.localeCompare(b.editedAt));
}

/**
 * The values of the history's early edits. `audits` — {game, developer} audit trails; `readCopy(path)` gives a copy's
 * text, or null when it is not on this computer; `known` — other texts of the files (their first versions in git). Each
 * state of a file is found by its checksum in the log: «before» by beforeHash, «after» by afterHash — exact. Without a
 * text of that checksum, --approximate takes the next copy of the same file. Returns the history with values filled in
 * and what became of each early edit.
 */
export async function restoreValues({history, audits, readCopy, known = [], approximate = false}) {
  const report = {exact: 0, approximate: 0, skipped: []};
  // Every text at hand, by its checksum: the copies the log names and the other known versions.
  const byHash = new Map(known.map(text => [sha256(text), text]));
  const copies = new Map();
  for (const audit of [...audits.game ?? [], ...audits.developer ?? []]) {
    if (!audit.backup || copies.has(audit.backup)) continue;
    const text = await readCopy(audit.backup);
    copies.set(audit.backup, text);
    if (text !== null) byHash.set(sha256(text), text);
  }
  const next = [];
  for (const entry of history) {
    if (!entry.fieldsOnly) { next.push(entry); continue; }
    const trail = audits[entry.subject.kind] ?? [];
    const index = trail.findIndex(audit => audit.recordId === entry.subject.id && audit.editedAt === entry.appliedAt);
    const audit = trail[index];
    const why = (reason, detail = '') => { report.skipped.push({id: entry.id, reason, detail}); next.push(entry); };
    if (!audit) { why("немає запису в журналі"); continue; }
    // Before: the file of the edit's beforeHash; a log without checksums names the copy made just before the edit.
    const beforeText = audit.beforeHash ? byHash.get(audit.beforeHash) ?? null : audit.backup ? copies.get(audit.backup) ?? null : null;
    if (beforeText === null && entry.action !== "created") { why("немає файлу до правки (копії немає на цьому комп'ютері)", audit.backup ?? ''); continue; }
    // After: the file of the edit's afterHash; or, approximately, the next copy of the same file.
    let afterText = audit.afterHash ? byHash.get(audit.afterHash) ?? null : null;
    let exact = afterText !== null;
    if (afterText === null && approximate) {
      const following = trail.slice(index + 1).find(item => item.backup && copies.get(item.backup));
      afterText = following ? copies.get(following.backup) : null;
    }
    if (afterText === null) {
      why(approximate ? "немає файлу після правки" : "немає точного файлу після правки (див. --approximate)");
      continue;
    }
    const before = beforeText === null ? undefined : JSON.parse(beforeText).find(item => item.id === entry.subject.id);
    const after = JSON.parse(afterText).find(item => item.id === entry.subject.id);
    if (!after) { why("запису немає у файлі після правки"); continue; }
    const changes = entry.changes.map(({field}) => ({
      field,
      ...(valueOf(before, field) === undefined ? {} : {before: valueOf(before, field)}),
      ...(valueOf(after, field) === undefined ? {} : {after: valueOf(after, field)}),
    }));
    // A field the files show unchanged: they do not tell this edit — leave it as it was.
    if (entry.action === "updated" && changes.some(change => equal(change.before, change.after))) { why("за файлами поле не змінилося"); continue; }
    const {fieldsOnly, ...rest} = entry;
    // An approximate «after» says so: the page of the edit tells it may include later changes of the file.
    next.push({...rest, changes, ...(exact ? {} : {valuesApproximate: true})});
    report[exact ? "exact" : "approximate"] += 1;
  }
  return {history: next, report};
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const read = async relative => readFile(`${root}${relative}`, "utf8").catch(error => (error.code === "ENOENT" ? null : Promise.reject(error)));
  const audits = Object.fromEntries(await Promise.all(Object.entries(auditFiles).map(async ([kind, file]) =>
    [kind, auditTrail((await read(file) ?? "").split("\n").filter(line => line.trim()), kind)])));
  // The files as git first knew them: the state after the last early edits, when nothing else wrote them since.
  const git = (...gitArgs) => { try { return execFileSync("git", gitArgs, {cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024}); } catch { return ""; } };
  const known = ["src/data/games.json", "src/data/developers.json"].flatMap(file =>
    git("log", "--format=%H", "--reverse", "--", file).split("\n").filter(Boolean).slice(0, 15).map(commit => git("show", `${commit}:${file}`)).filter(Boolean));
  const history = await readHistory();
  const early = history.filter(entry => entry.fieldsOnly).length;
  const {history: restored, report} = await restoreValues({history, audits, readCopy: read, known, approximate: args.includes("--approximate")});
  console.log(`Давні правки без значень: ${early}. Відновлено точно: ${report.exact}${args.includes("--approximate") ? `, приблизно: ${report.approximate}` : ""}; лишилося: ${report.skipped.length}.`);
  const reasons = Object.entries(Object.groupBy(report.skipped, item => item.reason)).map(([reason, items]) => `  ${items.length} × ${reason}`);
  if (reasons.length) console.log(`Чому лишилися:\n${reasons.join("\n")}`);
  const missing = report.skipped.filter(item => item.detail).map(item => item.detail);
  if (missing.length) console.log(`Копій бракує, наприклад: ${missing.slice(0, 3).join(", ")}${missing.length > 3 ? ` (усього ${missing.length})` : ""}.`);
  if (args.includes("--dry-run")) console.log("Пробний запуск: історію не змінено.");
  else if (report.exact + report.approximate) {
    await saveHistory(restored);
    console.log(`Записано в ${historyPath.replace(root, "")} — закомить його разом із даними.`);
  }
}
