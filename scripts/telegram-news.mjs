// Hand-picked news from developers' Telegram channels. A post is chosen by hand (channels mix news with everything
// else the developer does), its text is read from Telegram's public embed and the editor adds a title.
// Kept in src/data/game-news-manual.json and shown with the other news of the game.
import {parseFragment, serialize} from "parse5";
import {z} from "zod";
import {steamDescriptionText} from "./steam-descriptions-core.mjs";

export const manualNewsPath = "src/data/game-news-manual.json";
export const manualNewsKinds = {patch: "Невелике оновлення", update: "Оновлення", major: "Велике оновлення", dlc: "DLC"};
export const manualNewsTextLimit = 4000;

/** A post address: https://t.me/<channel>/<number> (also t.me/s/…); null for anything else. */
export function parseTelegramPost(value) {
  const url = URL.parse(String(value ?? "").trim());
  if (!url || url.protocol !== "https:" || !["t.me", "telegram.me"].includes(url.hostname) || url.username || url.password) return null;
  const match = /^\/(?:s\/)?([A-Za-z][A-Za-z0-9_]{3,31})\/(\d{1,9})\/?$/.exec(url.pathname);
  return match ? {channel: match[1], post: match[2], url: `https://t.me/${match[1]}/${match[2]}`} : null;
}

/** The channel name of a Telegram link (t.me/<channel>), lower-cased; null when it is not a channel link. */
export function telegramChannelOf(value) {
  const url = URL.parse(String(value ?? "").trim());
  if (!url || !["t.me", "telegram.me"].includes(url.hostname)) return null;
  return /^\/(?:s\/)?([A-Za-z][A-Za-z0-9_]{3,31})(?:\/|$)/.exec(url.pathname)?.[1].toLowerCase() ?? null;
}

const classes = node => (node.attrs?.find(attr => attr.name === "class")?.value ?? "").split(/\s+/);
function find(node, test) {
  if (test(node)) return node;
  for (const child of node.childNodes ?? []) {
    const found = find(child, test);
    if (found) return found;
  }
}

/** Text and date of a post from its embed page; the text keeps its line breaks, images are left out. */
export function parseTelegramEmbed(html) {
  const root = parseFragment(String(html ?? ""));
  const textNode = find(root, node => classes(node).includes("tgme_widget_message_text"));
  const time = find(root, node => node.nodeName === "time" && node.attrs?.some(attr => attr.name === "datetime"));
  const datetime = time?.attrs.find(attr => attr.name === "datetime").value;
  const date = datetime && !Number.isNaN(Date.parse(datetime)) ? new Date(datetime).toISOString().slice(0, 10) : null;
  return {text: textNode ? steamDescriptionText(serialize(textNode)) : "", date};
}

/** Reads a post through Telegram's public embed (works for public channels only). */
export async function fetchTelegramPost(post, fetcher = fetch) {
  const response = await fetcher(`${post.url}?embed=1&mode=tme`, {
    headers: {Accept: "text/html"}, signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Object.assign(new Error(`Telegram відповів HTTP ${response.status}.`), {status: response.status});
  return parseTelegramEmbed(await response.text());
}

export const manualNewsSchema = z.array(z.strictObject({
  id: z.string().regex(/^news-[0-9a-f-]{36}$/),
  gameId: z.string().min(1),
  source: z.literal("telegram"),
  url: z.httpUrl().refine(value => parseTelegramPost(value)?.url === value, "Адреса допису має бути https://t.me/<канал>/<номер>."),
  date: z.iso.date(),
  title: z.string().trim().min(1).max(200),
  text: z.string().trim().max(manualNewsTextLimit),
  kind: z.enum(Object.keys(manualNewsKinds)).optional(),
  language: z.enum(["uk", "en", "other"]),
  addedAt: z.iso.datetime(),
}));

/**
 * Telegram channels a game may cite (the link policy allows only the developers' own resources): those of the game,
 * of its developers, of people credited for it and of members of its developer teams.
 */
export function allowedChannels(game, developers, participation = {memberships: [], credits: []}) {
  const developerIds = new Set(game?.developerIds ?? []);
  const people = new Set([
    ...participation.credits.filter(credit => credit.gameId === game?.id && credit.personId).map(credit => credit.personId),
    ...participation.memberships.filter(membership => developerIds.has(membership.organizationId) && membership.personId).map(membership => membership.personId),
  ]);
  const links = [...(game?.links ?? []), ...developers.filter(item => developerIds.has(item.id) || people.has(item.id)).flatMap(item => item.links ?? [])];
  return new Set(links.map(link => telegramChannelOf(link.url)).filter(Boolean));
}
