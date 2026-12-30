// Visitors' suggestions of edits: which fields of a game can be suggested and how a suggestion is checked.
// The same rules run in the Worker (on submit), on the site (the form) and in the local panel (when a suggestion
// becomes an edit in the review queue). The fields, their names and the values they take are the catalog's own —
// those of the editor, the edit history and the data check (a test keeps them in step). Nothing a visitor sends
// changes the catalog by itself: every suggestion is an edit the moderator accepts or rejects.
import {DATE_TYPES, isValidPartialDate} from "../scripts/game-dates.mjs";
import {editableFields} from "../scripts/edit-fields.mjs";
import {engineVersionLimit} from "../scripts/engines.mjs";
import {adultContentLabels, availabilityLabels, developerTypeLabels, releaseLabels} from "../src/lib/labels.ts";
import {blockedUrlIssue} from "../scripts/link-policy.mjs";
import {detectLanguage} from "../scripts/language-detect.js";
import {parseTelegramPost} from "../scripts/telegram-links.mjs";

/** Release statuses a visitor may suggest: all but «Не перевірено», which says nothing new. */
export const suggestedReleaseStatuses = Object.keys(releaseLabels).filter(status => status !== "not_collected");
/** A language either is in the game or is not: «Невідомо» and «Не перевірено» are the catalog's to say. */
const localizationValues = Object.keys(availabilityLabels).filter(value => ["available", "unavailable"].includes(value));

/**
 * A suggested field: its name is the one the editor and the history give the catalog's field. `edit` — the kind of
 * queue edit it goes to: the game's own (default) or its catalog description, an edit of its own.
 */
const field = (path, spec, edit = "game") => ({label: editableFields[edit][path], field: path, ...(edit === "game" ? {} : {edit}), ...spec});
const dateField = slot => field(`dates.${slot}`, {kind: "date", optional: true, options: Object.keys(DATE_TYPES[slot])});

/**
 * Fields of a game a visitor may suggest, in the order of the form. `kind` text: a line of text (`optional` — may be
 * suggested empty, to remove it); choice: one of `options`; developers: the catalog's developers of the game, by ID
 * (`max` of them); date: `{date, kind, sourceUrl}` — a date of the game with what happened (one of `options`) and the
 * page that shows it, or "" to remove it; links: `{added: [{url, distribution, inactive?}], marked: [{id, inactive}],
 * removed?: [id]}` — new links of the game (`distribution`: the game can be got there; `inactive`: one that already
 * does not work, kept as history), the game's links marked as no longer working (`inactive`: `{since, note?}`) or
 * working again (null), and wrong links to remove; description: the catalog's own text of the game, in
 * Ukrainian; descriptions: `[{linkId, text}]` — a description taken from a link of the game or its developer, new or
 * corrected (`max` at once). `field` is the editable field the value goes to.
 */
/** @type {Record<string, {label: string, kind: "text" | "choice" | "developers" | "date" | "links" | "description" | "descriptions", edit?: string, max?: number, optional?: boolean, options?: string[], field: string}>} */
export const suggestionFields = {
  title: field("title", {kind: "text", max: 300, optional: true}),
  originalTitle: field("originalTitle", {kind: "text", max: 300}),
  titleTranslation: field("titleTranslation", {kind: "text", max: 300, optional: true}),
  developerIds: field("developerIds", {kind: "developers", max: 10}),
  engine: field("engine", {kind: "text", max: 80, optional: true}),
  engineVersion: field("engineVersion", {kind: "text", max: engineVersionLimit, optional: true}),
  releaseStatus: field("releaseStatus", {kind: "choice", options: suggestedReleaseStatuses}),
  ukLocalization: field("localization.uk", {kind: "choice", options: localizationValues}),
  ruLocalization: field("localization.ru", {kind: "choice", options: localizationValues}),
  adultLevel: field("adultContent", {kind: "choice", options: Object.keys(adultContentLabels)}),
  firstKnown: dateField("firstKnown"),
  lastActivity: dateField("lastActivity"),
  releaseMilestone: dateField("releaseMilestone"),
  links: field("links", {kind: "links", max: 5}),
  catalogDescription: field("text", {kind: "description", max: 8000}, "description"),
  sourceDescriptions: field("sourceDescriptions", {kind: "descriptions", max: 3}),
};

