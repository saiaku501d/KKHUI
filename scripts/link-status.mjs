// Links that no longer work stay in the data with `inactive: {since, note?}`: the address, its ID and what refers to
// it (descriptions from sources, regional availability, covers) are kept, as part of the record's history. They are
// shown apart on the page, still clickable, and nothing that needs a working page uses them (where to get the game,
// the stores filter, syncs).

/**
 * A link that works, as far as the catalog knows.
 * @param {any} link
 */
export const isActiveLink = link => !link?.inactive;

/**
 * The links that work.
 * @template T
 * @param {readonly T[] | null | undefined} links
 * @returns {T[]}
 */
export const activeLinks = links => (links ?? []).filter(isActiveLink);

const months = ["січня", "лютого", "березня", "квітня", "травня", "червня", "липня", "серпня", "вересня", "жовтня", "листопада", "грудня"];

/** Since when a link does not work, in words: «з 2026 року», «з грудня 2026», «з 5 грудня 2026». */
export function inactiveSinceText(since) {
  const [year, month, day] = String(since ?? "").split("-").map(Number);
  if (!year) return "";
  if (!month) return `з ${year} року`;
  return `з ${day ? `${day} ` : ""}${months[month - 1]} ${year}`;
}
