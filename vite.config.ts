import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { imagetools } from 'vite-imagetools';
import { VitePWA } from 'vite-plugin-pwa';

/** Changes whenever the rules, the cards or the online messages do. */
function rulesVersion() {
  const hash = createHash('sha256');
  for (const dir of ['src/game/', 'src/net/']) {
    for (const file of readdirSync(new URL(dir, import.meta.url)).sort()) {
      if (!file.includes('.test.')) hash.update(readFileSync(new URL(dir + file, import.meta.url)));
    }
  }
  return hash.digest('hex').slice(0, 12);
}

export default defineConfig({
  define: { __RULES_VERSION__: JSON.stringify(rulesVersion()) },
  // Relative URLs, so the build also works from a subfolder such as GitHub Pages.
  base: './',
  plugins: [
    react(),
    imagetools(),
    VitePWA({
      // A new version waits for the person to press Reload (src/update.ts).
      registerType: 'prompt',
      includeAssets: ['runic-favicon.svg', 'runic-favicon-48.png', 'runic-apple-touch.png'],
      manifest: {
        name: 'Runic',
        short_name: 'Runic',
        description: 'A card game of four elements',
        display: 'standalone',
        start_url: '.',
        scope: '.',
        background_color: '#1d1a17',
        theme_color: '#1d1a17',
        icons: [
          { src: 'runic-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'runic-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'runic-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // Everything is saved on install, card art included, so matches work offline.
      workbox: { globPatterns: ['**/*.{js,css,html,webp,woff2}'] },
    }),
  ],
});
