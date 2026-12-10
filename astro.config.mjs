// @ts-check
import { defineConfig } from 'astro/config';

// https://astro.build/config
export default defineConfig({
  // The site's public address (Cloudflare Pages → Settings → Environment variables: SITE_URL=https://<project>.pages.dev).
  // It gives canonical addresses, the sitemap and robots.txt their absolute links; without it they are left out.
  site: /** @type {{process: {env: Record<string, string | undefined>}}} */ (/** @type {unknown} */ (globalThis)).process.env.SITE_URL || undefined,
  // Локальний сервер слухає IPv4: у Windows `localhost` може вести на ::1, а браузер — на 127.0.0.1.
  server: { host: '127.0.0.1' },
});
