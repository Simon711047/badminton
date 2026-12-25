import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig(({ mode }) => {
  const demo = mode === 'demo'; // 單一檔案的試用版，資料只存在瀏覽器
  return {
    base: './',
    define: { __DEMO__: JSON.stringify(demo) },
    build: { outDir: demo ? 'dist-demo' : 'dist', chunkSizeWarningLimit: 700 },
    publicDir: demo ? false : 'public',
    plugins: [
      react(),
      demo
        ? viteSingleFile()
        : VitePWA({
            registerType: 'autoUpdate',
            includeAssets: ['icon.svg', 'icon-180.png'],
            // 穩定版的離線快取不可以攔截測試版和舊版本的網址
            workbox: { navigateFallbackDenylist: [/\/beta\//, /\/v\/\d+\//] },
            manifest: {
              name: '羽球分隊',
              short_name: '羽球排人',
              lang: 'zh-Hant-TW',
              display: 'standalone',
              start_url: './',
              scope: './',
              background_color: '#f3f5f1',
              theme_color: '#0f5b45',
              icons: [
                { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
                { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
                { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
              ],
            },
          }),
    ],
  };
});
