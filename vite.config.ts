/// <reference types="vitest" />
import { configDefaults, defineConfig } from 'vitest/config'
import { loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { backendConnectSources, withConnectSources } from './scripts/backend-csp.mjs'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // aether-backend in development: same origin through the proxy, so there is no CORS and
  // the Sanctum session cookie just works. AETHER_API_URL points elsewhere if needed.
  const backend = loadEnv(mode, process.cwd(), '').AETHER_API_URL || 'http://localhost:8000'
  const proxied = { target: backend, changeOrigin: false, xfwd: true }
  // API mode against another origin: the build lets the meta CSP (web and Android) reach it.
  const cspSources = backendConnectSources({ ...loadEnv(mode, process.cwd(), ['VITE_', 'AETHER_CSP_']), ...process.env })
  return {
  server: {
    proxy: {
      '/api': proxied,
      '/sanctum': proxied,
      '/broadcasting': proxied,
    },
  },
  plugins: [
    {
      name: 'flowt-backend-csp',
      transformIndexHtml: (html: string) => html.replace(/(http-equiv="Content-Security-Policy" content=")([^"]*)/, (_m: string, lead: string, csp: string) => lead + withConnectSources(csp, cspSources)),
    },
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/favicon-64.png', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Flowt - Tracker Financiero',
        short_name: 'Flowt',
        lang: 'es',
        description: 'Tracker financiero automatizado con Gemini AI',
        theme_color: '#080a10',
        background_color: '#080a10',
        display: 'standalone',
        orientation: 'portrait',
        scope: '/',
        start_url: '/',
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            // The drawing sits inside the safe zone, on the app's background colour.
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico}'],
        // The 950 kB source logo is still served, but no screen shows it: keep it out of the precache.
        globIgnores: ['**/node_modules/**/*', 'flowt-logo.png', 'landing/**'],
        // The landing is a static page of its own: never answer it with the app shell.
        // Neither may the backend routes the browser navigates to (Google sign-in redirects).
        navigateFallbackDenylist: [/^\/landing/, /^\/(api|sanctum|broadcasting)\//],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true
      }
    })
  ],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react-vendor', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'firebase-auth', test: /node_modules[\\/]@firebase[\\/]auth[\\/]/ },
            { name: 'firebase-firestore', test: /node_modules[\\/]@firebase[\\/]firestore[\\/]/ },
            { name: 'firebase-vendor', test: /node_modules[\\/](@firebase|firebase)[\\/]/ },
          ],
        },
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.tsx',
    // Playwright's end-to-end suite runs on its own (npm run test:e2e).
    // web/ es el front nuevo: tiene su propio package.json, configuración y pruebas.
    exclude: [...configDefaults.exclude, 'e2e/**', 'e2e-backend/**', 'web/**'],
  },
  }
})
