/// <reference types="vitest" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync } from 'node:fs'

// Version aus package.json als einzige Quelle der Wahrheit (zur Build-Zeit eingefroren).
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8'))

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [
    react(),
    VitePWA({
      // 'prompt': ein neuer Service Worker wartet, bis src/lib/pwaUpdate.ts ihn bei der
      // nächsten Rückkehr in die App aktiviert und neu lädt (nicht mitten in der Bedienung).
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'icon.svg'],
      manifest: {
        name: 'Boulder Challenges',
        short_name: 'Boulder',
        description: 'Tracke Boulder-Challenges mit deiner Crew in Echtzeit.',
        theme_color: '#F4F0E8',
        background_color: '#F4F0E8',
        display: 'fullscreen',
        orientation: 'portrait',
        start_url: '/',
        id: '/',
        lang: 'de',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
      },
      workbox: {
        navigateFallback: '/index.html',
        // Nur woff2 – jeder Browser mit Service Worker kann es; woff wäre doppelt. Die
        // vietnamesischen Schnitte braucht eine deutsche App nicht im Precache (bei Bedarf
        // lädt der Browser sie normal nach).
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        globIgnores: ['**/*-vietnamese-*'],
      },
    }),
  ],
  test: {
    // Nur die eigenen Tests – sonst liefen Tests paralleler Worktrees unter .claude/ mit.
    include: ['src/**/*.test.ts'],
    // Reine Logik-Tests: kein DOM nötig. Wer localStorage braucht, stubbt es (vi.stubGlobal).
    environment: 'node',
    // colors.test.ts liest index.css per ?raw (Token-Kontraste); ohne diesen Eintrag liefert
    // Vitest für CSS-Dateien einen leeren String.
    css: { include: [/src\/index\.css/] },
    globals: true,
  },
})
