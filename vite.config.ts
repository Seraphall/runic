import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { imagetools } from 'vite-imagetools';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Relative URLs, so the build also works from a subfolder such as GitHub Pages.
  base: './',
  plugins: [
    react(),
    imagetools(),
    VitePWA({
      // A new version waits for the person to press Reload (src/update.ts).
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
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
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // Everything is saved on install, card art included, so matches work offline.
      workbox: { globPatterns: ['**/*.{js,css,html,webp,woff2}'] },
    }),
  ],
});
