import {makeCatalogEdit} from "./catalog-edits.mjs";
import {isValidPartialDate} from "./game-dates.mjs";
import {normalizeAppId, sameSteamImage, sha256, validSourceUrl} from "./steam-cover-lib.mjs";
import {itchLinks, validItchCoverUrl} from "./itch-cover-lib.mjs";
import {withCoverSource} from "./covers-core.mjs";
import {matchesSteamApp} from "../src/lib/warning-scores.ts";

const months = "january february march april may june july august september october november december".split(" ");

export function parseSteamReleaseDate(value) {
  if (typeof value !== "string") return;
  const text = value.trim();
  if (isValidPartialDate(text)) return text;
  const match = /^(?:([a-z]+)\s+(\d{1,2}),?\s+(\d{4})|(\d{1,2})\s+([a-z]+),?\s+(\d{4})|([a-z]+)\s+(\d{4}))$/i.exec(text);
  if (!match) return;
  const [, monthFirst, daySecond, year1, dayFirst, monthSecond, year2, shortMonth, year3] = match;
  const name = (monthFirst || monthSecond || shortMonth).toLowerCase();
  const month = months.findIndex(month => name === month || name === month.slice(0,3))+1;
  if (!month) return;
  const day = dayFirst || daySecond;
  const date = `${year1 || year2 || year3}-${String(month).padStart(2,"0")}${day ? "-"+day.padStart(2,"0") : ""}`;
  return isValidPartialDate(date) ? date : undefined;
}

function gameEdit(game,{id,after,origin="steam",sourceUrl,observedAt,appId}) {
  return makeCatalogEdit({
    id, origin, kind:"game", recordId:game.id,
    title:game.title || game.originalTitle || game.id, before:game, after,
    sourceUrl,observedAt,appId,
  });
}

export function steamReleaseEdit(game,snapshot) {
  const appId = normalizeAppId(game.steam?.appId);
  if (!appId || String(snapshot?.appId) !== String(appId) || snapshot.data?.comingSoon !== false ||
      snapshot.data.isEarlyAccess === true) return;
  const date = parseSteamReleaseDate(snapshot.data.releaseDate);
  const checked = snapshot.checkedAt?.slice(0,10);
  if (!date || !isValidPartialDate(checked) || checked.length !== 10 || (date+"-01-01").slice(0,10) > checked) return;
  const canPromote = ["not_collected","unknown","announced","in_development","early_access"].includes(game.releaseStatus)
    && snapshot.data.isEarlyAccess === false;
  if (game.releaseStatus !== "released" && !canPromote) return;
  const prior = game.dates?.releaseMilestone;
  if (prior) {
    if (prior.kind !== "full_release" || !matchesSteamApp(prior.sourceUrl ?? "",appId) || prior.date.length > date.length) return;
    if (prior.date === date && game.year === Number(date.slice(0,4))) return;
  }
  const sourceUrl = `https://store.steampowered.com/app/${appId}/`;
  const after = {
    ...game,year:Number(date.slice(0,4)),releaseStatus:"released",
    dates:{...game.dates,releaseMilestone:{date,kind:"full_release",sourceUrl}},
  };
  return gameEdit(game,{id:`steam-release:${game.id}`,after,sourceUrl,observedAt:snapshot.checkedAt,appId});
}

export function steamLanguageEdit(game,suggestion,fact) {
  const code = /^localization\.(uk|ru)$/.exec(suggestion.field)?.[1];
  const appId = normalizeAppId(game?.steam?.appId);
  if (!appId || !code || suggestion.source !== "steam" || suggestion.observedValue !== "listed" ||
      game.localization?.[code] !== suggestion.currentValue || String(fact?.appId) !== String(appId) ||
      fact.states?.[code] !== "listed" || fact.sourceUrl !== suggestion.sourceUrl ||
      !matchesSteamApp(fact.sourceUrl,appId)) return;
  const after = {...game,localization:{...game.localization,[code]:"available"}};
  return gameEdit(game,{id:suggestion.id,after,sourceUrl:fact.sourceUrl,observedAt:fact.checkedAt,appId});
}

const regionKeys = ["access","purchase"];
const knownRegionState = value => ["available","unavailable","not_applicable"].includes(value);

/**
 * Russian-region availability from Steam sync for the game's own Steam link. Only definite states
 * replace the stored ones; «unknown» keeps what the editor already entered.
 */
export function steamRegionEdit(game,fact) {
  const appId = normalizeAppId(game?.steam?.appId);
  const observed = fact?.regions?.ru;
  if (!appId || !observed || String(fact.appId) !== String(appId) || !matchesSteamApp(fact.sourceUrl ?? "",appId)) return;
  const link = (game.links ?? []).find(item => matchesSteamApp(item.url,appId));
  if (!link) return;
  const entries = game.regionalAvailability ?? [];
  const current = entries.find(entry => entry.linkId === link.id);
  const ru = Object.fromEntries(regionKeys.map(key => [key,
    knownRegionState(observed[key]) && !(key === "access" && observed[key] === "not_applicable")
      ? observed[key] : current?.regions?.ru?.[key] ?? "not_collected"]));
  if (regionKeys.every(key => current?.regions?.ru?.[key] === ru[key])) return;
  const accessModel = current?.accessModel ?? (observed.purchase === "not_applicable" ? "free"
    : observed.purchase === "available" ? "purchase" : "unknown");
  const next = {linkId:link.id,accessModel,regions:{...current?.regions,ru}};
  const after = {...game,regionalAvailability:current
    ? entries.map(entry => entry === current ? next : entry) : [...entries,next]};
  return gameEdit(game,{id:`steam-region:${game.id}`,after,sourceUrl:`https://store.steampowered.com/app/${appId}/`,
    observedAt:fact.regions.checkedAt,appId});
}

/** Covers found by the Steam and itch.io cover pipelines: each fills its own source of the game's covers. */
export function coverEdits(games,steam,itch) {
  const byId = new Map(games.map(game=>[game.id,game]));
  return [[steam,"steam"],[itch,"itch"]].flatMap(([report,origin]) =>
    (report?.entries ?? []).flatMap(candidate => {
      const game = byId.get(candidate.gameId);
      const cover = game?.covers?.[origin] ?? null;
      if (!game || candidate.status !== "ready" || cover === candidate.sourceUrl ||
        (origin === "steam" && sameSteamImage(candidate.sourceUrl,cover))) return [];
      const appId = normalizeAppId(game.steam?.appId);
      const itchPages = itchLinks(game);
      const verified = origin === "steam" ? appId === normalizeAppId(candidate.appId) &&
        validSourceUrl(candidate.sourceUrl,appId) && (!cover || validSourceUrl(cover,appId)) &&
        candidate.recordFingerprint === sha256(JSON.stringify({id:game.id,appId:game.steam?.appId ?? null,cover,local:game.covers?.local ?? null}))
        : !cover && itchPages.includes(candidate.pageUrl) && validItchCoverUrl(candidate.sourceUrl) &&
          candidate.recordFingerprint === sha256(JSON.stringify({id:game.id,cover,itchPages}));
      if (!verified) return [];
      const sourceUrl = origin === "steam" ? `https://store.steampowered.com/app/${appId}/` : candidate.pageUrl;
      return [gameEdit(game,{id:`${origin}-cover:${game.id}`,origin,
        after:{...game,covers:withCoverSource(game.covers,origin,candidate.sourceUrl)},
        sourceUrl,observedAt:report.generatedAt,appId:origin==="steam" ? appId : undefined})];
    }));
}