/** The longest description, as the catalog keeps it. */
export const descriptionLimit = 8000;
/** A whole suggestion as the Worker takes it: room for the descriptions and everything else. */
export const suggestionSizeLimit = 48000;

/** A long text as the catalog keeps it: line breaks of one kind, no spaces at line ends, at most one empty line. */
export const cleanLongText = raw => String(raw ?? "").normalize("NFC").replace(/\r\n?/g, "\n")
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

/**
 * Fields of a developer a visitor may suggest, in the order of the form; the same kinds as a game's. The war context
 * and the avatar stay the moderator's: the one is too sensitive, the other is a file.
 */
/** @type {Record<string, {label: string, kind: "text" | "choice" | "links" | "description" | "descriptions" | "aliases", max?: number, optional?: boolean, options?: string[], field: string, edit?: string}>} */
export const developerSuggestionFields = {
  name: field("name", {kind: "text", max: 300}, "developer"),
  aliases: field("aliases", {kind: "aliases"}, "developer"),
  country: field("country", {kind: "text", max: 150}, "developer"),
  type: field("type", {kind: "choice", options: Object.keys(developerTypeLabels).filter(type => type !== "unknown")}, "developer"),
  links: field("links", {kind: "links", max: 5}, "developer"),
  about: field("profile", {kind: "description", max: 5000}, "developer"),
  sourceDescriptions: field("sourceDescriptions", {kind: "descriptions", max: 3}, "developer"),
};

/** How many links one suggestion may mark: a game has a few dozen at most. */
export const linkLabelLimit = 200;
const markedLimit = 50;

export const suggestionLimits = {comment: 2000, author: 60, sourceUrl: 500, linkNote: 200};

const clean = value => typeof value === "string" ? value.normalize("NFC").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim() : "";

// IDs of games and developers as the catalog has them: mostly «game-cradle-…», but a few early ones have capitals and
// spaces («Be The Girl-003»). Nothing else: the Worker stores them, it never builds a path from them.
const recordId = value => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9 _-]{0,199}$/.test(value) && value === value.trim();
/** An https page without a login in it; "" when it is not one. */
const pageUrl = raw => {
  const value = clean(raw);
  const url = URL.parse(value);
  return url && ["https:", "http:"].includes(url.protocol) && !url.username && !url.password && value.length <= suggestionLimits.sourceUrl ? value : "";
};

