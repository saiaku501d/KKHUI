// Cloudflare Pages Function: the catalog's own images (local covers and developer avatars) from the R2 bucket, at the
// site's own address — /images/covers/… and /images/avatars/… — so no domain of our own and no r2.dev address are
// needed. The bucket is bound to the Pages project as IMAGES (Settings → Bindings → R2 bucket).
// Only these two folders are served, only for reading; everything else is 404.

/** The object key of a request path, e.g. ["avatars", "studio-1a2b.png"] → "avatars/studio-1a2b.png"; null if not allowed. */
export function imageKey(path) {
  const parts = (Array.isArray(path) ? path : [path]).map(part => String(part ?? ""));
  if (parts.length < 2 || !["covers", "avatars"].includes(parts[0])) return null;
  if (parts.some(part => !part || part === "." || part === ".." || /[\\\u0000-\u001f]/.test(part))) return null;
  return parts.join("/");
}

async function serve({request, params, env}, withBody) {
  const key = imageKey(params.path);
  if (!key) return new Response("Not found", {status: 404});
  if (!env.IMAGES) return new Response("R2 bucket binding IMAGES is missing", {status: 500});
  // A browser that already has this file gets «304 Not Modified» instead of the file again.
  const object = await env.IMAGES.get(key, {onlyIf: request.headers});
  if (!object) return new Response("Not found", {status: 404});
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  if (!headers.has("cache-control")) headers.set("cache-control", "public, max-age=86400");
  headers.set("x-content-type-options", "nosniff");
  if (!("body" in object) || !object.body) return new Response(null, {status: 304, headers});
  return new Response(withBody ? object.body : null, {headers});
}

export const onRequestGet = context => serve(context, true);
export const onRequestHead = context => serve(context, false);
