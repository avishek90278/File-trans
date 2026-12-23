import fs from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * Injects the built asset list and build version hash into dist/sw.js
 * so the PWA Service Worker precaches the entire offline bundle on first load.
 */
function airshareSwPlugin(): Plugin {
  return {
    name: 'airshare-sw-precache',
    apply: 'build',
    closeBundle() {
      const distDir = path.resolve(__dirname, 'dist');
      const swPath = path.join(distDir, 'sw.js');
      if (!fs.existsSync(swPath)) return;

      const assets: string[] = ['/', '/index.html', '/manifest.json', '/icon.svg'];
      const collect = (dir: string, prefix = '') => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (entry.name === 'sw.js') continue;
          const full = path.join(dir, entry.name);
          const rel = `${prefix}/${entry.name}`;
          if (entry.isDirectory()) {
            collect(full, rel);
          } else if (/\.(js|css|svg|png|webp|woff2?|html|json)$/i.test(entry.name)) {
            if (!assets.includes(rel)) assets.push(rel);
          }
        }
      };
      collect(distDir);

      const version = `airshare-${Date.now().toString(36)}`;
      let sw = fs.readFileSync(swPath, 'utf8');
      sw = sw.replace(/__CACHE_VERSION__/g, version);
      sw = sw.replace('/*__PRECACHE_ASSETS__*/ []', JSON.stringify(assets));
      fs.writeFileSync(swPath, sw, 'utf8');
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), airshareSwPlugin()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            webrtc: ['peerjs'],
            qr: ['qrcode', 'html5-qrcode'],
            archive: ['fflate'],
          },
        },
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
