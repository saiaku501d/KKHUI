// The site on Cloudflare Workers: the built pages (dist/) are static assets served by Cloudflare directly, without
// running this code; only /images/… comes here (wrangler.jsonc, assets.run_worker_first). These are the catalog's own
// images — local covers and developer avatars — read from the R2 bucket bound as IMAGES, at the site's own address,
// so no domain of our own and no r2.dev address are needed. Only covers/ and avatars/ are served, only for reading.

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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/images/")) {
      if (!["GET", "HEAD"].includes(request.method)) return new Response("Method not allowed", {status: 405, headers: {allow: "GET, HEAD"}});
      return serveImage(request, env, imageKey(url.pathname.slice("/images/".length)));
    }
    // Anything else that reaches the Worker is a page of the site.
    return env.ASSETS.fetch(request);
  },
};
