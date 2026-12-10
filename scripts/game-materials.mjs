// Materials about a game by other people: videos (YouTube with a preview) and articles. Not the developers' own
// resources (those are the game's links) and not their news. Added by hand in the local panel: the address is
// pasted, its title, author and date are read from the page, the editor checks them and picks the type.
// Kept in src/data/game-materials.json.
import {parse} from "parse5";
import {z} from "zod";

export const materialsPath = "src/data/game-materials.json";
export const materialKinds = {video: "Відео", article: "Стаття", resource: "Ресурс"};
// «Трейлер» also covers teasers and gameplay showcases: promotional videos of the game.
export const materialTypes = {review: "Огляд", trailer: "Трейлер", interview: "Інтерв'ю", guide: "Гайд", letsplay: "Проходження", news: "Новина", other: "Інше"};
/**
 * Unofficial resources of a game: places that gather what is known about it or its community (a fan wiki, a fan
 * community, a fan-art thread). Not publications: no date is needed, and they are never the developers' own (those
 * are the game's links).
 */
export const resourceTypes = {wiki: "Вікі", community: "Спільнота", fanart: "Фанарт", mods: "Моди", database: "База даних", other: "Інше"};
/** The types a kind may have. */
export const typesOfKind = kind => kind === "resource" ? resourceTypes : materialTypes;
export const materialLanguages = {uk: "Українська", en: "Англійська", other: "Інша"};
export const materialNoteLimit = 240;

const youTubeHosts = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"]);
/** The video id of a YouTube address (watch, youtu.be, shorts, live, embed); null for anything else. */
export function youTubeId(value) {
  const url = URL.parse(String(value ?? "").trim());
  if (!url || !["https:", "http:"].includes(url.protocol) || !youTubeHosts.has(url.hostname)) return null;
  const id = url.hostname === "youtu.be" ? url.pathname.slice(1)
    : url.pathname === "/watch" ? url.searchParams.get("v")
    : /^\/(?:shorts|live|embed)\/([^/]+)/.exec(url.pathname)?.[1];
  return /^[\w-]{11}$/.test(id ?? "") ? id : null;
}
export const youTubeThumbnail = id => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

/** Hosts a material may not come from: file hosts, piracy and forum threads with downloads, Russian domains. */
const blockedHosts = ["mega.nz", "mega.io", "mediafire.com", "drive.google.com", "docs.google.com", "dropbox.com", "1fichier.com",
  "gofile.io", "pixeldrain.com", "workupload.com", "uploadhaven.com", "anonfiles.com", "krakenfiles.com", "nopy.to",
  "lewdzone.com", "rutracker.org", "thepiratebay.org", "1337x.to", "nyaa.si"];
// Game threads there carry downloads. An unofficial resource may be a thread without them (fan art, discussion):
// the editor checks that.
const forumWithDownloads = "f95zone.to";
/** Why an address cannot be a material of the kind; null when it can. */
export function materialUrlIssue(value, kind = "article") {
  const url = URL.parse(String(value ?? "").trim());
  if (!url || url.protocol !== "https:" || url.username || url.password) return "Потрібна адреса https без облікових даних.";
  const host = url.hostname.toLowerCase();
  if (/\.(?:ru|su|xn--p1ai)$/.test(host)) return "Російські ресурси не додаються.";
  const blocked = [...blockedHosts, ...(kind === "resource" ? [] : [forumWithDownloads])];
  if (/torrent|crack|leak/.test(host) || blocked.some(item => host === item || host.endsWith(`.${item}`)))
    return "Файлообмінники, теми із завантаженнями, торенти й зламані версії не додаються.";
  return null;
}

/** What an address most likely is: a YouTube video, an unofficial resource (wiki, community, forum thread) or an article. */
export function guessKind(value) {
  if (youTubeId(value)) return "video";
  const url = URL.parse(String(value ?? ""));
  if (!url) return "article";
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const resource = /(^|\.)(fandom\.com|wikia\.com|wiki\.gg|miraheze\.org|fextralife\.com|discord\.gg|f95zone\.to)$/.test(host)
    || /(^|\.)wiki\./.test(host) || /^\/wiki(\/|$)/.test(url.pathname)
    || (host === "reddit.com" && /^\/r\/[^/]+\/?$/.test(url.pathname)) || (host === "discord.com" && url.pathname.startsWith("/invite/"));
  return resource ? "resource" : "article";
}

const tracking = /^(?:utm_\w+|fbclid|gclid|yclid|mc_\w+|ref|ref_src|si|feature)$/i;
/** One address per material: YouTube as its watch address, others without tracking parameters and anchors. */
export function canonicalMaterialUrl(value) {
  const id = youTubeId(value);
  if (id) return `https://www.youtube.com/watch?v=${id}`;
  const url = URL.parse(String(value ?? "").trim());
  if (!url) return null;
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) if (tracking.test(key)) url.searchParams.delete(key);
  return url.href;
}

