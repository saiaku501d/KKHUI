// Public edit history: every edit applied through the review queue, with what changed and where it came from.
// Stored in src/data/edit-history.json and shown on game and developer pages. Editor notes are not published; the
// moderator's explanation of a decision (field «Пояснення для сайту» in the panel) is.
import {randomUUID} from "node:crypto";
import {readFile, rename, rm, writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {historyFieldName, historySubject} from "./edit-fields.mjs";

export {historySubject};

export const historyPath = fileURLToPath(new URL("../src/data/edit-history.json", import.meta.url));

/** When an edit was made: saved in the editor, sent by a visitor, seen by a sync. An ISO time, or undefined. */
export function submittedAtOf(edit) {
  const date = edit?.observedAt ? new Date(edit.observedAt) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : undefined;
}

/**
 * One history entry for an applied edit; `changes` are the values actually written, `explanation` the moderator's
 * public word on the decision (why the edit was changed, say), `submittedAt` when it was made — the pages show it, so
 * that a suggestion reads at the time its author sent it. The moderator's own note is never published.
 */
export function historyEntry(edit, {changes, appliedAt, explanation, mine = false, adjusted = false}) {
  const submittedAt = submittedAtOf(edit);
  return {
    id: `history-${randomUUID()}`,
    proposalId: edit.id,
    subject: historySubject(edit.kind, edit.recordId),
    appliedAt,
    ...(submittedAt && submittedAt !== appliedAt ? {submittedAt} : {}),
    // `mine`: the editor sent it through the public form — the editor's edit all the same.
    origin: mine ? "editor" : edit.origin ?? "editor",
    // Accepted with changes: the moderator changed the proposed values before applying them.
    ...(adjusted ? {adjusted: true} : {}),
    action: edit.create ? "created" : "updated",
    ...(edit.sourceUrl ? {sourceUrl: edit.sourceUrl} : {}),
    // A visitor's signature is published with the applied edit (thanks, statistics); their comment is not.
    ...(edit.author ? {author: edit.author} : {}),
    // A visitor's suggestion keeps its public number: its author finds it in the history.
    ...(/^[0-9A-Z]{8}$/.test(edit.ref ?? "") ? {ref: edit.ref} : {}),
    ...(explanation ? {explanation} : {}),
    // The edits of one form (a visitor's suggestion is grouped by its number).
    ...(typeof edit.group === "string" && edit.group ? {group: edit.group} : {}),
    changes: changes.map(({field, before, after}) => ({
      field: historyFieldName(edit.kind, field),
      ...(before === undefined ? {} : {before}),
      ...(after === undefined ? {} : {after}),
    })),
  };
}

export async function readHistory(path = historyPath) {
  try { return JSON.parse(await readFile(path, "utf8")); }
  catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

/** Writes the whole history (as it is given: the caller keeps its order). */
export const saveHistory = (entries, path = historyPath) => writeHistory(entries, path);

async function writeHistory(entries, path) {
  const tmp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(entries, null, 2) + "\n", {flag: "wx"});
    await rename(tmp, path);
  } finally { await rm(tmp, {force: true}); }
}

const sameApplication = (a, b) => a.proposalId === b.proposalId && a.appliedAt === b.appliedAt;

/**
 * Adds entries in date order. An entry for the same proposal and time is written once; an entry that only
 * knows the changed fields (from an old audit log) gives way to one with the values; an entry without the time it was
 * made takes it from the same application read again (npm run history:import, from the local queue).
 */
export function mergeHistory(current, incoming) {
  const entries = [...current];
  for (const entry of incoming) {
    const index = entries.findIndex(item => sameApplication(item, entry) ||
      (entry.proposalId && item.proposalId === entry.proposalId && (item.fieldsOnly || entry.fieldsOnly)));
    if (index === -1) entries.push(entry);
    else if (entries[index].fieldsOnly && !entry.fieldsOnly) entries[index] = entry;
    else if (!entries[index].submittedAt && entry.submittedAt && sameApplication(entries[index], entry)) {
      entries[index] = {...entries[index], submittedAt: entry.submittedAt};
    }
  }
  return entries.sort((a, b) => a.appliedAt.localeCompare(b.appliedAt));
}

export async function appendHistory(entries, path = historyPath) {
  await writeHistory(mergeHistory(await readHistory(path), entries), path);
}

/** Past applications from the local review queue (data/review/catalog-edits.json). */
export function entriesFromQueue(store) {
  return Object.values(store?.entries ?? {}).flatMap(({edit, decision}) =>
    edit && decision?.verdict === "accepted" && Array.isArray(decision.changes) && decision.changes.length
      ? [historyEntry(edit, {changes: decision.changes, appliedAt: decision.decidedAt, explanation: decision.explanation,
        mine: decision.mine, adjusted: decision.adjusted})] : []);
}

/** Older audit logs keep only the names of changed fields; their values are lost. */
export function entriesFromAudit(lines, kind) {
  return lines.flatMap(line => {
    const audit = JSON.parse(line);
    const id = kind === "developer" ? audit.developerId : audit.gameId;
    if (!id || !audit.editedAt || !Array.isArray(audit.changedFields)) return [];
    return [{
      id: `history-${randomUUID()}`, proposalId: audit.proposalId ?? null, subject: {kind, id},
      appliedAt: audit.editedAt, origin: "editor", action: /_(created|added)$/.test(audit.action) ? "created" : "updated",
      fieldsOnly: true, changes: audit.changedFields.map(field => ({field})),
    }];
  });
}
