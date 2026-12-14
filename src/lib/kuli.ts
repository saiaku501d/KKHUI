// Pages of catalog games in КУЛІ, the catalog of Ukrainian game localizations (npm run sync:kuli → data/external/kuli.json).
import snapshot from '../../data/external/kuli.json' with { type: 'json' };
import { kuliSnapshotSchema, kuliSummary, shownKuliEntry } from '../../scripts/kuli-core.mjs';

/** A page the site links: the address and what КУЛІ says about the localization («Офіційна · текст · переклад людьми»). */
export type KuliPage = { url: string; summary: string };

const kuli = kuliSnapshotSchema.parse(snapshot);
const pages: Record<string, KuliPage> = {};
for (const [id, entry] of Object.entries(kuli.entries)) {
  if (shownKuliEntry(entry)) pages[id] = { url: entry.url, summary: kuliSummary(entry) };
}

/** What the catalog's statements read: shown pages only, with the date of the check. */
export const kuliPages = { checkedAt: kuli.checkedAt, entries: pages };

/** The game's page in КУЛІ, when the site shows it. */
export const kuliPageOf = (gameId: string): KuliPage | null => (Object.hasOwn(pages, gameId) ? pages[gameId] : null);
