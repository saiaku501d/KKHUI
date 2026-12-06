// @ts-check
import { defineConfig } from 'astro/config';

// https://astro.build/config
export default defineConfig({
  // Локальний сервер слухає IPv4: у Windows `localhost` може вести на ::1, а браузер — на 127.0.0.1.
  server: { host: '127.0.0.1' },
});
