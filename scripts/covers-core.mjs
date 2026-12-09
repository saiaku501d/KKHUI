// A game's cover can come from three sources: a local file (`/covers/…`, kept in public/covers/ and served from
// Cloudflare R2 on the published site), Steam's CDN and itch.io's CDN. Each source keeps its own address, so a
// sync updates Steam or itch.io without touching the editor's local cover or choice.
//
// covers: {local?, steam?, itch?, use?, frames?}
//   use     — the source to show; absent: the first one there is, in the order local → Steam → itch.io.
//   frames  — framing in the 2:3 frame, per source: {x, y} is the point kept in view (0–100 %), zoom 1–3.
import {validSourceUrl} from "./steam-cover-lib.mjs";
import {itchLinks, validItchCoverUrl} from "./itch-cover-lib.mjs";

export const coverSources = ["local", "steam", "itch"];
export const coverSourceLabels = {local: "Локальна (R2)", steam: "Steam", itch: "itch.io"};
/** The cover frame on every page and in the editor: width : height. */
export const coverAspect = {width: 2, height: 3};
export const frameLimits = {zoomMin: 1, zoomMax: 3};
const defaultFrame = {x: 50, y: 50, zoom: 1};

const localPath = /^\/covers\/(?:[^/\\]+\/)*[^/\\]+\.(?:jpe?g|png|webp|gif|avif)$/i;

/** A local cover path: under /covers/, an image, without «..» or encoded slashes. */
export function validLocalCover(value) {
  return typeof value === "string" && value.length <= 300 && localPath.test(value)
    && !value.split("/").some(part => part === "." || part === "..") && !/%(?:2f|5c)/i.test(value);
}

/** Which slot an old single `cover` value belongs to; null when it fits none. */
export function coverSourceOf(value, appId) {
  if (validLocalCover(value)) return "local";
  if (validSourceUrl(value, appId)) return "steam";
  if (validItchCoverUrl(value)) return "itch";
  return null;
}

const isFrame = frame => frame && typeof frame === "object" && !Array.isArray(frame)
  && Object.keys(frame).every(key => ["x", "y", "zoom"].includes(key))
  && [frame.x, frame.y].every(value => Number.isFinite(value) && value >= 0 && value <= 100)
  && Number.isFinite(frame.zoom) && frame.zoom >= frameLimits.zoomMin && frame.zoom <= frameLimits.zoomMax;

/** Problems of a game's covers (empty when fine): addresses must belong to the game, choices to filled sources. */
export function coversIssues(covers, game = {}) {
  if (covers === undefined) return [];
  if (!covers || typeof covers !== "object" || Array.isArray(covers)) return ["Обкладинки мають бути об'єктом."];
  const issues = [];
  const unknown = Object.keys(covers).filter(key => ![...coverSources, "use", "frames"].includes(key));
  if (unknown.length) issues.push(`Невідомі поля обкладинки: ${unknown.join(", ")}.`);
  if (!coverSources.some(source => covers[source])) issues.push("Обкладинки без жодного джерела треба прибрати.");
  if (covers.local !== undefined && !validLocalCover(covers.local))
    issues.push("Локальна обкладинка — шлях /covers/<файл>.jpg|png|webp|gif|avif.");
  if (covers.steam !== undefined && !validSourceUrl(covers.steam, game.steam?.appId))
    issues.push("Обкладинка Steam — адреса Steam CDN для AppID цієї гри.");
  if (covers.itch !== undefined && !(validItchCoverUrl(covers.itch) && itchLinks(game).length))
    issues.push("Обкладинка itch.io — адреса itch.io CDN; у гри має бути посилання на itch.io.");
  if (covers.use !== undefined && !(coverSources.includes(covers.use) && covers[covers.use]))
    issues.push("Обране джерело обкладинки має бути заповнене.");
  if (covers.frames !== undefined) {
    const frames = covers.frames;
    if (!frames || typeof frames !== "object" || Array.isArray(frames) || !Object.keys(frames).length)
      issues.push("Кадрування має бути об'єктом з джерелами.");
    else for (const [source, frame] of Object.entries(frames)) {
      if (!coverSources.includes(source) || !covers[source]) issues.push(`Кадрування для незаповненого джерела «${source}».`);
      else if (!isFrame(frame)) issues.push(`Кадрування «${coverSourceLabels[source]}»: x і y — 0–100, масштаб — ${frameLimits.zoomMin}–${frameLimits.zoomMax}.`);
    }
  }
  return issues;
}

/** The sources to try, in order: the chosen one (or the first filled one) first, then the others as fallbacks. */
export function coverCandidates(covers) {
  if (!covers) return [];
  const filled = coverSources.filter(source => covers[source]);
  const first = covers.use && covers[covers.use] ? covers.use : filled[0];
  return [first, ...filled.filter(source => source !== first)].filter(Boolean)
    .map(source => ({source, url: covers[source], frame: {...defaultFrame, ...covers.frames?.[source]}}));
}

/** CSS of a framed cover image (object-fit: cover in a fixed frame): the point kept in view and the zoom around it. */
export function frameStyle(frame = defaultFrame) {
  const {x, y, zoom} = {...defaultFrame, ...frame};
  return `object-position:${x}% ${y}%${zoom !== 1 ? `;transform:scale(${zoom});transform-origin:${x}% ${y}%` : ""}`;
}

/**
 * Covers without empty parts: unfilled sources, a choice of an unfilled source, framing of unfilled sources or
 * left at the default. Returns undefined when no source is left.
 */
export function cleanCovers(covers) {
  if (!covers) return undefined;
  const result = {};
  for (const source of coverSources) {
    const value = typeof covers[source] === "string" ? covers[source].trim() : "";
    if (value) result[source] = value;
  }
  if (!Object.keys(result).length) return undefined;
  if (covers.use && result[covers.use]) result.use = covers.use;
  const frames = {};
  for (const source of coverSources) {
    const frame = covers.frames?.[source];
    if (!result[source] || !frame) continue;
    const full = {...defaultFrame, ...frame};
    const rounded = {x: round(full.x, 1), y: round(full.y, 1), zoom: round(full.zoom, 2)};
    if (rounded.x !== 50 || rounded.y !== 50 || rounded.zoom !== 1) frames[source] = rounded;
  }
  if (Object.keys(frames).length) result.frames = frames;
  return result;
}
const round = (value, digits) => Math.round(Number(value) * 10 ** digits) / 10 ** digits;

/** Sets one source's address (null or "" removes it) and drops what no longer applies. */
export function withCoverSource(covers, source, value) {
  return cleanCovers({...covers, [source]: value ?? undefined});
}
