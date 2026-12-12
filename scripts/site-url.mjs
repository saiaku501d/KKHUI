// The site's public address for the build (SITE_URL): canonical addresses, the sitemap and robots.txt get their
// absolute links from it. A wrong value in a branch's test build only leaves those out, with a warning in the build
// log; the build of main stops, so the published site never goes out without them.

/** What the value looks like, for the log: the address itself is public, but quotes show stray spaces and the like. */
const shown = value => JSON.stringify(value.length > 120 ? `${value.slice(0, 120)}…` : value);

/**
 * The address to build with, or undefined. `env`: the build's variables (SITE_URL, WORKERS_CI_BRANCH —
 * set by Cloudflare Workers Builds; without it the build is a local or a main one).
 */
export function siteUrl(env, {warn = console.warn} = {}) {
  const raw = env.SITE_URL ?? "";
  const value = raw.trim();
  if (!value) return undefined;
  const url = URL.parse(value);
  if (url && ["https:", "http:"].includes(url.protocol) && url.hostname) return url.href.replace(/\/$/, "");
  const branch = env.WORKERS_CI_BRANCH;
  const problem = `SITE_URL має бути повною адресою сайту, як-от https://khtyva-ihroteka.<субдомен>.workers.dev; зараз ${shown(raw)} (довжина ${raw.length}).`;
  if (!branch || branch === "main") throw new Error(problem);
  warn(`${problem} Тестова збірка гілки ${branch} — без канонічних адрес і мапи сайту.`);
  return undefined;
}
