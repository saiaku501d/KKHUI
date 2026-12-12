// The catalog's own images added from the panel: a developer's avatar (public/avatars/) or a game's local cover
// (public/covers/). The editor sends the file; it is checked by its bytes, named by the record and the start of
// its hash (a changed image gets a new address, so no browser or cache keeps the old one) and written once.
// What still has to go to Cloudflare R2 is known from data/r2/uploaded.json, which npm run covers:upload keeps.
import {createHash} from "node:crypto";
import {mkdir, readFile, rename, rm, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";
import {avatarSizeLimit, imageTypeOf} from "./avatars-core.mjs";
import {localAvatarKeys, localCoverKeys} from "./r2-core.mjs";
import {slugify} from "./id-utils.mjs";

export const imageKinds = {
  avatar: {folder: "avatars", limit: avatarSizeLimit, label: "Аватар"},
  cover: {folder: "covers", limit: 10 * 1024 * 1024, label: "Обкладинка"},
};

/** A record's slug as the start of a file name: Latin letters, digits and hyphens; «image» when nothing is left. */
export const fileStem = name => slugify(String(name ?? "")).slice(0, 60).replace(/-+$/, "") || "image";

/** The site path of an uploaded image: /avatars/<slug>-<hash>.<type> or /covers/<slug>-<hash>.<type>. */
export function uploadedImagePath(kind, name, bytes, type) {
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 10);
  return `/${imageKinds[kind].folder}/${fileStem(name)}-${hash}.${type}`;
}

const problem = (message, status = 422) => Object.assign(new Error(message), {status});

/** Checks the file and writes it into publicDir (once); returns its site path. */
export async function saveUploadedImage({kind, name, bytes, publicDir}) {
  const spec = Object.hasOwn(imageKinds, kind) ? imageKinds[kind] : null;
  if (!spec) throw problem("Невідомий вид зображення.");
  if (!bytes?.length) throw problem("Порожній файл.");
  if (bytes.length > spec.limit) throw problem(`${spec.label}: файл понад ${spec.limit / 1024 / 1024} МБ.`, 413);
  const type = imageTypeOf(bytes);
  if (!type) throw problem(`${spec.label}: це не зображення JPG, PNG, WebP чи GIF.`, 415);
  const path = uploadedImagePath(kind, name, bytes, type);
  const file = join(publicDir, ...path.slice(1).split("/"));
  const existing = await readFile(file).catch(error => error.code === "ENOENT" ? null : Promise.reject(error));
  if (!existing) {
    await mkdir(dirname(file), {recursive: true});
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      await writeFile(tmp, bytes, {flag: "wx"});
      await rename(tmp, file);
    } finally { await rm(tmp, {force: true}); }
  }
  return {path, existed: Boolean(existing)};
}

export const uploadedManifestPath = "data/r2/uploaded.json";
const md5 = bytes => createHash("md5").update(bytes).digest("hex");

/** What R2 has, as npm run covers:upload last saw it: {key: md5}. Empty when it has not run on this computer. */
export const readUploadedManifest = file => readFile(file, "utf8").then(JSON.parse, error => error.code === "ENOENT" ? {} : Promise.reject(error));

/** Remembers the keys now in R2 with their contents (after npm run covers:upload). */
export async function rememberUploaded(file, entries) {
  const next = {...await readUploadedManifest(file), ...entries};
  await mkdir(dirname(file), {recursive: true});
  await writeFile(file, JSON.stringify(Object.fromEntries(Object.entries(next).sort()), null, 2) + "\n");
}

/**
 * The catalog's own images (local covers and avatars the data points at) whose file is here but not yet in R2 as it
 * is: the site would show a placeholder until npm run covers:upload puts them there.
 */
export async function pendingUploads({games, developers, publicDir, manifest}) {
  const pending = [];
  for (const key of [...localCoverKeys(games), ...localAvatarKeys(developers)]) {
    const bytes = await readFile(join(publicDir, ...key.split("/"))).catch(error => error.code === "ENOENT" ? null : Promise.reject(error));
    if (bytes && manifest[key] !== md5(bytes)) pending.push(key);
  }
  return pending;
}

export {md5 as imageChecksum};