export const materialSchema = z.strictObject({
  id: z.string().regex(/^material-[0-9a-f-]{36}$/),
  /** What the material is about: a game or a developer (a studio, a team or a person), exactly one of them. */
  gameId: z.string().min(1).optional(),
  developerId: z.string().min(1).optional(),
  kind: z.enum(Object.keys(materialKinds)),
  type: z.enum([...new Set([...Object.keys(materialTypes), ...Object.keys(resourceTypes)])]),
  url: z.httpUrl(),
  title: z.string().trim().min(1).max(300),
  site: z.string().trim().min(1).max(120),
  author: z.string().trim().min(1).max(120).optional(),
  date: z.iso.date().optional(),
  language: z.enum(Object.keys(materialLanguages)),
  /** A short quote or point of the material, written by the editor. */
  note: z.string().trim().min(1).max(materialNoteLimit).optional(),
  /** YouTube's own preview of the video. */
  thumbnail: z.httpUrl().optional(),
  /** Made by the game's developers themselves (a devlog on their channel, a post on their site). */
  official: z.literal(true).optional(),
  addedAt: z.iso.datetime(),
}).superRefine((item, ctx) => {
  if (Boolean(item.gameId) === Boolean(item.developerId))
    ctx.addIssue({code: "custom", path: ["gameId"], message: "Матеріал стосується або гри, або розробника."});
  const issue = materialUrlIssue(item.url, item.kind);
  if (!Object.hasOwn(typesOfKind(item.kind), item.type))
    ctx.addIssue({code: "custom", path: ["type"], message: `Тип «${item.type}» не підходить для «${materialKinds[item.kind]}».`});
  if (item.kind === "resource" && item.official)
    ctx.addIssue({code: "custom", path: ["official"], message: "Неофіційний ресурс не може бути від розробника: ресурс розробника — це посилання гри."});
  if (issue) ctx.addIssue({code: "custom", path: ["url"], message: issue});
  if (canonicalMaterialUrl(item.url) !== item.url) ctx.addIssue({code: "custom", path: ["url"], message: "Адреса має бути у звичайному вигляді, без параметрів відстеження."});
  const video = youTubeId(item.url);
  if (item.thumbnail !== undefined && (!video || item.thumbnail !== youTubeThumbnail(video)))
    ctx.addIssue({code: "custom", path: ["thumbnail"], message: "Прев'ю — лише власне прев'ю відео YouTube."});
  if (video && item.kind !== "video") ctx.addIssue({code: "custom", path: ["kind"], message: "Відео YouTube має бути відео."});
});
export const materialsSchema = z.array(materialSchema);

const attr = (node, name) => node.attrs?.find(item => item.name === name)?.value;
function* nodes(node) {
  yield node;
  for (const child of node.childNodes ?? []) yield* nodes(child);
  if (node.content) yield* nodes(node.content);
}
const text = node => (node.childNodes ?? []).map(child => child.nodeName === "#text" ? child.value : text(child)).join("");
const clean = value => String(value ?? "").replace(/\s+/g, " ").trim() || undefined;
const isoDay = value => {
  const day = /^\d{4}-\d{2}-\d{2}/.exec(String(value ?? "").trim())?.[0];
  return day && !Number.isNaN(Date.parse(day)) ? day : undefined;
};
const nameOf = value => typeof value === "string" ? value : Array.isArray(value) ? nameOf(value[0]) : value?.name;

/** Title, site, author and date of a page from its metadata (Open Graph, meta tags, JSON-LD); missing ones undefined. */
export function parseMaterialPage(html) {
  const root = parse(String(html ?? "").slice(0, 2_000_000));
  const meta = new Map();
  let title;
  let lang;
  const linked = [];
  for (const node of nodes(root)) {
    if (node.nodeName === "meta") {
      const key = (attr(node, "property") ?? attr(node, "name") ?? attr(node, "itemprop"))?.toLowerCase();
      const content = attr(node, "content");
      if (key && content && !meta.has(key)) meta.set(key, content);
    } else if (node.nodeName === "title" && !title) title = text(node);
    else if (node.nodeName === "html") lang = attr(node, "lang");
    else if (node.nodeName === "script" && attr(node, "type") === "application/ld+json") {
      try {
        const data = JSON.parse(text(node));
        const items = [data, ...(Array.isArray(data) ? data : []), ...(Array.isArray(data?.["@graph"]) ? data["@graph"] : [])];
        linked.push(...items.filter(item => item && typeof item === "object" && !Array.isArray(item)));
      } catch { /* A broken block of metadata is skipped. */ }
    }
  }
  const article = linked.find(item => /Article|BlogPosting|NewsArticle|Review|VideoObject/i.test(String(item["@type"]))) ?? {};
  return {
    title: clean(meta.get("og:title") ?? meta.get("twitter:title") ?? article.headline ?? title),
    site: clean(meta.get("og:site_name") ?? nameOf(article.publisher)),
    author: clean(meta.get("author") ?? meta.get("article:author") ?? nameOf(article.author)),
    date: isoDay(meta.get("article:published_time") ?? meta.get("datepublished") ?? meta.get("uploaddate") ?? article.datePublished ?? meta.get("date")),
    language: clean(meta.get("og:locale") ?? lang),
  };
}

/** A site name from the address when the page gives none: «igromania.ua» → «igromania.ua». */
export const siteFromUrl = value => URL.parse(value)?.hostname.replace(/^www\./, "") ?? "";

