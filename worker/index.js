// The site on Cloudflare Workers: the built pages (dist/) are static assets served by Cloudflare directly, without
// running this code; only /images/… and /api/… come here (wrangler.jsonc, assets.run_worker_first). These are the catalog's own
// images — local covers and developer avatars — read from the R2 bucket bound as IMAGES, at the site's own address,
// so no domain of our own and no r2.dev address are needed. Only covers/ and avatars/ are served, only for reading.
import {checkSuggestion, suggestionNumber, suggestionSizeLimit} from "./suggestions.js";
import {gameTitleHint, notifyTelegram, suggestionNote} from "./telegram.js";
import {platformFromUrl} from "../src/lib/platforms.ts";
import {cleanExplanation, explanationLimit} from "../scripts/decision-explanation.mjs";


/** The object key of a path under /images/, e.g. "avatars/studio-1a2b.png"; null when it is not allowed. */
export function imageKey(path) {
  const parts = String(path ?? "").split("/").map(part => { try { return decodeURIComponent(part); } catch { return null; } });
  if (parts.length < 2 || !["covers", "avatars"].includes(parts[0])) return null;
  if (parts.some(part => part === null || !part || part === "." || part === ".." || /[\\/\u0000-\u001f]/.test(part))) return null;
  return parts.join("/");
}

/** One image from the bucket: the file with its type and ETag, «304 Not Modified» when the browser has it, or 404. */
export async function serveImage(request, env, key) {
  if (!key) return new Response("Not found", {status: 404});
  if (!env.IMAGES) return new Response("R2 bucket binding IMAGES is missing", {status: 500});
  const object = await env.IMAGES.get(key, {onlyIf: request.headers});
  if (!object) return new Response("Not found", {status: 404});
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  if (!headers.has("cache-control")) headers.set("cache-control", "public, max-age=86400");
  headers.set("x-content-type-options", "nosniff");
  if (!("body" in object) || !object.body) return new Response(null, {status: 304, headers});
  return new Response(request.method === "HEAD" ? null : object.body, {headers});
}

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: {"content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff"},
});

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      // Work after the answer (the moderator's note in Telegram): the visitor does not wait for it.
      try { return await handleApi(request, env, url, {waitUntil: promise => ctx?.waitUntil(promise)}); }
      catch (error) {
        console.error(error);
        return json({error: "Сервер не зміг прийняти запит. Спробуйте пізніше."}, 500);
      }
    }
    if (url.pathname.startsWith("/images/")) {
      if (!["GET", "HEAD"].includes(request.method)) return new Response("Method not allowed", {status: 405, headers: {allow: "GET, HEAD"}});
      return serveImage(request, env, imageKey(url.pathname.slice("/images/".length)));
    }
    // Anything else that reaches the Worker is a page of the site.
    return env.ASSETS.fetch(request);
  },
};

// ── Visitors' suggestions (/api/suggestions) ────────────────────────────────────────────────────────────────────
// Stored in D1 (binding SUGGESTIONS) until the moderator's local panel takes them (with SUGGESTIONS_TOKEN) into the
// review queue. Protected by Cloudflare Turnstile (TURNSTILE_SECRET) and a limit per visitor, kept as a hash of the
// IP address with a secret: the address itself is not stored.

export const suggestionRateLimits = {hour: 10, day: 30};
/** How long the public list keeps a suggestion: enough for its author to see what became of it. */
export const publicDays = 30;

// The tables are created once per database binding the Worker sees (CREATE … IF NOT EXISTS is safe to repeat).
const schemaReady = new WeakSet();
async function ensureSchema(db) {
  if (schemaReady.has(db)) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS suggestions (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new', payload TEXT NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS suggestions_status ON suggestions (status, created_at)"),
    db.prepare("CREATE TABLE IF NOT EXISTS rate_limits (key TEXT NOT NULL, period TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (key, period))"),
    // When the sources were last checked (the scheduled run on GitHub or npm run sync:local): one row.
    db.prepare("CREATE TABLE IF NOT EXISTS sync_status (id INTEGER PRIMARY KEY CHECK (id = 1), checked_at TEXT NOT NULL)"),
    // The moderator's public explanation of a decision (why a suggestion was changed or rejected), by suggestion.
    db.prepare("CREATE TABLE IF NOT EXISTS suggestion_reasons (id TEXT PRIMARY KEY, reason TEXT NOT NULL)"),
  ]);
  schemaReady.add(db);
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

/** Compares two secrets without stopping at the first difference. */
function sameSecret(a, b) {
  const x = new TextEncoder().encode(String(a));
  const y = new TextEncoder().encode(String(b));
  let difference = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) difference |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return difference === 0;
}

const isModerator = (request, env) => Boolean(env.SUGGESTIONS_TOKEN) &&
  sameSecret(request.headers.get("authorization") ?? "", `Bearer ${env.SUGGESTIONS_TOKEN}`);

