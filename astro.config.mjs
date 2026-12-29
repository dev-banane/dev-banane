// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import tailwindcss from '@tailwindcss/vite';

const buildId = {
  name: 'build-id',
  resolveId: (/** @type {string} */ id) => (id === 'virtual:build-id' ? '\0build-id' : undefined),
  load: (/** @type {string} */ id) =>
    id === '\0build-id' ? `export default '${Date.now().toString(36)}'` : undefined,
};

export default defineConfig({
  site: 'https://devjakob.com',
  adapter: cloudflare(),
  redirects: {
    '/work/kclouds': '/work/kclouds-kwater',
    '/work/kwater': '/work/kclouds-kwater',
  },
  build: {
    format: 'file',
  },
  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'viewport',
  },
  vite: {
    plugins: [tailwindcss(), buildId],
    build: {
      assetsInlineLimit: 0,
    },
  },
});
