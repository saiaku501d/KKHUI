// Cloudflare R2 through its S3-compatible API, without an SDK: a request is signed with AWS Signature Version 4.
// Used to put the catalog's own images (public/covers/ and public/avatars/, not in git) into an R2 bucket.
import {createHash, createHmac} from "node:crypto";
import {readFile} from "node:fs/promises";
import {join} from "node:path";

const sha256 = data => createHash("sha256").update(data).digest("hex");
const hmac = (key, data) => createHmac("sha256", key).update(data).digest();
export const emptyPayloadHash = sha256("");

/** An object key as a URL path: each segment encoded as RFC 3986 (and S3) want, «/» kept. */
export const encodeKey = key => String(key).split("/").map(part => encodeURIComponent(part)
  .replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)).join("/");

/**
 * Headers of a request signed with AWS Signature Version 4: `x-amz-date` and `authorization` added to `headers`.
 * `host` takes part in the signature but is not returned: fetch sends it from the URL.
 */
export function signRequest({method, url, headers = {}, payloadHash = emptyPayloadHash, accessKeyId, secretAccessKey, region, service, date}) {
  const target = new URL(url);
  const amzDate = date.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = amzDate.slice(0, 8);
  const values = {};
  for (const [name, value] of Object.entries({...headers, host: target.host, "x-amz-date": amzDate}))
    values[name.toLowerCase()] = String(value).trim().replace(/\s+/g, " ");
  const names = Object.keys(values).sort();
  const query = [...target.searchParams].map(([name, value]) => [encodeKey(name), encodeKey(value)])
    .sort(([a, x], [b, y]) => a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0).map(pair => pair.join("=")).join("&");
  const canonical = [method, target.pathname || "/", query, names.map(name => `${name}:${values[name]}\n`).join(""), names.join(";"), payloadHash].join("\n");
  const scope = `${day}/${region}/${service}/aws4_request`;
  const key = hmac(hmac(hmac(hmac(`AWS4${secretAccessKey}`, day), region), service), "aws4_request");
  const signature = createHmac("sha256", key).update(["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonical)].join("\n")).digest("hex");
  const {host, ...sent} = values;
  return {...sent, authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`};
}

/** Settings from .env; names of the missing ones in `missing`. */
export function r2Settings(env = process.env) {
  const names = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"];
  const value = name => String(env[name] ?? "").trim();
  return {
    accountId: value("R2_ACCOUNT_ID"), accessKeyId: value("R2_ACCESS_KEY_ID"), secretAccessKey: value("R2_SECRET_ACCESS_KEY"),
    bucket: value("R2_BUCKET"), missing: names.filter(name => !value(name)),
  };
}

/** A bucket: the ETag of an object (null when there is none) and putting one. */
export function r2Client({accountId, accessKeyId, secretAccessKey, bucket}, {fetcher = fetch, now = () => new Date()} = {}) {
  if (!/^[0-9a-f]{32}$/i.test(accountId)) throw new Error("R2_ACCOUNT_ID — 32 шістнадцяткові символи (Account ID у панелі Cloudflare).");
  const base = `https://${accountId}.r2.cloudflarestorage.com/${encodeKey(bucket)}/`;
  const send = (method, key, body = null, headers = {}) => {
    const url = base + encodeKey(key);
    const payloadHash = body ? sha256(body) : emptyPayloadHash;
    const signed = signRequest({method, url, headers: {...headers, "x-amz-content-sha256": payloadHash}, payloadHash,
      accessKeyId, secretAccessKey, region: "auto", service: "s3", date: now()});
    return fetcher(url, {method, headers: signed, body, signal: AbortSignal.timeout(60000)});
  };
  const failure = async (response, what) => new Error(`R2 (${what}) відповів HTTP ${response.status}${
    response.status === 403 ? ": перевір ключі R2 і права токена на цей бакет" : ""}. ${(await response.text().catch(() => "")).slice(0, 200)}`.trim());
  return {
    async etag(key) {
      const response = await send("HEAD", key);
      if (response.status === 404) return null;
      if (!response.ok) throw await failure(response, key);
      return response.headers.get("etag")?.replaceAll('"', "") ?? null;
    },
    async put(key, body, contentType) {
      const response = await send("PUT", key, body, {"content-type": contentType, "cache-control": "public, max-age=86400"});
      if (!response.ok) throw await failure(response, key);
    },
  };
}

const contentTypes = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".avif": "image/avif"};
export const coverContentType = path => contentTypes[/\.[^./]+$/.exec(path.toLowerCase())?.[0] ?? ""] ?? null;

/** Local covers the catalog uses (`covers.local`, `/covers/…`), each once, as their object keys (`covers/…`). */
export function localCoverKeys(games) {
  return [...new Set(games.map(game => game.covers?.local).filter(cover => typeof cover === "string" && cover.startsWith("/covers/")))]
    .map(cover => cover.slice(1)).sort();
}

/** Local avatars the catalog uses (`avatar`, `/avatars/…`), each once, as their object keys (`avatars/…`). */
export function localAvatarKeys(developers = []) {
  return [...new Set(developers.map(developer => developer.avatar).filter(avatar => typeof avatar === "string" && avatar.startsWith("/avatars/")))]
    .map(avatar => avatar.slice(1)).sort();
}

/**
 * Puts the catalog's own images — local covers and avatars — into the bucket: an image whose object already has the
 * same content (S3's ETag of a simple upload is the MD5 of the file) is skipped. With `dryRun` nothing is put.
 * Images missing on disk are listed.
 */
export async function uploadCovers({games, developers = [], publicDir, client, dryRun = false, log = () => {}}) {
  const result = {uploaded: [], unchanged: [], missing: [], unsupported: []};
  for (const key of [...localCoverKeys(games), ...localAvatarKeys(developers)]) {
    const type = coverContentType(key);
    if (!type) { result.unsupported.push(key); continue; }
    let body;
    try { body = await readFile(join(publicDir, key)); }
    catch (error) {
      if (error.code !== "ENOENT") throw error;
      result.missing.push(key);
      continue;
    }
    if (await client.etag(key) === createHash("md5").update(body).digest("hex")) { result.unchanged.push(key); continue; }
    if (!dryRun) await client.put(key, body, type);
    result.uploaded.push(key);
    log(`${dryRun ? "Буде викладено" : "Викладено"}: ${key}`);
  }
  return result;
}
