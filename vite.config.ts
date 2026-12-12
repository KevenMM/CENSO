import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
  const isLocalDesktop = process.env.LOCAL_DESKTOP === 'true';

  return {
    base: './',
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        selfDestroying: isLocalDesktop,
        includeAssets: ['pwa-192x192.svg', 'pwa-512x512.svg'],
        manifest: {
          name: 'CENSO — Analisador de Relatórios Escolares',
          short_name: 'CENSO',
          description: 'Sistema offline para gestão, auditoria e análise de relatórios do Censo Escolar (INEP)',
          theme_color: '#0f172a',
          icons: [
            {
              src: 'pwa-192x192.svg',
              sizes: '192x192',
              type: 'image/svg+xml'
            },
            {
              src: 'pwa-512x512.svg',
              sizes: '512x512',
              type: 'image/svg+xml',
              purpose: 'any maskable'
            }
          ]
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,json}'],
          maximumFileSizeToCacheInBytes: 5000000
        }
      })
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            'pdf-vendor': ['jspdf', 'jspdf-autotable'],
            'chart-vendor': ['recharts'],
            'excel-vendor': ['xlsx'],
            'vendor': ['react', 'react-dom', 'lucide-react']
          }
        }
      }
    },
    server: {
      port: 3000,
    },
  };
});