/** Checks one suggested value of a field; returns the clean value or `{error}`. */
function checkValue(key, raw, fields = suggestionFields) {
  const field = Object.hasOwn(fields, key) ? fields[key] : null;
  if (!field) return {error: "Це поле поки не можна запропонувати."};
  if (field.kind === "developers") {
    if (!Array.isArray(raw) || !raw.every(recordId)) return {error: "Неправильне значення."};
    if (!raw.length) return {error: `${field.label}: залиште хоча б одного.`};
    if (raw.length > (field.max ?? 10) || new Set(raw).size !== raw.length) return {error: `${field.label}: до ${field.max} різних.`};
    return {value: [...raw]};
  }
  if (field.kind === "links") return checkLinks(field, raw);
  if (field.kind === "aliases") return checkAliases(field, raw);
  if (field.kind === "description") {
    if (typeof raw !== "string") return {error: "Неправильне значення."};
    const text = cleanLongText(raw);
    if (!text) return {error: `${field.label}: напишіть текст.`};
    const limit = field.max ?? descriptionLimit;
    if (text.length > limit) return {error: `${field.label}: не довше ${limit} символів.`};
    // The catalog's own description is Ukrainian; a text in another language is a description from its source.
    // (A text without the letters that tell Ukrainian from Russian, mostly Cyrillic, passes: the moderator reads it.)
    if (!["uk", ""].includes(detectLanguage(text))) return {error: `${field.label}: лише українською. Опис з крамниці чи сайту розробника — у «Описах з джерел».`};
    return {value: text};
  }
  if (field.kind === "descriptions") {
    if (!Array.isArray(raw) || !raw.length || raw.length > (field.max ?? 3)) return {error: `${field.label}: від 1 до ${field.max} за раз.`};
    const entries = [];
    for (const item of raw) {
      // A description cites a link the record has (linkId) or one this suggestion adds (url, in «Посилання»).
      if (!item || typeof item !== "object") return {error: "Неправильне значення."};
      if (typeof item.url === "string" && item.linkId === undefined) {
        const url = clean(item.url);
        if (blockedUrlIssue(url) || entries.some(entry => entry.url === url)) return {error: "Неправильне значення."};
        const text = cleanLongText(item.text);
        if (!text) return {error: `${field.label}: напишіть текст опису.`};
        if (text.length > descriptionLimit) return {error: `${field.label}: опис не довше ${descriptionLimit} символів.`};
        if (detectLanguage(text) === "ru") return {error: `${field.label}: російськомовні тексти не додаються.`};
        entries.push({url, text});
        continue;
      }
      if (typeof item.linkId !== "string" || !/^[A-Za-z0-9_-]{1,120}$/.test(item.linkId)
        || entries.some(entry => entry.linkId === item.linkId)) return {error: "Неправильне значення."};
      const text = cleanLongText(item.text);
      if (!text) return {error: `${field.label}: напишіть текст опису.`};
      if (text.length > descriptionLimit) return {error: `${field.label}: опис не довше ${descriptionLimit} символів.`};
      if (detectLanguage(text) === "ru") return {error: `${field.label}: російськомовні тексти не додаються.`};
      entries.push({linkId: item.linkId, text});
    }
    return {value: entries};
  }
  if (field.kind === "date") {
    if (raw === "") return {value: ""};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {error: "Неправильне значення."};
    const date = clean(raw.date);
    const kind = clean(raw.kind);
    if (!isValidPartialDate(date)) return {error: `${field.label}: дата — рік, рік-місяць або повна дата (2024, 2024-05, 2024-05-17).`};
    if (!field.options?.includes(kind)) return {error: `${field.label}: оберіть, що саме відбулося.`};
    // The catalog keeps https sources of dates only.
    const sourceUrl = pageUrl(raw.sourceUrl);
    if (!sourceUrl.startsWith("https://")) return {error: `${field.label}: потрібне джерело — адреса сторінки з https://.`};
    return {value: {date, kind, sourceUrl}};
  }
  if (typeof raw !== "string") return {error: "Неправильне значення."};
  const value = clean(raw).replace(/\s+/g, " ");
  if (field.kind === "choice" && !field.options?.includes(value)) return {error: `${field.label}: оберіть значення зі списку.`};
  if (field.kind === "text" && !value && !field.optional) return {error: `${field.label}: вкажіть значення.`};
  if (field.kind === "text" && value.length > (field.max ?? 300)) return {error: `${field.label}: не довше ${field.max} символів.`};
  return {value};
}

export const aliasLimits = {name: 100, count: 20};

/**
 * Other names of a developer: new ones, each with the page that shows it (names of people only as they show them
 * themselves), and ones to remove (by name).
 */
