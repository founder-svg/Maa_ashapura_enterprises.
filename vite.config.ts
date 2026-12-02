import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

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
  build: {
    outDir: 'dist',
    emptyOutDir: true
  },
  server: {
    port: 5173,
    host: true
  }
});
