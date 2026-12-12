// Visitors' suggestions of edits: which fields of a game can be suggested and how a suggestion is checked.
// The same rules run in the Worker (on submit), on the site (the form) and in the local panel (when a suggestion
// becomes an edit in the review queue). The fields, their names and the values they take are the catalog's own —
// those of the editor, the edit history and the data check (a test keeps them in step). Nothing a visitor sends
// changes the catalog by itself: every suggestion is an edit the moderator accepts or rejects.
import {DATE_TYPES, isValidPartialDate} from "../scripts/game-dates.mjs";
import {editableFields} from "../scripts/edit-fields.mjs";
import {adultContentLabels, availabilityLabels, releaseLabels} from "../src/lib/labels.ts";

/** Release statuses a visitor may suggest: all but «Не перевірено», which says nothing new. */
export const suggestedReleaseStatuses = Object.keys(releaseLabels).filter(status => status !== "not_collected");
/** A language either is in the game or is not: «Невідомо» and «Не перевірено» are the catalog's to say. */
const localizationValues = Object.keys(availabilityLabels).filter(value => ["available", "unavailable"].includes(value));

/** A suggested field: its name is the one the editor and the history give the catalog's field. */
const field = (path, spec) => ({label: editableFields.game[path], field: path, ...spec});
const dateField = slot => field(`dates.${slot}`, {kind: "date", optional: true, options: Object.keys(DATE_TYPES[slot])});

/**
 * Fields of a game a visitor may suggest, in the order of the form. `kind` text: a line of text (`optional` — may be
 * suggested empty, to remove it); choice: one of `options`; developers: the catalog's developers of the game, by ID
 * (`max` of them); date: `{date, kind, sourceUrl}` — a date of the game with what happened (one of `options`) and the
 * page that shows it, or "" to remove it. `field` is the editable field the value goes to.
 */
/** @type {Record<string, {label: string, kind: "text" | "choice" | "developers" | "date", max?: number, optional?: boolean, options?: string[], field: string}>} */
export const suggestionFields = {
  title: field("title", {kind: "text", max: 300, optional: true}),
  originalTitle: field("originalTitle", {kind: "text", max: 300}),
  titleTranslation: field("titleTranslation", {kind: "text", max: 300, optional: true}),
  developerIds: field("developerIds", {kind: "developers", max: 10}),
  engine: field("engine", {kind: "text", max: 80, optional: true}),
  releaseStatus: field("releaseStatus", {kind: "choice", options: suggestedReleaseStatuses}),
  ukLocalization: field("localization.uk", {kind: "choice", options: localizationValues}),
  ruLocalization: field("localization.ru", {kind: "choice", options: localizationValues}),
  adultLevel: field("adultContent", {kind: "choice", options: Object.keys(adultContentLabels)}),
  firstKnown: dateField("firstKnown"),
  lastActivity: dateField("lastActivity"),
  releaseMilestone: dateField("releaseMilestone"),
};

export const suggestionLimits = {comment: 2000, author: 60, sourceUrl: 500};

const clean = value => typeof value === "string" ? value.normalize("NFC").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim() : "";

const recordId = value => typeof value === "string" && /^[a-z0-9][a-z0-9-]{0,199}$/.test(value);
/** An https page without a login in it; "" when it is not one. */
const pageUrl = raw => {
  const value = clean(raw);
  const url = URL.parse(value);
  return url && ["https:", "http:"].includes(url.protocol) && !url.username && !url.password && value.length <= suggestionLimits.sourceUrl ? value : "";
};

/** Checks one suggested value of a field; returns the clean value or `{error}`. */
function checkValue(key, raw) {
  const field = Object.hasOwn(suggestionFields, key) ? suggestionFields[key] : null;
  if (!field) return {error: "Це поле поки не можна запропонувати."};
  if (field.kind === "developers") {
    if (!Array.isArray(raw) || !raw.every(recordId)) return {error: "Неправильне значення."};
    if (!raw.length) return {error: `${field.label}: залиш хоча б одного.`};
    if (raw.length > (field.max ?? 10) || new Set(raw).size !== raw.length) return {error: `${field.label}: до ${field.max} різних.`};
    return {value: [...raw]};
  }
  if (field.kind === "date") {
    if (raw === "") return {value: ""};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {error: "Неправильне значення."};
    const date = clean(raw.date);
    const kind = clean(raw.kind);
    if (!isValidPartialDate(date)) return {error: `${field.label}: дата — рік, рік-місяць або повна дата (2024, 2024-05, 2024-05-17).`};
    if (!field.options?.includes(kind)) return {error: `${field.label}: обери, що саме відбулося.`};
    // The catalog keeps https sources of dates only.
    const sourceUrl = pageUrl(raw.sourceUrl);
    if (!sourceUrl.startsWith("https://")) return {error: `${field.label}: потрібне джерело — адреса сторінки з https://.`};
    return {value: {date, kind, sourceUrl}};
  }
  if (typeof raw !== "string") return {error: "Неправильне значення."};
  const value = clean(raw).replace(/\s+/g, " ");
  if (field.kind === "choice" && !field.options?.includes(value)) return {error: `${field.label}: обери значення зі списку.`};
  if (field.kind === "text" && !value && !field.optional) return {error: `${field.label}: вкажи значення.`};
  if (field.kind === "text" && value.length > (field.max ?? 300)) return {error: `${field.label}: не довше ${field.max} символів.`};
  return {value};
}

/**
 * Checks a suggestion as sent by the form — the changed fields of one game ({changes: {field: value}}), a source,
 * a comment and a signature — and returns it clean, or `{error}` in Ukrainian for the visitor. Which values differ
 * from the catalog is the form's and the panel's business: the Worker does not know the catalog.
 */
export function checkSuggestion(input) {
  if (!input || typeof input !== "object") return {error: "Порожня пропозиція."};
  const gameId = clean(input.gameId);
  if (!recordId(gameId)) return {error: "Невідома гра."};
  const given = input.changes && typeof input.changes === "object" && !Array.isArray(input.changes) ? Object.entries(input.changes) : [];
  if (!given.length) return {error: "Зміни хоча б одне поле."};
  if (given.length > Object.keys(suggestionFields).length) return {error: "Забагато полів."};
  const changes = {};
  for (const [key, raw] of given) {
    const checked = checkValue(key, raw);
    if (checked.error) return {error: checked.error};
    changes[key] = checked.value;
  }
  const sourceUrl = pageUrl(input.sourceUrl);
  if (clean(input.sourceUrl) && !sourceUrl) return {error: "Джерело — адреса сторінки, що починається з https://."};
  const comment = clean(input.comment).slice(0, suggestionLimits.comment + 1);
  if (comment.length > suggestionLimits.comment) return {error: `Коментар — не довше ${suggestionLimits.comment} символів.`};
  // The signature is optional: with it the accepted edit names its author (thanks, statistics).
  const author = clean(input.author).replace(/\s+/g, " ");
  if (author.length > suggestionLimits.author || /https?:|www\.|[<>]/i.test(author))
    return {error: `Підпис — до ${suggestionLimits.author} символів, без посилань.`};
  return {suggestion: {gameId, changes, ...(sourceUrl ? {sourceUrl} : {}), ...(comment ? {comment} : {}), ...(author ? {author} : {})}};
}

/** A short public number of a suggestion: what the visitor sees and finds on the «Правки» page. */
export function suggestionNumber(random = crypto.getRandomValues(new Uint8Array(8))) {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  return [...random].map(byte => alphabet[byte % alphabet.length]).join("");
}
