// Where a cover or an avatar is shown from. Covers on Steam's or itch.io's CDN keep their address. The catalog's own
// images — local covers (`/covers/…`, public/covers/) and avatars (`/avatars/…`, public/avatars/), not in git — are
// served from public/ locally, and from the Cloudflare R2 bucket on the published site: PUBLIC_COVERS_BASE is the
// bucket's public address (npm run covers:upload puts both there).
import { encodeKey } from '../../scripts/r2-core.mjs';
import { coverAspect, coverCandidates, frameStyle } from '../../scripts/covers-core.mjs';

/**
 * Where the bucket's images are served from, without a trailing slash; empty when they are served locally.
 * Either a path of the site itself (`/images`: the site's Worker, worker/index.js, reads the bucket) or the bucket's
 * own https address (a custom domain).
 */
export function coversBase(value: string | undefined | null): string {
  const base = String(value ?? '').trim().replace(/\/+$/, '');
  if (!base) return '';
  if (base.startsWith('/')) {
    if (!/^(\/[a-z0-9_-]+)+$/i.test(base)) throw new Error(`PUBLIC_COVERS_BASE як шлях сайту — на кшталт /images. Зараз: ${base}`);
    return base;
  }
  const url = URL.parse(base);
  if (!url || url.protocol !== 'https:' || url.search || url.hash || url.username || url.password)
    throw new Error(`PUBLIC_COVERS_BASE має бути шляхом сайту (/images) або адресою https без параметрів, як-от https://images.example.com. Зараз: ${base}`);
  return base;
}

/** Whether an image is one of the catalog's own files (local covers and avatars), served from the bucket when published. */
export const isLocalImage = (path: string) => path.startsWith('/covers/') || path.startsWith('/avatars/');

export function coverUrl(cover: string | null | undefined, base: string): string | null {
  if (!cover) return null;
  if (!base || !isLocalImage(cover)) return cover;
  return `${base}/${encodeKey(cover.slice(1))}`;
}

const configured = coversBase(import.meta.env?.PUBLIC_COVERS_BASE);
const buildEnv = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
// Cloudflare builds (Workers Builds: WORKERS_CI, or Pages: CF_PAGES) have no public/covers/ or public/avatars/: these
// images come from the bucket. Until it is set up, COVERS_WITHOUT_R2=1 leaves them out on purpose (those games show
// another source or the title placeholder); with neither, the build stops rather than publish empty images unnoticed.
const onCloudflare = Boolean(buildEnv.WORKERS_CI || buildEnv.CF_PAGES);
const withoutBucket = !configured && (onCloudflare || buildEnv.COVERS_WITHOUT_R2 === '1');
if (withoutBucket && buildEnv.COVERS_WITHOUT_R2 !== '1')
  throw new Error('Збірка на Cloudflare: задай змінну збірки PUBLIC_COVERS_BASE=/images (зображення з бакета R2 через Worker сайту, прив\'язка IMAGES) ' +
    'або, поки R2 не налаштовано, COVERS_WITHOUT_R2=1 — тоді локальних обкладинок на сайті не буде.');
/** Whether local covers and avatars are shown on this build: not on Cloudflare without the bucket. */
export const localCoversShown = !withoutBucket;

/** A cover's address on this build of the site. */
export const siteCoverUrl = (cover: string | null | undefined) => coverUrl(cover, configured);

/**
 * A developer's avatar on this build: a local one (`/avatars/…`) from the bucket, or nothing on a build without the
 * bucket (the page shows the initial instead); an avatar elsewhere keeps its address.
 */
export function siteAvatarUrl(avatar: string | null | undefined, base = configured, showLocal = localCoversShown): string | null {
  if (!avatar) return null;
  if (avatar.startsWith('/avatars/') && !showLocal) return null;
  return coverUrl(avatar, base);
}

export type Covers = {
  local?: string; steam?: string; itch?: string; use?: 'local' | 'steam' | 'itch';
  frames?: Partial<Record<'local' | 'steam' | 'itch', { x: number; y: number; zoom: number }>>;
};

/** The cover frame on every page, as a CSS aspect-ratio. */
export const coverAspectRatio = `${coverAspect.width} / ${coverAspect.height}`;

/**
 * What a page shows for a game's covers: the chosen source first, then the others to fall back on when an image does
 * not load; each with its address on this build and its framing.
 */
export function siteCoverCandidates(covers: Covers | null | undefined, base = configured, showLocal = localCoversShown) {
  const shown = covers && !showLocal ? { ...covers, local: undefined } : covers;
  return coverCandidates(shown).map(({ source, url, frame }: { source: string; url: string; frame: { x: number; y: number; zoom: number } }) =>
    ({ source, url: coverUrl(url, base)!, style: frameStyle(frame) }));
}
