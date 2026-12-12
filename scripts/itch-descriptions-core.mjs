// Descriptions of games from their itch.io pages. Each one becomes the source description of the game's itch.io
// link (see source-descriptions.mjs) and goes to the review queue as an edit of the game.
import {activeLinks} from "./link-status.mjs";
import {parseFragment, serialize} from "parse5";
import {steamDescriptionText} from "./steam-descriptions-core.mjs";
import {detectLanguage} from "./language-detect.js";
import {sourceDescriptionLimit} from "./source-descriptions.mjs";
import {validItchPageUrl} from "./itch-cover-lib.mjs";

const classes = node => (node.attrs?.find(attr => attr.name === "class")?.value ?? "").split(/\s+/);

function find(node, test) {
  if (test(node)) return node;
  for (const child of node.childNodes ?? []) {
    const found = find(child, test);
    if (found) return found;
  }
}

/** Shortens a text over the limit at the last paragraph (or sentence) that still fits. */
export function fitDescription(text, limit = sourceDescriptionLimit) {
  if (text.length <= limit) return text;
  const room = text.slice(0, limit - 1);
  const cut = Math.max(room.lastIndexOf("\n\n"), room.lastIndexOf(". ") + 1);
  return `${(cut > limit / 2 ? room.slice(0, cut) : room).trimEnd()}…`;
}

/** The game's description on its itch.io page, as plain text with paragraphs; empty when the page has none. */
export function parseItchDescription(html) {
  const block = find(parseFragment(String(html ?? "")), node => classes(node).includes("formatted_description"));
  return block ? fitDescription(steamDescriptionText(serialize(block))) : "";
}

/** The game's itch.io page links that can be read: pages on a creator's subdomain, not profiles. */
// Pages that no longer work are not read (their descriptions and news already taken stay).
export const itchPageLinks = game => activeLinks(game.links).filter(link => link.platform === "itch" && validItchPageUrl(link.url));

/**
 * The game after taking the description of one of its itch.io links. The date stays when the text is the same,
 * so an unchanged description proposes nothing.
 */
export function withItchDescription(game, link, text, observedOn) {
  const current = game.sourceDescriptions ?? [];
  const existing = current.find(entry => entry.linkId === link.id);
  if (!text) return game;
  const entry = {linkId: link.id, language: detectLanguage(text) || "other", text,
    observedOn: existing?.text === text ? existing.observedOn : observedOn};
  const next = existing ? current.map(item => item === existing ? entry : item) : [...current, entry];
  return {...game, sourceDescriptions: next};
}

export class ItchRateLimit extends Error {}

/** Fetches a game page; a 429 stops the whole run instead of trying the next pages. */
export async function fetchItchPage(url, fetcher = fetch) {
  const response = await fetcher(url, {
    headers: {Accept: "text/html", "User-Agent": "Mozilla/5.0 (catalog of Ukrainian games; description sync)"},
    signal: AbortSignal.timeout(20000),
  });
  if (response.status === 429) throw new ItchRateLimit("itch.io обмежив запити (429). Спробуй пізніше.");
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), {status: response.status});
  return response.text();
}

/**
 * Whether a description read from itch.io should be proposed. The comparison is with the raw text read last time
 * (data/external/itch-descriptions.json), not with the catalog, whose text the editor may have corrected:
 * - the same raw text as last time: nothing to propose, whatever the catalog holds;
 * - nothing read before: proposed only when the link has no description yet (an existing one is taken as the
 *   corrected version of this text);
 * - a changed raw text: proposed, with what changed on itch.io.
 */
export function itchDescriptionChange(game, link, raw, previousRaw) {
  if (!raw || raw === previousRaw) return null;
  const existing = (game.sourceDescriptions ?? []).find(entry => entry.linkId === link.id);
  if (previousRaw === undefined && existing) return null;
  return previousRaw === undefined ? {} : {before: previousRaw, after: raw};
}

export const emptyItchSnapshot = () => ({schemaVersion: 1, entries: {}});
