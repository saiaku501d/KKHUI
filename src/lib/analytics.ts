// Visit statistics and search-engine verification, both switched on by build variables (Cloudflare → the Worker →
// Settings → Build → Variables and secrets), so that local builds and test versions of branches count nothing.
// - PUBLIC_CF_ANALYTICS_TOKEN: Cloudflare Web Analytics — no cookies, no personal data; the token is public by design.
// - PUBLIC_GOOGLE_SITE_VERIFICATION: the content of Google Search Console's «HTML tag» verification.

const buildEnv = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

/** Checks a Web Analytics token (32 hex characters); empty means no statistics. A wrong value stops the build. */
export function analyticsToken(value: string | undefined | null): string {
  const token = String(value ?? '').trim();
  if (token && !/^[0-9a-f]{32}$/i.test(token))
    throw new Error('PUBLIC_CF_ANALYTICS_TOKEN — 32 шістнадцяткові символи з фрагмента Cloudflare Web Analytics ("token": "…").');
  return token;
}

/** Checks a Search Console verification code (letters, digits, «-» and «_»); empty means none. */
export function siteVerification(value: string | undefined | null): string {
  const code = String(value ?? '').trim();
  if (code && !/^[A-Za-z0-9_-]{20,100}$/.test(code))
    throw new Error('PUBLIC_GOOGLE_SITE_VERIFICATION — лише значення content з мета-тегу Google Search Console, без самого тегу.');
  return code;
}

/**
 * Whether this build is the published site: everywhere except Cloudflare's builds of other branches (test versions),
 * whose visits must not be counted.
 */
export const isProductionBuild = (env: Record<string, string | undefined> = buildEnv) =>
  !env.WORKERS_CI_BRANCH || env.WORKERS_CI_BRANCH === 'main';

export const cloudflareAnalyticsToken = isProductionBuild() ? analyticsToken(import.meta.env?.PUBLIC_CF_ANALYTICS_TOKEN) : '';
export const googleSiteVerification = siteVerification(import.meta.env?.PUBLIC_GOOGLE_SITE_VERIFICATION);