async function readPage(url, fetcher) {
  const response = await fetcher(url, {headers: {Accept: "text/html,application/json", "Accept-Language": "uk,en;q=0.8"},
    redirect: "follow", signal: AbortSignal.timeout(15000)});
  if (!response.ok) throw Object.assign(new Error(`сайт відповів HTTP ${response.status}.`), {status: response.status});
  return response;
}

/**
 * What can be read about a material: YouTube's oEmbed (title, channel) and its page (upload date) for a video,
 * the page's metadata for an article. Fields that could not be read stay empty for the editor to fill in.
 */
export async function readMaterial(url, fetcher = fetch) {
  const video = youTubeId(url);
  if (video) {
    const oembed = await readPage(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`, fetcher).then(response => response.json());
    let date;
    try { date = parseMaterialPage(await (await readPage(url, fetcher)).text()).date; } catch { /* The date is optional. */ }
    return {kind: "video", title: clean(oembed?.title), author: clean(oembed?.author_name), authorUrl: clean(oembed?.author_url),
      site: "YouTube", date, thumbnail: youTubeThumbnail(video)};
  }
  const page = parseMaterialPage(await (await readPage(url, fetcher)).text());
  return {kind: guessKind(url), ...page, site: page.site ?? siteFromUrl(url)};
}

/**
 * The official links a material can be matched against: those of the game, of its developers, of people credited
 * for it and of members of its developer teams, each with whose it is.
 */
export function officialLinks(game, developers, participation = {memberships: [], credits: []}) {
  const developerIds = new Set(game?.developerIds ?? []);
  const people = new Set([
    ...participation.credits.filter(credit => credit.gameId === game?.id && credit.personId).map(credit => credit.personId),
    ...participation.memberships.filter(membership => developerIds.has(membership.organizationId) && membership.personId).map(membership => membership.personId),
  ]);
  const owner = developer => developerIds.has(developer.id) ? `розробника ${developer.name}` : `учасника ${developer.name}`;
  return [
    ...(game?.links ?? []).map(link => ({url: link.url, owner: "гри"})),
    ...developers.filter(item => developerIds.has(item.id) || people.has(item.id))
      .flatMap(item => (item.links ?? []).map(link => ({url: link.url, owner: owner(item)}))),
  ].filter(link => URL.parse(link.url));
}

// Sites many people post on: an address there is someone's only through its path (x.com/<name>), never by the host alone.
const sharedHosts = new Set(["youtube.com", "m.youtube.com", "youtu.be", "store.steampowered.com", "steamcommunity.com", "itch.io",
  "patreon.com", "x.com", "twitter.com", "reddit.com", "t.me", "discord.com", "discord.gg", "boosty.to", "subscribestar.adult",
  "subscribestar.com", "facebook.com", "instagram.com", "tiktok.com", "bsky.app", "linktr.ee", "ko-fi.com", "medium.com", "github.com"]);
const bareHost = url => url.hostname.toLowerCase().replace(/^www\./, "");
const trimmedPath = url => decodeURIComponent(url.pathname).replace(/\/+$/, "").toLowerCase();

/** Whether an address belongs to an official link: the same site and, on a shared site, within the link's path. */
export function withinLink(value, linkValue) {
  const url = URL.parse(value);
  const link = URL.parse(linkValue);
  if (!url || !link || bareHost(url) !== bareHost(link)) return false;
  const path = trimmedPath(link);
  if (!path) return !sharedHosts.has(bareHost(link));
  const own = trimmedPath(url);
  return own === path || own.startsWith(`${path}/`);
}

/**
 * Whether a material comes from the developers: the address itself, or the channel of a YouTube video, is within one
 * of the official links. Only a hint for the editor: developers also post elsewhere. null when nothing matches.
 */
export function officialMatch(material, links) {
  for (const candidate of [material.url, material.authorUrl].filter(Boolean)) {
    const link = links.find(item => withinLink(candidate, item.url));
    if (link) return {link: link.url, owner: link.owner, by: candidate === material.url ? "address" : "channel"};
  }
  return null;
}

/**
 * The official links of a developer a material can be matched against: its own, those of its members and, for a
 * person, those of the studios and teams it works in.
 */
export function developerOfficialLinks(developer, developers, participation = {memberships: []}) {
  const byId = new Map(developers.map(item => [item.id, item]));
  const members = participation.memberships.filter(item => item.organizationId === developer?.id && item.personId).map(item => item.personId);
  const studios = participation.memberships.filter(item => item.personId === developer?.id && item.organizationId).map(item => item.organizationId);
  const linksOf = (id, owner) => (byId.get(id)?.links ?? []).map(link => ({url: link.url, owner: `${owner} ${byId.get(id).name}`}));
  return [
    ...(developer?.links ?? []).map(link => ({url: link.url, owner: `розробника ${developer.name}`})),
    ...[...new Set(members)].flatMap(id => linksOf(id, "учасника")),
    ...[...new Set(studios)].flatMap(id => linksOf(id, "студії")),
  ].filter(link => URL.parse(link.url));
}