/** Counts one more submission of a visitor in this hour and day; false when over the limit. */
async function withinLimits(db, key, now) {
  const periods = [["hour", now.toISOString().slice(0, 13)], ["day", now.toISOString().slice(0, 10)]];
  const counts = await db.batch(periods.map(([name, period]) => db.prepare(
    "INSERT INTO rate_limits (key, period, count) VALUES (?1, ?2, 1) ON CONFLICT (key, period) DO UPDATE SET count = count + 1 RETURNING count",
  ).bind(key, `${name}:${period}`)));
  return periods.every(([name], index) => counts[index].results[0].count <= suggestionRateLimits[name]);
}

/**
 * Asks Cloudflare whether a Turnstile token is good: {success, codes}. The codes (e.g. invalid-input-secret,
 * timeout-or-duplicate) say why not; they are not secret and help to find a wrong setting.
 */
async function turnstileCheck(env, token, ip, fetcher = fetch) {
  if (!token || typeof token !== "string") return {success: false, codes: ["missing-input-response"]};
  const body = new FormData();
  body.append("secret", String(env.TURNSTILE_SECRET).trim());
  body.append("response", token);
  if (ip) body.append("remoteip", ip);
  const response = await fetcher("https://challenges.cloudflare.com/turnstile/v0/siteverify", {method: "POST", body});
  const answer = await response.json().catch(() => ({}));
  return {success: Boolean(answer?.success), codes: Array.isArray(answer?.["error-codes"]) ? answer["error-codes"].map(String) : []};
}