function checkAliases(field, raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {error: "Неправильне значення."};
  const {added = [], removed = []} = raw;
  if (!Array.isArray(added) || !Array.isArray(removed) || added.length > aliasLimits.count || removed.length > aliasLimits.count)
    return {error: "Неправильне значення."};
  if (!added.length && !removed.length) return {error: `${field.label}: додайте чи приберіть хоча б одне.`};
  const names = [];
  for (const item of added) {
    const name = clean(item?.name).replace(/\s+/g, " ");
    if (!name || name.length > aliasLimits.name || /https?:|www\.|[<>]/i.test(name)) return {error: `${field.label}: ім'я — до ${aliasLimits.name} символів, без посилань.`};
    const sourceUrl = clean(item?.sourceUrl);
    const issue = blockedUrlIssue(sourceUrl, {allowForum: true});
    if (issue || sourceUrl.length > suggestionLimits.sourceUrl) return {error: `${field.label}: «${name}» — потрібна сторінка, де видно це ім'я (${issue ?? "адреса задовга."})`};
    if (names.some(entry => entry.name.toLowerCase() === name.toLowerCase())) return {error: `${field.label}: «${name}» — двічі.`};
    names.push({name, sourceUrl});
  }
  const gone = [];
  for (const value of removed) {
    const name = clean(value).replace(/\s+/g, " ");
    if (!name || name.length > aliasLimits.name) return {error: "Неправильне значення."};
    gone.push(name);
  }
  return {value: {added: names, removed: gone}};
}

/** New links and links marked as (not) working; each new address within the catalog's link policy. */
function checkLinks(field, raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {error: "Неправильне значення."};
  const {added = [], marked = [], removed = [], relabeled = []} = raw;
  if (!Array.isArray(added) || !Array.isArray(marked) || !Array.isArray(removed) || !Array.isArray(relabeled)) return {error: "Неправильне значення."};
  if (!added.length && !marked.length && !removed.length && !relabeled.length) return {error: `${field.label}: додайте посилання, позначте, підпишіть чи приберіть наявне.`};
  if (added.length > (field.max ?? 5)) return {error: `${field.label}: до ${field.max} нових за раз.`};
  if (marked.length > markedLimit || removed.length > markedLimit) return {error: "Неправильне значення."};
  // «Не працює з …»: for a link of the record, or for a new one that already does not work (it stays as history).
  const inactiveOf = value => {
    const since = clean(value?.since);
    const note = clean(value?.note).replace(/\s+/g, " ");
    if (!isValidPartialDate(since)) return {error: `${field.label}: з якого часу не працює — рік, рік-місяць або повна дата.`};
    if (note.length > suggestionLimits.linkNote) return {error: `${field.label}: примітка — до ${suggestionLimits.linkNote} символів.`};
    return {value: {since, ...(note ? {note} : {})}};
  };
  // A link's own name, to tell apart links of one platform (the developer's Discord server and profile): plain text.
  const labelOf = value => {
    const label = clean(value).replace(/\s+/g, " ");
    if (label.length > linkLabelLimit || /https?:|www\.|[<>]/i.test(label)) return {error: `${field.label}: підпис — до ${linkLabelLimit} символів, без адрес.`};
    return {value: label};
  };
  const links = [];
  for (const item of added) {
    if (!item || typeof item !== "object") return {error: "Неправильне значення."};
    const url = clean(item.url);
    if (url.length > suggestionLimits.sourceUrl) return {error: `${field.label}: адреса задовга.`};
    const issue = blockedUrlIssue(url);
    if (issue) return {error: `${field.label}: ${url || "порожня адреса"} — ${issue}`};
    if (links.some(link => link.url === url)) return {error: `${field.label}: ${url} — уже є серед нових.`};
    const inactive = item.inactive ? inactiveOf(item.inactive) : null;
    if (inactive?.error) return inactive;
    const label = labelOf(item.label);
    if (label.error) return label;
    links.push({url, distribution: item.distribution === true, ...(label.value ? {label: label.value} : {}), ...(inactive ? {inactive: inactive.value} : {})});
  }
  const isId = value => typeof value === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(value);
  const marks = [];
  for (const item of marked) {
    if (!item || typeof item !== "object" || !isId(item.id) || marks.some(mark => mark.id === item.id)) return {error: "Неправильне значення."};
    if (item.inactive === null) { marks.push({id: item.id, inactive: null}); continue; }
    const inactive = inactiveOf(item.inactive);
    if (inactive.error) return inactive;
    marks.push({id: item.id, inactive: inactive.value});
  }
  // A wrong or someone else's link of the record, to remove (one that only stopped working is marked instead).
  const gone = [];
  for (const id of removed) {
    if (!isId(id) || gone.includes(id) || marks.some(mark => mark.id === id)) return {error: "Неправильне значення."};
    gone.push(id);
  }
  // New names of the record's links (not of one removed).
  const names = [];
  for (const item of relabeled) {
    if (!item || typeof item !== "object" || !isId(item.id) || gone.includes(item.id) || names.some(entry => entry.id === item.id)) return {error: "Неправильне значення."};
    const label = labelOf(item.label);
    if (label.error) return label;
    if (!label.value) return {error: `${field.label}: підпис не може бути порожнім.`};
    names.push({id: item.id, label: label.value});
  }
  return {value: {added: links, marked: marks, ...(gone.length ? {removed: gone} : {}), ...(names.length ? {relabeled: names} : {})}};
}

