// Visitors' suggestions into the local review queue. The local panel runs this by itself when it shows the queue
// (at most once a minute), so the moderator only reviews; `npm run suggestions:pull` does the same by hand.
// Each suggestion becomes an edit of the game, like one from the editor (origin «community», with the author's
// signature if given, comment and number); one that would change nothing goes to the queue as a message. Taken suggestions
// are marked so in the Worker's database and are not taken again; the moderator's decisions are told to it too, so
// the public «Правки» page shows what became of each suggestion.
// Needs in .env: SUGGESTIONS_URL (the site's address) and SUGGESTIONS_TOKEN (the same secret as in the Worker).
import {readFile, rename, rm, writeFile, mkdir} from "node:fs/promises";
import {dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {makeCatalogEdit, queueImportedEdits} from "./catalog-edits.mjs";
import {createHash} from "node:crypto";
import {addressKey, steamAppOfUrl} from "./link-policy.mjs";
import {DATE_TYPES} from "./game-dates.mjs";
import {steamAppIdFromLinks} from "./steam-cover-lib.mjs";
import {inactiveSinceText, isActiveLink} from "./link-status.mjs";
import {sourceChoices} from "./source-descriptions.mjs";
import {detectLanguage} from "./language-detect.js";
import {allowedChannels} from "./telegram-news.mjs";
import {telegramChannelOf} from "./telegram-links.mjs";
import {linkRoles, platformFromUrl, platformName} from "../src/lib/platforms.ts";
import {developerSuggestionFields, suggestionFields} from "../worker/suggestions.js";
import {engineName, splitEngine} from "./engines.mjs";
import {explanationLimit} from "./decision-explanation.mjs";

const at = path => fileURLToPath(new URL(`../${path}`, import.meta.url));
export const inboxPath = "data/inbox/community-submissions.json";

/** The suggestion's settings from .env; null when the feature is not set up on this computer. */
export function suggestionSettings(env = process.env) {
  const base = String(env.SUGGESTIONS_URL ?? "").trim().replace(/\/+$/, "");
  const token = String(env.SUGGESTIONS_TOKEN ?? "").trim();
  if (!base || !token) return null;
  if (!/^https:\/\/[^/\s]+$/.test(base)) throw new Error("SUGGESTIONS_URL — адреса сайту, як-от https://khtyva-ihroteka.saik0.workers.dev");
  return {base, token};
}

/** The suggested values ({field: value}); an early suggestion of one field ({field, value}) reads the same. */
export const suggestedChanges = suggestion => suggestion.changes ?? (suggestion.field ? {[suggestion.field]: suggestion.value ?? ""} : {});

/** Two addresses of the same page (scripts/link-policy.mjs: case of the host, «www.», a final slash). */
const sameAddress = (a, b) => addressKey(a) === addressKey(b);

/**
 * The game's links with a visitor's suggestion in place: new links (platform from the address, an address the game
 * already has is skipped) and links marked as (not) working. A new link's ID follows from the suggestion and the
 * address, so taking the same suggestion twice gives the same edit.
 */
function withLinks(links, {added = [], marked = [], removed = [], relabeled = []}, suggestionId, kind = "game") {
  // A wrong link the visitor asks to remove goes (only one the site shows); the rest may be marked and renamed.
  const next = links.filter(link => !(link.public && removed.includes(link.id))).map(link => {
    // Only links the site shows can be changed: a hidden one is not the visitor's to see.
    if (!link.public) return link;
    const label = relabeled.find(item => item.id === link.id)?.label;
    const named = label ? {...link, label} : link;
    const mark = marked.find(item => item.id === link.id);
    if (!mark) return named;
    const {inactive, ...rest} = named;
    return mark.inactive ? {...rest, inactive: mark.inactive} : rest;
  });
  for (const {url, distribution, inactive, label} of added) {
    if (next.some(link => sameAddress(link.url, url))) continue;
    const hash = createHash("sha256").update(`${suggestionId}:${url}`).digest("hex");
    const platform = platformFromUrl(url) ?? "website";
    next.push({id: `link-${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`,
      platform, label: label || platformName(platform), url, roles: linkRoles(platform, kind === "game" ? distribution : undefined), public: true,
      ...(inactive ? {inactive} : {})});
  }
  return next;
}

/**
 * The game's descriptions from sources with a visitor's texts in place. Only a public, working link of the game or
 * its developers may be the source, never the game's own Steam page (synced); an itch.io page only gets a corrected
 * text, a new one comes from its sync. The language is detected; a Russian text is not taken.
 */
function withDescriptions(game, entries, developers, observedOn, kind = "game") {
  const choices = sourceChoices(game, kind, developers);
  const next = [...(game.sourceDescriptions ?? [])];
  for (const entry of entries) {
    // A description of a link this suggestion adds names it by its address: the link is in place by now.
    const linkId = entry.linkId ?? (game.links ?? []).find(link => sameAddress(link.url, entry.url))?.id;
    const {text} = entry;
    if (!linkId) continue;
    const link = choices.find(choice => choice.link.id === linkId)?.link;
    if (!link?.public || !isActiveLink(link)) continue;
    const index = next.findIndex(item => item.linkId === linkId);
    // A game's itch.io description comes from its sync; a developer's descriptions are not collected by themselves.
    if (index < 0 && kind === "game" && link.platform === "itch") continue;
    const language = detectLanguage(text) || next[index]?.language || "other";
    if (language === "ru") continue;
    const stored = {linkId, language, text, observedOn: next[index]?.observedOn ?? observedOn};
    if (index < 0) next.push(stored); else next[index] = stored;
  }
  const order = choices.map(choice => choice.link.id);
  return next.sort((a, b) => order.indexOf(a.linkId) - order.indexOf(b.linkId));
}

/**
 * What still cites the links a suggestion removes goes with them: their descriptions from the source and, for a
 * game, their regional availability (the moderator sees both in the edit).
 */
function dropCited(record, before) {
  const left = new Set((record.links ?? []).map(link => link.id));
  const gone = new Set((before ?? []).map(link => link.id).filter(id => !left.has(id)));
  if (!gone.size) return;
  if (record.sourceDescriptions) {
    record.sourceDescriptions = record.sourceDescriptions.filter(entry => !gone.has(entry.linkId));
    if (!record.sourceDescriptions.length) delete record.sourceDescriptions;
  }
  if (Array.isArray(record.regionalAvailability)) record.regionalAvailability = record.regionalAvailability.filter(entry => !gone.has(entry.linkId));
}

/** The suggested fields, links first: a description may cite a link the same suggestion adds. */
const linksFirst = changes => Object.entries(changes).sort(([a], [b]) => Number(b === "links") - Number(a === "links"));

/** The game with the suggested values in place (the fields of the game itself; its catalog description is apart). */
function withSuggestion(game, changes, {games = [], developers = [], suggestionId = "", observedOn} = {}) {
  const next = structuredClone(game);
  for (const [key, value] of linksFirst(changes)) {
    const spec = suggestionFields[key];
    if (!spec || spec.edit) continue;
    const [section, part] = spec.field.split(".");
    if (section === "localization") next.localization = {...next.localization, [part]: value};
    else if (section === "dates") {
      const dates = {...next.dates};
      if (value) dates[part] = value; else delete dates[part];
      if (Object.keys(dates).length) next.dates = dates; else delete next.dates;
      // A full release sets the year of the game, as in the editor.
      if (part === "releaseMilestone" && value?.kind === "full_release") next.year = Number(value.date.slice(0, 4));
    }
    else if (spec.field === "sourceDescriptions") {
      next.sourceDescriptions = withDescriptions(next, value, developers, observedOn);
      if (!next.sourceDescriptions.length) delete next.sourceDescriptions;
    }
    else if (spec.field === "links") {
      const before = next.links;
      next.links = withLinks(next.links ?? [], value, suggestionId);
      dropCited(next, before);
      // As in the editor: a game without a Steam AppID takes it from its new Steam page.
      if (next.steam?.appId == null) {
        const appId = steamAppIdFromLinks(next.links, games, next.id);
        if (appId) next.steam = {...next.steam, appId, listingStatus: "unknown"};
      }
    }
    else if (spec.field === "adultContent") next.adultContent = {level: value};
    // «Unreal Engine 4.27» is the engine and its version; a version suggested apart wins.
    else if (spec.field === "engine") {
      const split = splitEngine(value, Object.hasOwn(changes, "engineVersion") ? changes.engineVersion : "");
      // The game's version stays with its engine, not with another one.
      const kept = engineName(split.engine) === engineName(game.engine) && !Object.hasOwn(changes, "engineVersion") ? game.engineVersion : undefined;
      next.engine = split.engine;
      const version = split.version ?? kept;
      if (next.engine && version) next.engineVersion = version; else delete next.engineVersion;
    }
    else if (spec.field === "engineVersion") {
      if (value && next.engine) next.engineVersion = value; else delete next.engineVersion;
    }
    else if (spec.field === "titleTranslation") { if (value) next.titleTranslation = value; else delete next.titleTranslation; }
    else next[spec.field] = value;
  }
  return next;
}

/** A suggested value in words, for the moderator's message. */
function describe(key, value, developers) {
  if (Array.isArray(value)) return value.map(id => developers?.find(item => item.id === id)?.name ?? `${id} (немає в каталозі)`).join(", ");
  if (key === "aliases" && value && typeof value === "object") return [
    ...(value.added ?? []).map(alias => `+ ${alias.name} (${alias.sourceUrl})`), ...(value.removed ?? []).map(name => `− ${name}`),
  ].join("; ");
  if (key === "sourceDescriptions" && Array.isArray(value)) return value.map(entry => `${entry.linkId ?? entry.url}: ${entry.text.slice(0, 200)}${entry.text.length > 200 ? "…" : ""}`).join("; ");
  if (key === "catalogDescription" || key === "about") return `${value.slice(0, 200)}${value.length > 200 ? "…" : ""}`;
  if (key === "links" && value && typeof value === "object") return [
    ...(value.added ?? []).map(link => `+ ${link.url}${link.distribution ? " (тут можна отримати гру)" : ""}${link.inactive ? ` (не працює ${inactiveSinceText(link.inactive.since)})` : ""}`),
    ...(value.removed ?? []).map(id => `− ${id}`),
    ...(value.relabeled ?? []).map(item => `${item.id}: підпис «${item.label}»`),
    ...(value.marked ?? []).map(mark => `${mark.id}: ${mark.inactive ? `не працює ${inactiveSinceText(mark.inactive.since)}${mark.inactive.note ? `, ${mark.inactive.note}` : ""}` : "знову працює"}`),
  ].join("; ");
  if (value && typeof value === "object") return `${value.date}, ${DATE_TYPES[key]?.[value.kind] ?? value.kind} — ${value.sourceUrl}`;
  return value || "(порожньо)";
}

/**
 * A suggestion as the edits of the review queue ({edits, edit} — `edit` is the first): one of the game with every
 * changed field and, apart, one of its catalog description, both with the suggestion's number; or a message when it
 * names no known game or developer, or changes nothing ({message}).
 */
/** The developer with the suggested values in place. */
function withDeveloperSuggestion(developer, changes, {suggestionId, observedOn}) {
  const next = structuredClone(developer);
  for (const [key, value] of linksFirst(changes)) {
    const spec = developerSuggestionFields[key];
    if (!spec) continue;
    if (spec.field === "links") {
      const before = next.links;
      next.links = withLinks(next.links ?? [], value, suggestionId, "developer");
      dropCited(next, before);
    }
    else if (spec.field === "profile") next.profile = {...next.profile, about: value};
    else if (spec.field === "aliases") {
      // Other names: the removed ones go (by name), new ones come with the page that shows them.
      const removed = new Set(value.removed.map(name => name.toLowerCase()));
      const aliases = (next.aliases ?? []).filter(alias => !removed.has(alias.name.toLowerCase()));
      for (const {name, sourceUrl} of value.added)
        if (!aliases.some(alias => alias.name.toLowerCase() === name.toLowerCase())) aliases.push({name, platform: platformFromUrl(sourceUrl) ?? "website", sourceUrl});
      next.aliases = aliases;
    }
    else if (spec.field === "sourceDescriptions") {
      next.sourceDescriptions = withDescriptions(next, value, [], observedOn, "developer");
      if (!next.sourceDescriptions.length) delete next.sourceDescriptions;
    }
    else next[spec.field] = value;
  }
  return next;
}

/** A visitor's edit of a developer: one edit of the queue ({edits, edit}), or a message ({message}). */
function developerToQueue(suggestion, developers) {
  const developer = developers?.find(item => item.id === suggestion.developerId);
  const changes = suggestion.changes ?? {};
  const observedOn = String(suggestion.createdAt ?? "").slice(0, 10) || new Date().toISOString().slice(0, 10);
  const edit = developer ? makeCatalogEdit({
    id: `community:${suggestion.id}`, origin: "community", kind: "developer", recordId: developer.id, before: developer,
    after: withDeveloperSuggestion(developer, changes, {suggestionId: suggestion.id, observedOn}),
    title: developer.name, observedAt: suggestion.createdAt,
  }) : null;
  if (edit) {
    const made = {...edit, ...(suggestion.author ? {author: suggestion.author} : {}), ref: suggestion.id,
      ...(suggestion.comment ? {comment: suggestion.comment} : {})};
    return {edits: [made], edit: made};
  }
  const listed = Object.entries(changes).map(([key, value]) => `${developerSuggestionFields[key]?.label ?? key}: ${describe(key, value, developers)}`);
  return {message: {
    id: suggestion.id, type: "developer_update", developerId: developer?.id ?? null,
    title: `${developer?.name ?? suggestion.developerId}: пропозиція відвідувача`,
    message: [`Підпис: ${suggestion.author || "—"}`, ...listed, developer ? "У каталозі вже так — змін немає." : "Розробника не знайдено в каталозі.",
      suggestion.comment].filter(Boolean).join("\n"),
    sourceUrls: [], submittedAt: suggestion.createdAt,
  }};
}

export function suggestionToQueue(suggestion, games, developers, descriptions = {}, options = {}) {
  if (suggestion.kind === "game") return newGameMessage(suggestion, games);
  if (suggestion.kind === "developer") return developerToQueue(suggestion, developers);
  if (suggestion.kind === "news") return newsMessage(suggestion, games, developers, options);
  if (suggestion.kind === "claim" || suggestion.kind === "dispute") return claimMessage(suggestion, games, developers, options);
  if (suggestion.kind === "material") return materialMessage(suggestion, games, developers, options);
  if (suggestion.kind === "new_developer") return newDeveloperMessage(suggestion, developers ?? []);
  const game = games.find(item => item.id === suggestion.gameId);
  const title = game ? game.title || game.originalTitle || game.id : suggestion.gameId;
  const changes = suggestedChanges(suggestion);
  // Developers come from the form's list; one the catalog no longer has makes the suggestion a message.
  const unknown = developers ? (changes.developerIds ?? []).filter(id => !developers.some(item => item.id === id)) : [];
  const edits = [];
  if (game && !unknown.length) {
    const observedOn = String(suggestion.createdAt ?? "").slice(0, 10) || new Date().toISOString().slice(0, 10);
    edits.push(makeCatalogEdit({
      id: `community:${suggestion.id}`, origin: "community", kind: "game", recordId: game.id, before: game,
      after: withSuggestion(game, changes, {games, developers: developers ?? [], suggestionId: suggestion.id, observedOn}),
      title, sourceUrl: suggestion.sourceUrl, observedAt: suggestion.createdAt,
    }));
    if (typeof changes.catalogDescription === "string") {
      const current = Object.hasOwn(descriptions, game.id) ? descriptions[game.id] : game.description?.trim() ?? "";
      edits.push(makeCatalogEdit({
        id: `community:${suggestion.id}:description`, origin: "community", kind: "description", recordId: game.id,
        before: {text: current}, after: {text: changes.catalogDescription}, title, observedAt: suggestion.createdAt,
      }));
    }
  }
  const made = edits.filter(Boolean).map(edit => ({...edit, ...(suggestion.author ? {author: suggestion.author} : {}), ref: suggestion.id,
    ...(suggestion.comment ? {comment: suggestion.comment} : {})}));
  if (made.length) return {edits: made, edit: made[0]};
  const listed = Object.entries(changes).map(([key, value]) => `${suggestionFields[key]?.label ?? key}: ${describe(key, value, developers)}`);
  const why = !game ? "Гру не знайдено в каталозі." : unknown.length ? "Розробника немає в каталозі." : "У каталозі вже так — змін немає.";
  return {message: {
    id: suggestion.id, type: "correction", gameId: game ? game.id : null, title: `${title}: пропозиція відвідувача`,
    message: [`Підпис: ${suggestion.author || "—"}`, ...listed, why, suggestion.comment].filter(Boolean).join("\n"),
    sourceUrls: suggestion.sourceUrl ? [suggestion.sourceUrl] : [], submittedAt: suggestion.createdAt,
  }};
}

/**
 * A visitor's news of a game as a message of the queue (type news): the post, and whether its channel is among the
 * game's (and its developers', credited people's) channels and whether the catalog has the post already. The panel
 * opens it in the news editor, where the moderator writes the title and the text.
 */
function newsMessage(suggestion, games, developers, {participation, news = []}) {
  const game = games.find(item => item.id === suggestion.gameId);
  const channel = telegramChannelOf(suggestion.url);
  const allowed = game ? allowedChannels(game, developers ?? [], participation ?? {memberships: [], credits: []}).has(channel) : false;
  const known = news.some(item => item.url === suggestion.url);
  return {message: {
    id: suggestion.id, type: "news", gameId: game?.id ?? null,
    title: `${game ? game.title || game.originalTitle : suggestion.gameId}: новина від відвідувача`,
    message: [
      ...(known ? ["Цей допис уже є серед новин гри."] : []),
      ...(game && !allowed ? ["Канал не серед посилань гри, її розробників чи людей з внеском — спершу додай його або відхили."] : []),
      ...(!game ? ["Гру не знайдено в каталозі."] : []),
      `Допис: ${suggestion.url}`, `Підпис: ${suggestion.author || "—"}`, suggestion.comment,
    ].filter(Boolean).join("\n"),
    sourceUrls: [suggestion.url], submittedAt: suggestion.createdAt,
  }};
}

/**
 * A visitor's claim or dispute as a message of the queue (type claim / claim_dispute), with a link to the claims
 * editor: for a claim, the editor with the record, the claim, its source, text and date filled in; for a dispute,
 * the claims of the record. A critical claim says so at the top.
 */
function claimMessage(suggestion, games, developers, {standards = []}) {
  const record = suggestion.subjectKind === "developer"
    ? developers?.find(item => item.id === suggestion.subjectId) : games.find(item => item.id === suggestion.subjectId);
  const name = record ? record.name ?? (record.title || record.originalTitle) : suggestion.subjectId;
  const standard = standards.find(item => item.id === suggestion.reason);
  const label = suggestion.reason === "other" ? "Інше (тип — на розсуд модератора)" : standard?.label ?? suggestion.reason;
  const target = `${suggestion.subjectKind}:${suggestion.subjectId}`;
  const claim = suggestion.kind === "claim";
  const editor = claim
    ? `/warning-claims?${new URLSearchParams({target, ...(suggestion.reason !== "other" ? {reason: suggestion.reason} : {}),
      sourceUrl: suggestion.sourceUrl, description: suggestion.description, observedOn: suggestion.observedOn})}`
    : `/warning-claims?${new URLSearchParams({target})}`;
  return {message: {
    id: suggestion.id, type: claim ? "claim" : "claim_dispute",
    ...(suggestion.subjectKind === "developer" ? {developerId: record?.id ?? null} : {gameId: record?.id ?? null}),
    title: `${name}: ${claim ? "твердження" : "оскарження твердження"} від відвідувача`,
    message: [
      ...(!record ? ["Запису не знайдено в каталозі."] : []),
      ...(claim && standard?.assessment === "critical" ? ["Критичне твердження — перевір джерело особливо уважно."] : []),
      claim ? `Твердження: ${label}` : `Оскаржене твердження: ${suggestion.statement || label}`,
      claim ? `Що видно в джерелі: ${suggestion.description}` : `Що не так: ${suggestion.text}`,
      ...(claim ? [`Помічено: ${suggestion.observedOn}`] : []),
      `Підпис: ${suggestion.author || "—"}`, suggestion.comment,
    ].filter(Boolean).join("\n"),
    sourceUrls: suggestion.sourceUrl ? [suggestion.sourceUrl] : [], submittedAt: suggestion.createdAt,
    editor,
  }};
}

/**
 * A visitor's material as a message of the queue (type material), with a link to the materials editor with the
 * record and the address filled in; one the catalog already has, or one of the record's own links, is said so.
 */
function materialMessage(suggestion, games, developers, {materials = []}) {
  const record = suggestion.subjectKind === "developer"
    ? developers?.find(item => item.id === suggestion.subjectId) : games.find(item => item.id === suggestion.subjectId);
  const name = record ? record.name ?? (record.title || record.originalTitle) : suggestion.subjectId;
  const subject = `${suggestion.subjectKind}:${suggestion.subjectId}`;
  const known = materials.some(item => sameAddress(item.url, suggestion.url));
  const own = (record?.links ?? []).some(link => sameAddress(link.url, suggestion.url));
  return {message: {
    id: suggestion.id, type: "material",
    ...(suggestion.subjectKind === "developer" ? {developerId: record?.id ?? null} : {gameId: record?.id ?? null}),
    title: `${name}: матеріал від відвідувача`,
    message: [
      ...(!record ? ["Запису не знайдено в каталозі."] : []),
      ...(known ? ["Цей матеріал уже є в каталозі."] : []),
      ...(own ? ["Це посилання самого запису, а не матеріал про нього."] : []),
      `Адреса: ${suggestion.url}`, `Підпис: ${suggestion.author || "—"}`, suggestion.comment,
    ].filter(Boolean).join("\n"),
    sourceUrls: [suggestion.url], submittedAt: suggestion.createdAt,
    editor: `/materials-editor?${new URLSearchParams({subject, url: suggestion.url})}`,
  }};
}

/** The catalog's developer with this page, name or alias; null when none. */
export function knownDeveloperOf({name, url}, developers) {
  const same = value => String(value ?? "").trim().toLocaleLowerCase("uk") === String(name ?? "").trim().toLocaleLowerCase("uk");
  return developers.find(developer => (developer.links ?? []).some(link => sameAddress(link.url, url))
    || same(developer.name) || (developer.aliases ?? []).some(alias => same(alias.name))) ?? null;
}

/**
 * A visitor's new developer as a message of the queue (type new_developer): the name, the page, the proof that the
 * developer is from Ukraine; the panel offers to create the developer with this name and link. A developer the
 * catalog already has is said so at the top.
 */
function newDeveloperMessage(suggestion, developers) {
  const known = knownDeveloperOf(suggestion, developers);
  return {message: {
    id: suggestion.id, type: "new_developer", developerId: known?.id ?? null,
    title: `Новий розробник (${suggestion.name}): пропозиція відвідувача`,
    message: [
      ...(known ? [`Цей розробник уже є в каталозі: ${known.name}.`] : []),
      `Назва: ${suggestion.name}`, `Сторінка: ${suggestion.url}`, `Підтвердження, що розробник з України: ${suggestion.proof}`,
      `Підпис: ${suggestion.author || "—"}`, suggestion.comment,
    ].filter(Boolean).join("\n"),
    sourceUrls: [suggestion.url], submittedAt: suggestion.createdAt,
    ...(known ? {} : {editor: `/developer-editor/new?${new URLSearchParams({name: suggestion.name, link: suggestion.url})}`}),
  }};
}

/** The catalog's game that already has this page (by address, or by the Steam AppID in it); null when none. */
export function knownGameOf(url, games) {
  const appId = steamAppOfUrl(url);
  return games.find(game => (appId && String(game.steam?.appId ?? "") === appId)
    || (game.links ?? []).some(link => sameAddress(link.url, url))) ?? null;
}

/**
 * A visitor's new game as a message of the queue (type new_game): the address, the proof that the developer is from
 * Ukraine, the signature and the comment; the panel offers to create the game with this link. A game the catalog
 * already has is said so at the top.
 */
function newGameMessage(suggestion, games) {
  const platform = platformName(platformFromUrl(suggestion.url) ?? "website");
  const known = knownGameOf(suggestion.url, games);
  return {message: {
    id: suggestion.id, type: "new_game", gameId: known?.id ?? null, title: `Нова гра (${platform}): пропозиція відвідувача`,
    message: [
      ...(known ? [`Ця гра вже є в каталозі: ${known.title || known.originalTitle}.`] : []),
      `Адреса: ${suggestion.url}`, `Підтвердження, що розробник з України: ${suggestion.proof}`,
      `Підпис: ${suggestion.author || "—"}`, suggestion.comment,
    ].filter(Boolean).join("\n"),
    sourceUrls: [suggestion.url], submittedAt: suggestion.createdAt,
  }};
}

/** Adds messages to the queue's inbox; one already there (by ID) is kept as it is. */
export async function addToInbox(messages, path) {
  if (!messages.length) return;
  const current = await readFile(path, "utf8").then(JSON.parse, error => error.code === "ENOENT" ? [] : Promise.reject(error));
  const known = new Set(current.map(item => item.id));
  const next = [...current, ...messages.filter(item => !known.has(item.id))];
  await mkdir(dirname(path), {recursive: true});
  const tmp = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(next, null, 2) + "\n", {flag: "wx"});
    await rename(tmp, path);
  } finally { await rm(tmp, {force: true}); }
}

