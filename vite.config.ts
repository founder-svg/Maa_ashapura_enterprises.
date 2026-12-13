import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

// Build stamp shown in the UI so a device can prove which bundle it runs.
const appBuild = (() => {
  let ref = 'dev';
  try {
    ref = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    ref = Date.now().toString(36);
  }
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
  return `${ref} · ${stamp} UTC`;
})();

/**
 * In `vite dev` mode, serve `index.vite.html` (/src/main.tsx) so HMR works
 * seamlessly even while root `index.html` holds the compiled GitHub Pages HTML.
 */
function devEntryHtmlPlugin(): Plugin {
  return {
    name: 'dev-entry-html',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url?.split('?')[0];
        if (url === '/' || url === '/index.html') {
          const viteHtmlPath = path.resolve(process.cwd(), 'index.vite.html');
          if (fs.existsSync(viteHtmlPath)) {
            const rawHtml = fs.readFileSync(viteHtmlPath, 'utf-8');
            const transformed = await server.transformIndexHtml(req.url || '/', rawHtml);
            res.statusCode = 200;
            res.setHeader('Content-Type', 'text/html');
            res.end(transformed);
            return;
          }
        }
        next();
      });
    }
  };
}

export default defineConfig({
  base: './',
  plugins: [devEntryHtmlPlugin(), react()],
  define: {
    __APP_BUILD__: JSON.stringify(appBuild)
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // Phase-2 bundle split: long-cached vendor chunks + lazy views keep
        // first load lean (was one ~1.5MB chunk).
        manualChunks: {
          'react-vendor': ['react', 'react-dom'],
          'supabase-vendor': ['@supabase/supabase-js']
        }
      }
    }
  },
  server: {
    port: 5173,
    host: true
  }
});