export async function handleApi(request, env, url, {now = new Date(), fetcher = fetch, waitUntil = promise => promise} = {}) {
  if (!env.SUGGESTIONS) return json({error: "Пропозиції тимчасово недоступні."}, 503);
  const db = env.SUGGESTIONS;

  // ── When the sources were last checked: «Долучитися» shows it, so that the catalog does not look abandoned between
  // edits. The check reports itself with the moderator's token; the time is the Worker's own.
  if (url.pathname === "/api/sync-status" && request.method === "GET") {
    await ensureSchema(db);
    const {results} = await db.prepare("SELECT checked_at FROM sync_status WHERE id = 1").all();
    return json({checkedAt: results[0]?.checked_at ?? null});
  }
  if (url.pathname === "/api/sync-status" && request.method === "POST") {
    if (!isModerator(request, env)) return json({error: "Немає доступу."}, 401);
    await ensureSchema(db);
    const checkedAt = now.toISOString();
    await db.prepare("INSERT INTO sync_status (id, checked_at) VALUES (1, ?1) ON CONFLICT (id) DO UPDATE SET checked_at = ?1").bind(checkedAt).run();
    return json({checkedAt});
  }

  if (url.pathname === "/api/suggestions" && request.method === "POST") {
    if (!env.TURNSTILE_SECRET || !env.SUGGESTIONS_TOKEN) return json({error: "Пропозиції тимчасово недоступні."}, 503);
    if (!(request.headers.get("content-type") ?? "").includes("application/json")) return json({error: "Неправильний запит."}, 415);
    const text = await request.text();
    if (text.length > suggestionSizeLimit) return json({error: "Пропозиція завелика."}, 413);
    let input;
    try { input = JSON.parse(text); } catch { return json({error: "Неправильний запит."}, 400); }
    // A field people do not see: only bots fill it in. They get the same answer as everyone, and nothing is stored.
    if (input?.website) return json({id: suggestionNumber()}, 201);
    const checked = checkSuggestion(input);
    if (checked.error) return json({error: checked.error}, 400);
    const ip = request.headers.get("cf-connecting-ip") ?? "";
    const check = await turnstileCheck(env, input.turnstileToken, ip, fetcher);
    if (!check.success) {
      console.error("Turnstile:", check.codes.join(", ") || "no codes");
      const code = check.codes.length ? ` (код: ${check.codes.join(", ")})` : "";
      return json({error: `Не вдалося підтвердити, що ви людина. Оновіть сторінку й спробуйте ще раз${code}.`}, 403);
    }
    await ensureSchema(db);
    const visitor = (await sha256Hex(`${env.SUGGESTIONS_TOKEN}:${ip}`)).slice(0, 32);
    if (!(await withinLimits(db, visitor, now))) return json({error: "Забагато пропозицій поспіль. Спробуйте пізніше."}, 429);
    const id = suggestionNumber();
    await db.prepare("INSERT INTO suggestions (id, created_at, status, payload) VALUES (?1, ?2, 'new', ?3)")
      .bind(id, now.toISOString(), JSON.stringify(checked.suggestion)).run();
    waitUntil(notifyTelegram(env, suggestionNote({id, suggestion: checked.suggestion, title: gameTitleHint(input.gameTitle ?? input.subjectTitle), origin: url.origin}), fetcher));
    return json({id}, 201);
  }

  // The moderator's panel: new suggestions, then «taken» once they are in the local queue.
  if (url.pathname === "/api/suggestions" && request.method === "GET") {
    if (!isModerator(request, env)) return json({error: "Немає доступу."}, 401);
    await ensureSchema(db);
    const {results} = await db.prepare("SELECT id, created_at, payload FROM suggestions WHERE status = 'new' ORDER BY created_at LIMIT 200").all();
    return json({suggestions: results.map(row => ({id: row.id, createdAt: row.created_at, ...JSON.parse(row.payload)}))});
  }
  if (url.pathname === "/api/suggestions/taken" && request.method === "POST") {
    if (!isModerator(request, env)) return json({error: "Немає доступу."}, 401);
    const ids = (await request.json().catch(() => ({})))?.ids;
    if (!Array.isArray(ids) || ids.length > 200 || ids.some(id => typeof id !== "string" || !/^[0-9A-Z]{8}$/.test(id)))
      return json({error: "Неправильний перелік."}, 400);
    await ensureSchema(db);
    if (ids.length) await db.batch(ids.map(id => db.prepare("UPDATE suggestions SET status = 'taken' WHERE id = ?1").bind(id)));
    // Old counters of the limits are no longer needed.
    await db.prepare("DELETE FROM rate_limits WHERE period < ?1").bind(`day:${new Date(now.getTime() - 2 * 86400000).toISOString().slice(0, 10)}`).run();
    return json({taken: ids.length});
  }
  // Public: the recent suggestions and where they stand, for the «Правки» page — number, game, names of the fields,
  // status and time, and the moderator's public explanation of a decision; never the values, the comment or the
  // signature (those wait for the moderator).
  if (url.pathname === "/api/suggestions/public" && request.method === "GET") {
    await ensureSchema(db);
    const since = new Date(now.getTime() - publicDays * 86400000).toISOString();
    const {results} = await db.prepare(`SELECT s.id, s.created_at, s.status, s.payload, r.reason FROM suggestions s
      LEFT JOIN suggestion_reasons r ON r.id = s.id WHERE s.created_at >= ?1 ORDER BY s.created_at DESC LIMIT 100`).bind(since).all();
    const listed = results.map(row => {
      const payload = JSON.parse(row.payload);
      // A new game: only where its page is (the platform), not the address, until the moderator adds it.
      if (payload.kind === "game" || payload.kind === "new_developer") return {ref: row.id, kind: payload.kind, platform: platformFromUrl(payload.url) ?? "website", fields: [],
        status: row.status, createdAt: row.created_at};
      // A claim or a dispute: only that there is one, and about which record — never its kind or text.
      if (payload.kind === "claim" || payload.kind === "dispute" || payload.kind === "material") return {ref: row.id, kind: payload.kind, subjectKind: payload.subjectKind,
        subjectId: payload.subjectId, fields: [], status: row.status, createdAt: row.created_at};
      if (payload.kind === "news") return {ref: row.id, kind: "news", gameId: payload.gameId, fields: [], status: row.status, createdAt: row.created_at};
      if (payload.kind === "developer") return {ref: row.id, kind: "developer", developerId: payload.developerId,
        fields: Object.keys(payload.changes ?? {}), status: row.status, createdAt: row.created_at};
      return {ref: row.id, gameId: payload.gameId, fields: Object.keys(payload.changes ?? (payload.field ? {[payload.field]: ""} : {})),
        status: row.status, createdAt: row.created_at};
    });
    // A decided suggestion with the moderator's public explanation: why it was changed or rejected.
    const suggestions = listed.map((item, index) => {
      const reason = results[index].reason;
      return reason && ["accepted", "rejected"].includes(item.status) ? {...item, reason} : item;
    });
    return new Response(JSON.stringify({suggestions}), {headers: {
      "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=30", "x-content-type-options": "nosniff",
    }});
  }
  // The moderator's panel: the decisions made in the local queue, so that the public list shows them.
  if (url.pathname === "/api/suggestions/decided" && request.method === "POST") {
    if (!isModerator(request, env)) return json({error: "Немає доступу."}, 401);
    const decisions = (await request.json().catch(() => ({})))?.decisions;
    if (!Array.isArray(decisions) || decisions.length > 500 || decisions.some(item =>
      typeof item?.id !== "string" || !/^[0-9A-Z]{8}$/.test(item.id) || !["accepted", "rejected", "taken"].includes(item.status)
      || (item.reason !== undefined && (typeof item.reason !== "string" || cleanExplanation(item.reason).length > explanationLimit))))
      return json({error: "Неправильний перелік."}, 400);
    await ensureSchema(db);
    // "taken" undoes a decision reset in the panel. A suggestion not yet taken stays new.
    // The explanation goes with the decision: a decision without one (or undone) leaves none.
    if (decisions.length) await db.batch(decisions.flatMap(item => {
      const reason = item.status === "taken" ? "" : cleanExplanation(item.reason);
      return [
        db.prepare("UPDATE suggestions SET status = ?2 WHERE id = ?1 AND status != 'new'").bind(item.id, item.status),
        reason
          ? db.prepare("INSERT OR REPLACE INTO suggestion_reasons (id, reason) SELECT ?1, ?2 WHERE EXISTS (SELECT 1 FROM suggestions WHERE id = ?1 AND status != 'new')").bind(item.id, reason)
          : db.prepare("DELETE FROM suggestion_reasons WHERE id = ?1").bind(item.id),
      ];
    }));
    // `reasons`: this Worker keeps the explanations (the panel tells them again to an older one).
    return json({decided: decisions.length, reasons: true});
  }
  return json({error: "Не знайдено."}, 404);
}