/**
 * Takes the new suggestions into the queue and marks them taken in the Worker. Edits are queued before marking:
 * a failure in between at worst takes a suggestion twice (the queue keeps one per number), never loses it.
 */
export async function syncSuggestions({settings, fetcher = fetch, games, developers, descriptions, queue = queueImportedEdits, inbox = at(inboxPath)}) {
  const headers = {authorization: `Bearer ${settings.token}`};
  const response = await fetcher(`${settings.base}/api/suggestions`, {headers, signal: AbortSignal.timeout(15000)});
  if (!response.ok) throw new Error(`Пропозиції відвідувачів: сайт відповів HTTP ${response.status}${response.status === 401 ? " (перевір SUGGESTIONS_TOKEN)" : ""}.`);
  const {suggestions = []} = await response.json();
  if (!suggestions.length) return {taken: 0, edits: 0, messages: 0};
  const catalog = games ?? JSON.parse(await readFile(at("src/data/games.json"), "utf8"));
  const people = developers ?? JSON.parse(await readFile(at("src/data/developers.json"), "utf8"));
  const texts = descriptions ?? JSON.parse(await readFile(at("src/data/game-descriptions.json"), "utf8"));
  // For news: whose channels a game may cite, and the posts the catalog has already.
  const context = {
    participation: JSON.parse(await readFile(at("src/data/participation.json"), "utf8")),
    news: JSON.parse(await readFile(at("src/data/game-news-manual.json"), "utf8")),
    standards: JSON.parse(await readFile(at("src/data/warning-standards.json"), "utf8")),
    materials: JSON.parse(await readFile(at("src/data/game-materials.json"), "utf8")),
  };
  const edits = new Map();
  const messages = [];
  for (const suggestion of suggestions) {
    const item = suggestionToQueue(suggestion, catalog, people, texts, context);
    if (item.edits) for (const edit of item.edits) edits.set(edit.id, edit);
    else messages.push(item.message);
  }
  if (edits.size) await queue(edits);
  await addToInbox(messages, inbox);
  const taken = await fetcher(`${settings.base}/api/suggestions/taken`, {
    method: "POST", headers: {...headers, "content-type": "application/json"},
    body: JSON.stringify({ids: suggestions.map(item => item.id)}), signal: AbortSignal.timeout(15000),
  });
  if (!taken.ok) throw new Error(`Пропозиції відвідувачів: не вдалося позначити взятими (HTTP ${taken.status}).`);
  return {taken: suggestions.length, edits: edits.size, messages: messages.length};
}

