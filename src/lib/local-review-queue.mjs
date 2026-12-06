// The local review queue (data/review/unified-queue.json, not in git), read only on the dev server so that
// the edit history can show edits that are not applied yet. The public build never reads it.
import {readFileSync} from "node:fs";
import {join} from "node:path";

/** @returns {any[]} */
export function localReviewQueue() {
  if (!import.meta.env?.DEV) return [];
  try {
    const queue = JSON.parse(readFileSync(join(process.cwd(), "data/review/unified-queue.json"), "utf8"));
    return Array.isArray(queue.items) ? queue.items : [];
  } catch {
    return [];
  }
}
