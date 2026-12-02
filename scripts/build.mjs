import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const root = process.cwd();
const templateHtml = path.join(root, 'index.vite.html');
const rootHtml = path.join(root, 'index.html');
const root404 = path.join(root, '404.html');
const distDir = path.join(root, 'dist');
const rootAssets = path.join(root, 'assets');
const docsDir = path.join(root, 'docs');
const docsAssets = path.join(docsDir, 'assets');

// 1. Ensure Vite compiles from source entrypoint index.vite.html
if (fs.existsSync(templateHtml)) {
  fs.copyFileSync(templateHtml, rootHtml);
}

try {
  // 2. Run TypeScript check + Vite build via npm script
  execSync('npm run build:raw', { stdio: 'inherit' });

  // 3. Clean stale hashed assets in root assets/ and docs/assets/
  fs.rmSync(rootAssets, { recursive: true, force: true });
  fs.rmSync(docsAssets, { recursive: true, force: true });
  fs.mkdirSync(rootAssets, { recursive: true });
  fs.mkdirSync(docsDir, { recursive: true });

  // 4. Copy compiled dist/* to docs/ and assets/
  fs.cpSync(distDir, docsDir, { recursive: true, force: true });
  fs.cpSync(path.join(distDir, 'assets'), rootAssets, { recursive: true, force: true });

  // 5. Place compiled production HTML into root index.html, 404.html, and docs/404.html
  //    so GitHub Pages ("main / root" OR "gh-pages" OR GitHub Actions) always serves compiled assets!
  const compiledHtml = path.join(distDir, 'index.html');
  fs.copyFileSync(compiledHtml, rootHtml);
  fs.copyFileSync(compiledHtml, root404);
  fs.copyFileSync(compiledHtml, path.join(docsDir, '404.html'));
  fs.writeFileSync(path.join(root, '.nojekyll'), '');
  fs.writeFileSync(path.join(docsDir, '.nojekyll'), '');

  console.log('✅ Built and synced compiled bundle to dist/, root index.html, assets/, and docs/ cleanly!');
} catch (err) {
  // Restore index.vite.html -> index.html only if build failed before producing dist
  console.error('❌ Build failed:', err);
  process.exit(1);
}