export const reportedPath = "data/inbox/reported-suggestions.json";

/**
 * The moderator's decisions on visitors' suggestions, by number: from the queue's edits (catalog-edits.json) and
 * from the messages (queue-decisions.json). Only what was accepted or rejected.
 */
export function suggestionDecisions(editsStore, queueDecisions) {
  const decided = {};
  // A suggestion may be two edits (the game and its description): decided once both are; accepted if either is.
  const verdicts = {};
  for (const {edit, decision} of Object.values(editsStore?.entries ?? {})) {
    if (edit?.origin === "community" && /^[0-9A-Z]{8}$/.test(edit.ref ?? "")) (verdicts[edit.ref] ??= []).push(decision?.verdict);
  }
  for (const [ref, list] of Object.entries(verdicts)) {
    if (list.every(verdict => ["accepted", "rejected"].includes(verdict))) decided[ref] = list.includes("accepted") ? "accepted" : "rejected";
  }
  for (const [id, decision] of Object.entries(queueDecisions?.decisions ?? {})) {
    const ref = /^community:([0-9A-Z]{8})$/.exec(id)?.[1];
    if (ref && ["accepted", "rejected"].includes(decision?.verdict)) decided[ref] = decision.verdict;
  }
  return decided;
}

/**
 * The moderator's public explanations of decided suggestions, by number («Пояснення для сайту» in the panel): why a
 * suggestion was changed or rejected. A suggestion of two edits may have two; the note for the moderator is not here.
 */
