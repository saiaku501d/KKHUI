// @ts-check
import { defineConfig } from 'astro/config';
import { siteUrl } from './scripts/site-url.mjs';

// https://astro.build/config
export default defineConfig({
  // The site's public address (Cloudflare → the Worker → Settings → Build → Variables: SITE_URL=https://<project>.workers.dev).
  // It gives canonical addresses, the sitemap and robots.txt their absolute links; without it they are left out.
  // A wrong value stops the build of main and only warns in a branch's test build (scripts/site-url.mjs).
  site: siteUrl(/** @type {{process: {env: Record<string, string | undefined>}}} */ (/** @type {unknown} */ (globalThis)).process.env),
  // Локальний сервер слухає IPv4: у Windows `localhost` може вести на ::1, а браузер — на 127.0.0.1.
  server: { host: '127.0.0.1' },
});
