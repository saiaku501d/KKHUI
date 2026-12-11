// Visitors' suggestions of edits: which fields of a game can be suggested and how a suggestion is checked.
// Plain JS without imports: the same rules run in the Worker (on submit), on the site (the form) and in the local
// panel (when a suggestion becomes an edit in the review queue). Nothing a visitor sends changes the catalog by
// itself: every suggestion is an edit the moderator accepts or rejects.

/** Release statuses a visitor may suggest («Не перевірено» says nothing new). */
export const suggestedReleaseStatuses = ["released", "in_development", "announced", "early_access", "cancelled", "unknown"];

/**
 * Fields of a game a visitor may suggest, in the order of the form. `kind` text: a line of text (`optional` — may be
 * suggested empty, to remove it); choice: one of `options`. `field` is the editable field the value goes to.
 */
/** @type {Record<string, {label: string, kind: "text" | "choice", max?: number, optional?: boolean, options?: string[], field: string}>} */
export const suggestionFields = {
  title: {label: "Українська назва", kind: "text", max: 300, optional: true, field: "title"},
  originalTitle: {label: "Оригінальна назва", kind: "text", max: 300, field: "originalTitle"},
  titleTranslation: {label: "Переклад назви", kind: "text", max: 300, optional: true, field: "titleTranslation"},
  engine: {label: "Рушій", kind: "text", max: 80, optional: true, field: "engine"},
  releaseStatus: {label: "Статус релізу", kind: "choice", options: suggestedReleaseStatuses, field: "releaseStatus"},
  ukLocalization: {label: "Українська локалізація", kind: "choice", options: ["available", "unavailable"], field: "localization.uk"},
  adultLevel: {label: "Вміст", kind: "choice", options: ["explicit", "erotic"], field: "adultContent"},
};

export const suggestionLimits = {comment: 1000, author: 60, sourceUrl: 500};

const clean = value => typeof value === "string" ? value.normalize("NFC").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim() : "";

/**
 * Checks a suggestion as sent by the form and returns it clean, or `{error}` in Ukrainian for the visitor.
 * The game's existence is checked later, in the panel: the Worker does not know the catalog.
 */
export function checkSuggestion(input) {
  if (!input || typeof input !== "object") return {error: "Порожня пропозиція."};
  const gameId = clean(input.gameId);
  if (!/^[a-z0-9][a-z0-9-]{0,199}$/.test(gameId)) return {error: "Невідома гра."};
  const key = clean(input.field);
  const field = Object.hasOwn(suggestionFields, key) ? suggestionFields[key] : null;
  if (!field) return {error: "Це поле поки не можна запропонувати."};
  const value = clean(input.value).replace(/\s+/g, " ");
  if (field.kind === "choice" && !field.options?.includes(value)) return {error: "Обери значення зі списку."};
  if (field.kind === "text" && !value && !field.optional) return {error: "Вкажи нове значення."};
  if (field.kind === "text" && value.length > (field.max ?? 300)) return {error: `Нове значення — не довше ${field.max} символів.`};
  const sourceUrl = clean(input.sourceUrl);
  if (sourceUrl) {
    const url = URL.parse(sourceUrl);
    if (!url || !["https:", "http:"].includes(url.protocol) || url.username || url.password || sourceUrl.length > suggestionLimits.sourceUrl)
      return {error: "Джерело — адреса сторінки, що починається з https://."};
  }
  const comment = clean(input.comment).slice(0, suggestionLimits.comment + 1);
  if (comment.length > suggestionLimits.comment) return {error: `Коментар — не довше ${suggestionLimits.comment} символів.`};
  // The signature is optional: with it the accepted edit names its author (thanks, statistics).
  const author = clean(input.author).replace(/\s+/g, " ");
  if (author.length > suggestionLimits.author || /https?:|www\.|[<>]/i.test(author))
    return {error: `Підпис — до ${suggestionLimits.author} символів, без посилань.`};
  return {suggestion: {gameId, field: key, value, ...(sourceUrl ? {sourceUrl} : {}), ...(comment ? {comment} : {}), ...(author ? {author} : {})}};
}

/** A short public number of a suggestion: what the visitor sees and finds on the «Правки» page. */
export function suggestionNumber(random = crypto.getRandomValues(new Uint8Array(8))) {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  return [...random].map(byte => alphabet[byte % alphabet.length]).join("");
}