/**
 * Checks a suggestion as sent by the form — the changed fields of one game ({changes: {field: value}}), a source,
 * a comment and a signature — and returns it clean, or `{error}` in Ukrainian for the visitor. Which values differ
 * from the catalog is the form's and the panel's business: the Worker does not know the catalog.
 * @returns {{error: string, suggestion?: undefined} | {suggestion: Record<string, any>, error?: undefined}}
 */
export function checkSuggestion(input) {
  if (!input || typeof input !== "object") return {error: "Порожня пропозиція."};
  if (input.kind === "game") return checkNewGame(input);
  if (input.kind === "news") return checkNews(input);
  if (input.kind === "claim") return checkClaim(input);
  if (input.kind === "dispute") return checkDispute(input);
  if (input.kind === "material") return checkMaterial(input);
  if (input.kind === "new_developer") return checkNewDeveloper(input);
  // A developer's edit: the same rules over the developer's fields.
  const developer = input.kind === "developer";
  const fields = developer ? developerSuggestionFields : suggestionFields;
  const recordKey = developer ? "developerId" : "gameId";
  const subject = clean(input[recordKey]);
  if (!recordId(subject)) return {error: developer ? "Невідомий розробник." : "Невідома гра."};
  const given = input.changes && typeof input.changes === "object" && !Array.isArray(input.changes) ? Object.entries(input.changes) : [];
  if (!given.length) return {error: "Змініть хоча б одне поле."};
  if (given.length > Object.keys(fields).length) return {error: "Забагато полів."};
  const changes = {};
  for (const [key, raw] of given) {
    const checked = checkValue(key, raw, fields);
    if (checked.error) return {error: checked.error};
    changes[key] = checked.value;
  }
  // A description from a new link: the link must be among the ones this suggestion adds.
  const addedUrls = (changes.links?.added ?? []).map(link => link.url);
  if ((changes.sourceDescriptions ?? []).some(entry => entry.url && !addedUrls.includes(entry.url)))
    return {error: `${fields.sourceDescriptions?.label ?? "Описи"}: нове посилання для опису — додайте його в блоці «Посилання».`};
  const sourceUrl = pageUrl(input.sourceUrl);
  if (clean(input.sourceUrl) && !sourceUrl) return {error: "Джерело — адреса сторінки, що починається з https://."};
  const common = commentAndAuthor(input);
  if (common.error) return common;
  return {suggestion: {...(developer ? {kind: "developer"} : {}), [recordKey]: subject, changes, ...(sourceUrl ? {sourceUrl} : {}), ...common.value}};
}

/** The comment (moderator only) and the optional signature (thanks, statistics), shared by every suggestion. */
function commentAndAuthor(input) {
  const comment = cleanLongText(input.comment).slice(0, suggestionLimits.comment + 1);
  if (comment.length > suggestionLimits.comment) return {error: `Коментар — не довше ${suggestionLimits.comment} символів.`};
  const author = clean(input.author).replace(/\s+/g, " ");
  if (author.length > suggestionLimits.author || /https?:|www\.|[<>]/i.test(author))
    return {error: `Підпис — до ${suggestionLimits.author} символів, без посилань.`};
  return {value: {...(comment ? {comment} : {}), ...(author ? {author} : {})}};
}

