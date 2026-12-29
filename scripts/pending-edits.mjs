// The public list of edits waiting for review (src/data/pending-edits.json): what record, which fields, where from,
// when — never the values, texts, addresses or notes, which stay in the local queue (data/review/, not in git).
// It is written with the unified queue (node scripts/review-queue.mjs build, which the local panel runs whenever it
// shows the queue), so committing data after work in the panel publishes it with the rest.
import {createHash} from "node:crypto";
import {readFile, rename, rm, writeFile} from "node:fs/promises";
import {z} from "zod";
import {historyFieldName, historySubject} from "./edit-fields.mjs";

export const pendingEditsPath = "src/data/pending-edits.json";

/** The public file's shape: nothing but these fields may get published. */
export const pendingEditsSchema = z.array(z.strictObject({
  key: z.string().regex(/^[0-9a-f]{16}$/),
  subject: z.strictObject({kind: z.enum(["game", "developer"]), id: z.string().min(1).max(200)}).nullable(),
  action: z.enum(["created", "updated", "message"]),
  fields: z.array(z.string().regex(/^[A-Za-z][\w.]*$/).max(80)),
  origin: z.string().regex(/^[a-z_]+$/).max(40),
  at: z.string().max(40).nullable(),
  applying: z.literal(true).optional(),
  // A visitor's suggestion: its number, which the visitor got on sending it (no author or values until accepted).
  ref: z.string().regex(/^[0-9A-Z]{8}$/).optional(),
  // The edits of one form of the editor: the page of an applied part lists the waiting ones.
  group: z.string().regex(/^form-[0-9a-f-]{36}$/).optional(),
}));

/** An item's origin as the public history names it: editor, steam, itch, excel, community. */
function originOf(item) {
  if (item.origin?.startsWith("catalog_")) return item.origin.slice("catalog_".length);
  if (item.origin === "steam_localization") return "steam";
  if (item.origin === "community") return "community";
  return item.origin ?? "editor";
}

/**
 * The public summary of the unified queue's items that wait for a decision (or are being applied). Items that are
 * only observations (Steam history) and decided items are left out. The key is a hash: queue IDs are not published.
 */
const numberOf = item => {
  const ref = item.edit ? item.edit.ref : item.origin === "community" ? item.details?.id : undefined;
  return typeof ref === "string" && /^[0-9A-Z]{8}$/.test(ref) ? ref : undefined;
};

export function publicPendingEdits(items) {
  return items.flatMap(item => {
    const waiting = ["needs_review", "changed"].includes(item.status) || item.applying;
    if (!waiting || item.origin === "steam_history") return [];
    const edit = item.edit;
    const subject = edit ? historySubject(edit.kind, edit.recordId)
      : item.developerId ? {kind: "developer", id: item.developerId} : item.gameId ? {kind: "game", id: item.gameId} : null;
    const fields = edit ? edit.changes.map(change => historyFieldName(edit.kind, change.field))
      : item.details?.field ? [item.details.field] : [];
    return [{
      key: createHash("sha256").update(String(item.id)).digest("hex").slice(0, 16),
      subject,
      action: edit?.create ? "created" : item.origin === "community" ? "message" : "updated",
      fields: [...new Set(fields)],
      origin: originOf(item),
      at: item.observedAt ?? edit?.observedAt ?? null,
      ...(item.applying ? {applying: true} : {}),
      // A visitor's number: an edit keeps it as `ref`, a message (a new game, news, a claim) as its own ID.
      ...(numberOf(item) ? {ref: numberOf(item)} : {}),
      // The edits of one form of the editor: the page of an applied part lists this one as waiting.
      ...(typeof edit?.group === "string" && edit.group ? {group: edit.group} : {}),
    }];
  }).sort((a, b) => String(b.at ?? "").localeCompare(String(a.at ?? "")) || a.key.localeCompare(b.key));
}

/** Writes the public summary when it changed (so an unchanged queue leaves git quiet). Returns whether it wrote. */
export async function writePendingEdits(items, path) {
  const next = JSON.stringify(publicPendingEdits(items), null, 2) + "\n";
  const current = await readFile(path, "utf8").catch(error => error.code === "ENOENT" ? null : Promise.reject(error));
  if (current === next) return false;
  const tmp = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(tmp, next, {flag: "wx"});
    await rename(tmp, path);
  } finally { await rm(tmp, {force: true}); }
  return true;
}
