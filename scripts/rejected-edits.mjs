// Public record of rejected visitors' suggestions (src/data/rejected-edits.json): which record and fields, when, the
// moderator's explanation, and for each field the proposed value only where the moderator chose to publish it —
// cleaned in the panel when needed. A rejected value is what the catalog did not take: spam, a link its rules forbid,
// someone else's text may be there, and the repository is public for good. So the safe way is the default: values from
// a dictionary (a status, a language's availability, a developer of the catalog) are published, there is nothing to
// clean in them; free text only once the moderator ticks it. Addresses are published as their site only, and only one
// the link rules allow (scripts/link-policy.mjs).
import {randomUUID} from "node:crypto";
import {readFile, rename, rm, writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {historyFieldLabels, historyFieldName, historySubject} from "./edit-fields.mjs";
import {submittedAtOf} from "./edit-history.mjs";
import {blockedUrlIssue} from "./link-policy.mjs";
import {engineName, engines} from "./engines.mjs";

export const rejectedPath = fileURLToPath(new URL("../src/data/rejected-edits.json", import.meta.url));

/** Whose rejected edits are published: visitors' suggestions. The editor's drafts and the syncs' readings are not. */
export const publishedOrigins = new Set(["community"]);

/** Fields whose values come from a dictionary of the catalog: published unless the moderator unticks them. */
const dictionaryFields = new Set(["releaseStatus", "localization.uk", "localization.ru", "adultContent", "trash", "type", "developerIds", "year"]);

/** Whether a proposed value is published by default (by its field as the history names it). */
export function safeByDefault(field, value) {
  if (value === undefined || value === null) return true;
  if (dictionaryFields.has(field)) return true;
  // An engine of the registry (any of its spellings), not free text.
  return field === "engine" && typeof value === "string" && engines.some(engine => engine.name === engineName(value));
}

/** An address in free text or a field: up to a space, a quote or an angle bracket. */
export const addressPattern = /\bhttps?:\/\/[^\s<>"'`]+/gi;

/**
 * A value as it is published: each address becomes its site («store.steampowered.com»). `issues` — addresses the link
 * rules do not allow: such a value is not published even as a site's name.
 */
export function publishedValue(value) {
  const issues = [];
  const strip = text => text.replace(addressPattern, match => {
    const tail = /[.,;:!?)\]]+$/.exec(match)?.[0] ?? "";
    const url = URL.parse(match.slice(0, match.length - tail.length));
    const issue = url ? blockedUrlIssue(url.href.replace(/^http:/i, "https:")) : "Не вдалося прочитати адресу.";
    if (issue) issues.push(issue);
    return (url?.hostname.replace(/^www\./, "") ?? "") + tail;
  });
  const walk = item => typeof item === "string" ? strip(item)
    : Array.isArray(item) ? item.map(walk)
    : item && typeof item === "object" ? Object.fromEntries(Object.entries(item).map(([key, entry]) => [key, walk(entry)]))
    : item;
  return {value: walk(value), issues: [...new Set(issues)]};
}

// Values compared as data: key order and empty properties do not make a value «edited».
const canonical = value => JSON.stringify(value, (key, item) => item && typeof item === "object" && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map(name => [name, item[name]])) : item) ?? "";

/**
 * The public record of a rejected edit. `proposed` — the changes as the moderator left them in the panel (cleaned or
 * not); `publish` — the indexes of the changes whose values go public, or null for the defaults (safeByDefault).
 * `strict`: an address the link rules forbid stops it (the panel says so); otherwise that value is just not published
 * (old rejections read back by npm run history:import).
 */
export function rejectedEntry(edit, {proposed = edit.changes, publish = null, decidedAt, explanation, strict = true}) {
  const problems = [];
  const changes = edit.changes.map((original, index) => {
    const change = proposed[index] ?? original;
    const field = historyFieldName(edit.kind, original.field);
    const base = {field, ...(original.before === undefined ? {} : {before: original.before})};
    if (!(publish ? publish.has(index) : safeByDefault(field, original.after))) return {...base, hidden: true};
    const {value, issues} = publishedValue(change.after);
    if (issues.length) {
      problems.push(`«${historyFieldLabels[field] ?? field}»: ${issues.join(" ")}`);
      return {...base, hidden: true};
    }
    const edited = canonical(change.after) !== canonical(original.after);
    return {...base, ...(value === undefined ? {} : {proposed: value}), ...(edited ? {edited: true} : {})};
  });
  if (strict && problems.length) {
    throw Object.assign(new Error(`Такі значення не можна публікувати: ${problems.join("; ")} Зніми позначку «Публікувати» чи прибери адресу.`), {status: 422});
  }
  const submittedAt = submittedAtOf(edit);
  return {
    id: `rejected-${randomUUID()}`,
    proposalId: edit.id,
    subject: historySubject(edit.kind, edit.recordId),
    decidedAt,
    ...(submittedAt && submittedAt !== decidedAt ? {submittedAt} : {}),
    origin: edit.origin,
    action: edit.create ? "created" : "updated",
    ...(/^[0-9A-Z]{8}$/.test(edit.ref ?? "") ? {ref: edit.ref} : {}),
    ...(explanation ? {explanation} : {}),
    ...(typeof edit.group === "string" && edit.group ? {group: edit.group} : {}),
    changes,
  };
}

export async function readRejected(path = rejectedPath) {
  try { return JSON.parse(await readFile(path, "utf8")); }
  catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

async function saveRejected(entries, path) {
  const tmp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(entries.toSorted((a, b) => a.decidedAt.localeCompare(b.decidedAt)), null, 2) + "\n", {flag: "wx"});
    await rename(tmp, path);
  } finally { await rm(tmp, {force: true}); }
}

/**
 * Adds records. A proposal has one: `replace` — the moderator rejected it again (with other values to publish): the
 * new one takes its place and keeps its page; otherwise the one there stays (npm run history:import).
 */
export function mergeRejected(current, incoming, {replace = false} = {}) {
  const entries = [...current];
  for (const entry of incoming) {
    const index = entries.findIndex(item => item.proposalId === entry.proposalId);
    if (index === -1) entries.push(entry);
    else if (replace) entries[index] = {...entry, id: entries[index].id};
  }
  return entries;
}

export async function publishRejected(entry, path = rejectedPath) {
  await saveRejected(mergeRejected(await readRejected(path), [entry], {replace: true}), path);
}

/** Takes a proposal's record back: its rejection was reset, or it was accepted after all. Returns whether there was one. */
export async function withdrawRejected(proposalId, path = rejectedPath) {
  const entries = await readRejected(path);
  const rest = entries.filter(entry => entry.proposalId !== proposalId);
  if (rest.length === entries.length) return false;
  await saveRejected(rest, path);
  return true;
}

/** Past rejections of the local review queue, published the safe way: dictionary values only. */
export function rejectedFromQueue(store) {
  return Object.values(store?.entries ?? {}).flatMap(({edit, decision}) =>
    edit && decision?.verdict === "rejected" && publishedOrigins.has(edit.origin) && !decision.mine && Array.isArray(edit.changes) && edit.changes.length
      ? [rejectedEntry(edit, {decidedAt: decision.decidedAt, explanation: decision.explanation, strict: false})] : []);
}
