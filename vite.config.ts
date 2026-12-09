import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

// Configuração do bundler Vite e geração do manifesto/Service Worker PWA
// No Android nativo (Capacitor) usamos "vite build --mode android": sem plugin PWA,
// sem manifest.webmanifest e sem sw.js/workbox no APK.
export default defineConfig(({mode}) => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Plugin PWA (apenas web): gera manifest.webmanifest e cache offline Workbox (incluindo WASM/ONNX até 35 MiB)
      ...(mode === 'android'
        ? []
        : [
      VitePWA({
        // Registo do Service Worker é feito manualmente em src/main.tsx (evita duplo registo)
        injectRegister: null,
        registerType: 'autoUpdate',
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'AgroDoença — Diagnóstico Agrícola',
          short_name: 'AgroDoença',
          description: 'Diagnóstico fitossanitário 100% offline-first para Mandioca e Milho.',
          theme_color: '#00602A',
          background_color: '#F6FBF2',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          // Armazena localmente JS, CSS, HTML, ícones, JSONs agronômicos e modelos ONNX/WASM
          globPatterns: ['**/*.{js,css,html,svg,png,json,wasm,onnx,woff2}'],
          navigateFallbackDenylist: [/^\/.*\.zip$/],
          maximumFileSizeToCacheInBytes: 35 * 1024 * 1024,
          runtimeCaching: [
            {
              // Cache persistente para folhas de estilo do Google Fonts
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              // Cache persistente para arquivos de fonte WOFF2
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      })
          ]),
      // Copia assets estáticos de src/assets (se existirem) para a pasta final dist/
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
