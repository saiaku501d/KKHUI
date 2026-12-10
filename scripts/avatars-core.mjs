// Developer avatars kept by the catalog itself: files in public/avatars/ (not in git), shown on the published site
// from the Cloudflare R2 bucket, like the local covers. npm run avatars:download takes the avatars still hosted
// elsewhere (i.postimg.cc) into public/avatars/ and points developers.json at them.
import {createHash} from "node:crypto";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";

export const avatarSizeLimit = 5 * 1024 * 1024;

/** The image format by its first bytes (not by the address or the server's word): jpg, png, webp or gif; null otherwise. */
export function imageTypeOf(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const ascii = (from, to) => String.fromCharCode(...b.subarray(from, to));
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length > 8 && b[0] === 0x89 && ascii(1, 4) === "PNG") return "png";
  if (b.length > 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  if (b.length > 6 && /^GIF8[79]a$/.test(ascii(0, 6))) return "gif";
  return null;
}

/** An avatar hosted outside the catalog that should be taken in: today, i.postimg.cc. */
export const isRemoteAvatar = avatar => typeof avatar === "string" && /^https:\/\/i\.postimg\.cc\//.test(avatar);

/**
 * The local address of an avatar: the developer's slug and the start of the file's hash, so that a changed avatar
 * gets a new address and no browser or cache keeps showing the old one.
 */
export function avatarPath(slug, bytes, type) {
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 10);
  return `/avatars/${slug}-${hash}.${type}`;
}

/**
 * Downloads the remote avatars into publicDir/avatars/ and returns the developers pointing at the local files.
 * A failed avatar keeps its address (and is listed in `failed`); a file already on disk is not written again.
 */
export async function downloadAvatars({developers, publicDir, fetcher = fetch, log = () => {}, pause = () => Promise.resolve()}) {
  const result = {downloaded: [], kept: [], failed: []};
  const next = [];
  let requests = 0;
  for (const developer of developers) {
    if (!isRemoteAvatar(developer.avatar)) { next.push(developer); continue; }
    if (requests++) await pause();
    try {
      const response = await fetcher(developer.avatar, {
        headers: {Accept: "image/*", "User-Agent": "Mozilla/5.0 (catalog of Ukrainian games; avatar backup)"},
        redirect: "follow", signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (!bytes.length) throw new Error("порожній файл");
      if (bytes.length > avatarSizeLimit) throw new Error(`файл понад ${avatarSizeLimit / 1024 / 1024} МБ`);
      const type = imageTypeOf(bytes);
      if (!type) throw new Error("це не зображення JPG, PNG, WebP чи GIF");
      const path = avatarPath(developer.slug, bytes, type);
      const file = join(publicDir, ...path.slice(1).split("/"));
      const existing = await readFile(file).catch(error => error.code === "ENOENT" ? null : Promise.reject(error));
      if (!existing) {
        await mkdir(dirname(file), {recursive: true});
        await writeFile(file, bytes);
      }
      (existing ? result.kept : result.downloaded).push({developer: developer.name, from: developer.avatar, path});
      log(`${developer.name}: ${path}${existing ? " (файл уже є)" : ""}`);
      next.push({...developer, avatar: path});
    } catch (error) {
      result.failed.push({developer: developer.name, from: developer.avatar, error: error.message});
      log(`${developer.name}: не вдалося — ${error.message}`);
      next.push(developer);
    }
  }
  return {developers: next, ...result};
}
