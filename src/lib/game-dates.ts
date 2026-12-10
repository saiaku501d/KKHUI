/** Public presentation/sorting helpers. Partial dates preserve their original precision. */
export type DateSlot = {
  date: string;
  kind: string;
  sourceUrl?: string;
};
export type GameDates = {
  firstKnown?: DateSlot;
  lastActivity?: DateSlot;
  releaseMilestone?: DateSlot;
};
export type GameWithDates = {
  dates?: GameDates | null;
  year?: number | null;
  releaseStatus?: string;
  title?: string;
  originalTitle?: string;
};

export const dateKindLabels: Record<string, string> = {
  first_public_mention: "перші відомості",
  announcement: "анонс",
  development_started: "початок розробки",
  first_playable: "перша збірка",
  game_update: "оновлення гри",
  devlog: "devlog",
  developer_statement: "повідомлення розробника",
  full_release: "повний реліз",
  version_1_0: "версія 1.0",
};

/**
 * One name per date row on the game page: the slot (first known, last activity, release) and the kind of event
 * said at once, so that a heading does not repeat its own description.
 */
export const dateRowLabels: Record<string, string> = {
  first_public_mention: "Перші відомості",
  announcement: "Анонс",
  development_started: "Початок розробки",
  first_playable: "Перша збірка",
  game_update: "Останнє оновлення",
  devlog: "Останній девлог",
  developer_statement: "Останнє повідомлення розробника",
  full_release: "Повний реліз",
  version_1_0: "Версія 1.0",
};

export function dateYear(date: string | undefined): number | null {
  return date && /^\d{4}/.test(date) ? Number(date.slice(0, 4)) : null;
}

export function getCardDate(game: GameWithDates): { label: string; year: number } | null {
  const release = game.dates?.releaseMilestone;
  if (release && release.kind === "full_release") {
    return { year: dateYear(release.date)!, label: `${release.date.slice(0, 4)} · реліз` };
  }
  if (game.releaseStatus === "released" && game.year) {
    return { year: game.year, label: `${game.year} · рік виходу` };
  }
  const first = game.dates?.firstKnown;
  if (first) return { year: dateYear(first.date)!, label: `${first.date.slice(0, 4)} · ${dateKindLabels[first.kind] ?? "перші відомості"}` };
  const last = game.dates?.lastActivity;
  if (last) return { year: dateYear(last.date)!, label: `${last.date.slice(0, 4)} · остання активність` };
  if (release) return { year: dateYear(release.date)!, label: `${release.date.slice(0, 4)} · ${dateKindLabels[release.kind] ?? "релізний рубіж"}` };
  return null;
}

export type DateSort = "firstKnown" | "lastActivity" | "fullRelease";

function sortDate(game: GameWithDates, mode: DateSort): string | null {
  if (mode === "firstKnown") return game.dates?.firstKnown?.date ?? null;
  if (mode === "lastActivity") return game.dates?.lastActivity?.date ?? null;
  const milestone = game.dates?.releaseMilestone;
  if (milestone?.kind === "full_release") return milestone.date;
  if (game.releaseStatus === "released" && game.year != null) return String(game.year);
  return null;
}

export function compareByGameDate(a: GameWithDates, b: GameWithDates, mode: DateSort, descending = true): number {
  const da = sortDate(a, mode);
  const db = sortDate(b, mode);
  if (da == null && db != null) return 1;
  if (db == null && da != null) return -1;
  if (da != null && db != null) {
    // Lexicographical order works for ISO-like partial dates. Unknown parts are not invented for display.
    const n = da.localeCompare(db);
    if (n !== 0) return descending ? -n : n;
  }
  return (a.title || a.originalTitle || "").localeCompare(b.title || b.originalTitle || "", "uk");
}
