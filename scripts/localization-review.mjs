import {countsRussianLocalization, scoreWarnings, steamLanguageVerdict} from "../src/lib/warning-scores.ts";
import {canonicalPageUrl, validItchPageUrl} from "./itch-cover-lib.mjs";

export const localizationLanguages = {uk: "Українська", ru: "Російська"};

// Steam pages are not offered: languages there come from Steam sync, not from manual claims.
function storeSources(game) {
  const sources = new Map();
  for (const link of game.links ?? []) {
    if (!link.public || link.inactive) continue;
    const page = URL.parse(link.url);
    if (!page || page.username || page.password) continue;
    if (validItchPageUrl(link.url) && page.pathname.split("/").filter(Boolean).length === 1) {
      const url = canonicalPageUrl(link.url);
      sources.set(url, {url, label: "itch.io"});
    }
  }
  return [...sources.values()];
}

const newestFirst = evidence => [...evidence].sort((a,b) => Date.parse(b.source.checkedAt) - Date.parse(a.source.checkedAt));
const gameEvidence = (evidence, game) => evidence.filter(item => item.gameId === game.id);

export function localizationReviewRows(games, claims, standards, steam, evidence) {
  const {confirmedGameReasons} = scoreWarnings(games, [], claims, standards, steam, evidence);
  const sorted = newestFirst(evidence);
  const rows = [];
  for (const game of games) {
    const sources = storeSources(game);
    for (const code of Object.keys(localizationLanguages)) {
      if (game.localization?.[code] !== "available") continue;
      const reason = `${code}_localization`;
      if (confirmedGameReasons.get(game.id)?.has(reason)) continue;
      const existing = claims.filter(claim => claim.kind === "game" && claim.subjectId === game.id && claim.reason === reason);
      rows.push({
        key: `${game.id}/${code}`, gameId: game.id,
        title: game.title || game.originalTitle || game.slug || game.id,
        reason, code, sources, countsForScore: code === "uk" || countsRussianLocalization(game),
        hasSteam: game.steam?.appId != null,
        steam: steamLanguageVerdict(game, code, steam[game.id], gameEvidence(sorted, game)),
        existing: existing.find(claim => claim.status === "pending") ?? existing.at(-1),
      });
    }
  }
  return rows.sort((a,b) => a.title.localeCompare(b.title,"uk") || a.reason.localeCompare(b.reason));
}

/**
 * Manual language claims that newer synced Steam data contradicts. The editor rejects the claim
 * or confirms it again; a confirmation newer than the Steam check closes the conflict.
 */
export function localizationConflicts(games, claims, steam, evidence) {
  const sorted = newestFirst(evidence);
  const conflicts = [];
  for (const game of games) {
    for (const code of Object.keys(localizationLanguages)) {
      const reason = `${code}_localization`;
      const manual = claims.filter(claim => claim.kind === "game" && claim.subjectId === game.id
        && claim.reason === reason && claim.origin === "manual" && claim.status === "confirmed");
      if (!manual.length) continue;
      const verdict = steamLanguageVerdict(game, code, steam[game.id], gameEvidence(sorted, game));
      const latest = manual.reduce((a,b) => Date.parse(b.review.at) > Date.parse(a.review.at) ? b : a);
      if (verdict?.state !== "not_listed" || Date.parse(verdict.checkedAt) <= Date.parse(latest.review.at)) continue;
      conflicts.push({
        key: `${game.id}/${code}`, gameId: game.id, code, reason, claim: latest, steam: verdict,
        title: game.title || game.originalTitle || game.slug || game.id,
      });
    }
  }
  return conflicts.sort((a,b) => a.title.localeCompare(b.title,"uk") || a.reason.localeCompare(b.reason));
}
