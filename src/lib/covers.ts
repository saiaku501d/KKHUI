// Where a cover is shown from. Covers on Steam's or itch.io's CDN keep their address. Local ones (`/covers/…`, kept
// in public/covers/ and not in git) are served from public/ locally, and from the Cloudflare R2 bucket on the
// published site: PUBLIC_COVERS_BASE is the bucket's public address (npm run covers:upload puts them there).
import { encodeKey } from '../../scripts/r2-core.mjs';

/** The bucket's public address without a trailing slash; empty when covers are served locally. */
export function coversBase(value: string | undefined | null): string {
  const base = String(value ?? '').trim().replace(/\/+$/, '');
  if (!base) return '';
  const url = URL.parse(base);
  if (!url || url.protocol !== 'https:' || url.search || url.hash || url.username || url.password)
    throw new Error(`PUBLIC_COVERS_BASE має бути адресою https без параметрів, як-от https://covers.example.com. Зараз: ${base}`);
  return base;
}

export function coverUrl(cover: string | null | undefined, base: string): string | null {
  if (!cover) return null;
  if (!base || !cover.startsWith('/covers/')) return cover;
  return `${base}/${encodeKey(cover.slice(1))}`;
}

const configured = coversBase(import.meta.env?.PUBLIC_COVERS_BASE);
// Cloudflare Pages builds without public/covers/: without the bucket's address, local covers would be missing.
const buildEnv = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
if (!configured && buildEnv.CF_PAGES)
  throw new Error('Збірка на Cloudflare Pages: задай змінну PUBLIC_COVERS_BASE (публічна адреса бакета R2 з обкладинками).');

/** A cover's address on this build of the site. */
export const siteCoverUrl = (cover: string | null | undefined) => coverUrl(cover, configured);