/**
 * News of a game: a post of a Telegram channel of the game or its developers (https://t.me/<channel>/<number>).
 * The moderator reads it and writes the title and the text in the news editor, so nobody can put words in it.
 */
function checkNews(input) {
  const gameId = clean(input.gameId);
  if (!recordId(gameId)) return {error: "Невідома гра."};
  const post = parseTelegramPost(input.url);
  if (!post) return {error: "Допис — адреса виду https://t.me/канал/123."};
  const common = commentAndAuthor(input);
  if (common.error) return common;
  return {suggestion: {kind: "news", gameId, url: post.url, ...common.value}};
}

/**
 * Claims the catalog collects by itself (languages and the Russian region from Steam, the curator's reviews): not a
 * visitor's to add. The same set as the standards marked verifiedFact in scripts/warning-claims-core.mjs (a test
 * keeps them in step).
 */
export const automaticClaimReasons = ["ru_localization", "uk_localization", "ru_region_available", "ru_region_unavailable",
  "curator_positive", "curator_neutral", "curator_negative"];
export const claimLimits = {description: 500, statement: 300, dispute: 1000};
const reasonId = value => typeof value === "string" && /^[a-z0-9_-]{1,80}$/.test(value);
// «Not later than today» wherever the visitor is: a day ahead of UTC is still today east of it.
const today = () => new Date(Date.now() + 86400000).toISOString().slice(0, 10);

/** The record a claim or a dispute is about: a game or a developer of the catalog. */
function claimSubject(input) {
  const kind = input.subjectKind === "developer" ? "developer" : input.subjectKind === "game" ? "game" : null;
  const id = clean(input.subjectId);
  return kind && recordId(id) ? {subjectKind: kind, subjectId: id} : null;
}

/**
 * A visitor's claim about a game or a developer: a standard claim (or «other», for the moderator to classify), the
 * page that shows it, what exactly it shows and when it was seen. Like every suggestion, the moderator decides.
 */
function checkClaim(input) {
  const subject = claimSubject(input);
  if (!subject) return {error: "Невідомий запис."};
  const reason = clean(input.reason);
  if (!reasonId(reason) || automaticClaimReasons.includes(reason)) return {error: "Оберіть твердження зі списку."};
  const sourceUrl = clean(input.sourceUrl);
  const issue = blockedUrlIssue(sourceUrl, {allowForum: true});
  if (issue || sourceUrl.length > suggestionLimits.sourceUrl) return {error: `Джерело: ${issue ?? "адреса задовга."}`};
  const description = cleanLongText(input.description);
  if (description.length < 10) return {error: "Опишіть, що саме видно в джерелі."};
  if (description.length > claimLimits.description) return {error: `Опис — не довше ${claimLimits.description} символів.`};
  const observedOn = clean(input.observedOn);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(observedOn) || !isValidPartialDate(observedOn) || observedOn > today())
    return {error: "Коли це помічено — дата не пізніше сьогодні."};
  const common = commentAndAuthor(input);
  if (common.error) return common;
  return {suggestion: {kind: "claim", ...subject, reason, sourceUrl, description, observedOn, ...common.value}};
}

/**
 * A visitor's dispute of a claim shown on the page of a game or a developer: which claim, what is wrong with it and,
 * if there is one, a page that shows it. The moderator checks it, then corrects or removes the claim.
 */