export function suggestionReasons(editsStore, queueDecisions) {
  const reasons = {};
  const add = (ref, decision) => {
    if (ref && ["accepted", "rejected"].includes(decision?.verdict) && decision.explanation) (reasons[ref] ??= new Set()).add(decision.explanation);
  };
  for (const {edit, decision} of Object.values(editsStore?.entries ?? {})) {
    if (edit?.origin === "community" && /^[0-9A-Z]{8}$/.test(edit.ref ?? "")) add(edit.ref, decision);
  }
  for (const [id, decision] of Object.entries(queueDecisions?.decisions ?? {})) add(/^community:([0-9A-Z]{8})$/.exec(id)?.[1], decision);
  return Object.fromEntries(Object.entries(reasons).map(([ref, texts]) => [ref, [...texts].join("\n").slice(0, explanationLimit)]));
}

/** What the Worker was told of a suggestion: its status and the explanation ("" for none). Older records keep a status. */
const toldOf = value => typeof value === "string" ? {status: value, reason: ""} : {status: value?.status ?? "taken", reason: value?.reason ?? ""};

/**
 * Tells the Worker the decisions it does not know yet, with their public explanations, so the public «Правки» page
 * shows what became of each suggestion and why. What was told is remembered in data/inbox/reported-suggestions.json
 * (not in git); an explanation only once the Worker says it keeps them.
 */