function checkDispute(input) {
  const subject = claimSubject(input);
  if (!subject) return {error: "Невідомий запис."};
  const reason = clean(input.reason);
  if (!reasonId(reason)) return {error: "Невідоме твердження."};
  const statement = clean(input.statement).replace(/\s+/g, " ").slice(0, claimLimits.statement);
  const text = cleanLongText(input.text);
  if (text.length < 10) return {error: "Поясніть, що не так із твердженням."};
  if (text.length > claimLimits.dispute) return {error: `Пояснення — не довше ${claimLimits.dispute} символів.`};
  const sourceUrl = clean(input.sourceUrl);
  if (sourceUrl) {
    const issue = blockedUrlIssue(sourceUrl, {allowForum: true});
    if (issue || sourceUrl.length > suggestionLimits.sourceUrl) return {error: `Джерело: ${issue ?? "адреса задовга."}`};
  }
  const common = commentAndAuthor(input);
  if (common.error) return common;
  return {suggestion: {kind: "dispute", ...subject, reason, ...(statement ? {statement} : {}), text, ...(sourceUrl ? {sourceUrl} : {}), ...common.value}};
}

/**
 * A material about a game or a developer by other people (a review, a video, an interview, a guide) or an unofficial
 * resource (a fan wiki, a community): its address only. The moderator reads it and fills in the type and the title
 * in the materials editor. A forum thread may be a resource (without downloads — the moderator checks).
 */
function checkMaterial(input) {
  const subject = claimSubject(input);
  if (!subject) return {error: "Невідомий запис."};
  const url = clean(input.url);
  const issue = blockedUrlIssue(url, {allowForum: true});
  if (issue || url.length > suggestionLimits.sourceUrl) return {error: `Адреса матеріалу: ${issue ?? "задовга."}`};
  const common = commentAndAuthor(input);
  if (common.error) return common;
  return {suggestion: {kind: "material", ...subject, url, ...common.value}};
}

/**
 * A developer the catalog does not have yet: the name, a page of the developer (a store, a profile, a site — a
 * forum profile too) and at least one proof that the developer is from Ukraine. The moderator adds the developer.
 */
function checkNewDeveloper(input) {
  const name = clean(input.name).replace(/\s+/g, " ");
  if (!name || name.length > 300 || /https?:|www\.|[<>]/i.test(name)) return {error: "Назва розробника — до 300 символів, без посилань."};
  const url = clean(input.url);
  const issue = blockedUrlIssue(url, {allowForum: true});
  if (issue || url.length > suggestionLimits.sourceUrl) return {error: `Сторінка розробника: ${issue ?? "адреса задовга."}`};
  const proof = cleanLongText(input.proof);
  if (proof.length < proofLimits.min) return {error: "Додайте підтвердження, що розробник з України: посилання на профіль, допис чи запис в іншій базі."};
  if (proof.length > proofLimits.max) return {error: `Підтвердження — не довше ${proofLimits.max} символів.`};
  const common = commentAndAuthor(input);
  if (common.error) return common;
  return {suggestion: {kind: "new_developer", name, url, proof, ...common.value}};
}

/** How long the proof that the developer is from Ukraine may be: a few links and a line or two about them. */
export const proofLimits = {min: 5, max: 1000};

/**
 * A game the catalog does not have yet: the address of its page (any the catalog's link policy allows — the data of
 * Steam and itch.io pages is then collected by itself) and at least one proof that its developer is from Ukraine
 * (the profile's country, a post, a record in another database). The moderator checks it and adds the game.
 */
function checkNewGame(input) {
  const url = clean(input.url);
  if (url.length > suggestionLimits.sourceUrl) return {error: "Адреса гри задовга."};
  const issue = blockedUrlIssue(url);
  if (issue) return {error: `Адреса гри: ${issue}`};
  const proof = cleanLongText(input.proof);
  if (proof.length < proofLimits.min) return {error: "Додайте підтвердження, що розробник з України: посилання на профіль, допис чи запис в іншій базі."};
  if (proof.length > proofLimits.max) return {error: `Підтвердження — не довше ${proofLimits.max} символів.`};
  const common = commentAndAuthor(input);
  if (common.error) return common;
  return {suggestion: {kind: "game", url, proof, ...common.value}};
}

/** A short public number of a suggestion: what the visitor sees and finds on the «Правки» page. */
export function suggestionNumber(random = crypto.getRandomValues(new Uint8Array(8))) {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  return [...random].map(byte => alphabet[byte % alphabet.length]).join("");
}