export async function reportDecisions({settings, fetcher = fetch, read = path => readFile(at(path), "utf8"), reported = at(reportedPath)}) {
  const json = path => read(path).then(JSON.parse, error => error.code === "ENOENT" ? null : Promise.reject(error));
  const decided = suggestionDecisions(await json("data/review/catalog-edits.json"), await json("data/review/queue-decisions.json"));
  const reasons = suggestionReasons(await json("data/review/catalog-edits.json"), await json("data/review/queue-decisions.json"));
  const known = await readFile(reported, "utf8").then(JSON.parse, error => error.code === "ENOENT" ? {} : Promise.reject(error));
  const wanted = Object.fromEntries(Object.entries(decided).map(([id, status]) => [id, {status, reason: reasons[id] ?? ""}]));
  // A decision reset in the panel turns the suggestion back to «на перевірці» ("taken"), without an explanation.
  for (const id of Object.keys(known)) if (!wanted[id] && toldOf(known[id]).status !== "taken") wanted[id] = {status: "taken", reason: ""};
  const fresh = Object.entries(wanted).filter(([id, state]) => {
    const told = toldOf(known[id] ?? "taken");
    return told.status !== state.status || told.reason !== state.reason;
  }).slice(0, 500);
  if (!fresh.length) return 0;
  const response = await fetcher(`${settings.base}/api/suggestions/decided`, {
    method: "POST", headers: {authorization: `Bearer ${settings.token}`, "content-type": "application/json"},
    body: JSON.stringify({decisions: fresh.map(([id, {status, reason}]) => ({id, status, ...(reason ? {reason} : {})}))}),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Пропозиції відвідувачів: не вдалося передати рішення (HTTP ${response.status}).`);
  // A Worker older than the explanations takes the status alone: the explanation is told again once it keeps them.
  const keepsReasons = (await response.json().catch(() => null))?.reasons === true;
  const next = {...known, ...Object.fromEntries(fresh.map(([id, {status, reason}]) => [id, reason && keepsReasons ? {status, reason} : status]))};
  await mkdir(dirname(reported), {recursive: true});
  const tmp = `${reported}.${process.pid}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(next, null, 2) + "\n", {flag: "wx"});
    await rename(tmp, reported);
  } finally { await rm(tmp, {force: true}); }
  return fresh.length;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try { process.loadEnvFile(at(".env")); } catch (error) { if (error.code !== "ENOENT") throw error; }
  const settings = suggestionSettings();
  if (!settings) {
    console.error("У .env бракує SUGGESTIONS_URL і SUGGESTIONS_TOKEN (README, «Пропозиції відвідувачів»).");
    process.exit(1);
  }
  const result = await syncSuggestions({settings});
  const decided = await reportDecisions({settings});
  console.log(`Нових пропозицій: ${result.taken} (правок у черзі: ${result.edits}, повідомлень: ${result.messages}). Передано рішень: ${decided}.`);
}
