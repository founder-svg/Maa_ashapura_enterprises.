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

  // 2b. Publish a tiny version manifest used by the boot-time update guard.
  //     It lets a device detect a new bundle even when GitHub Pages serves a
  //     cached HTML document (Cache-Control: max-age=600).
  const compiledIndexPath = path.join(distDir, 'index.html');
  const compiledIndexHtml = fs.readFileSync(compiledIndexPath, 'utf8');
  const bundle = (compiledIndexHtml.match(/assets\/index-[A-Za-z0-9_-]+\.js/) || [null])[0];
  const versionInfo = {
    bundle,
    builtAt: new Date().toISOString(),
    build: process.env.GITHUB_SHA ? process.env.GITHUB_SHA.slice(0, 7) : null
  };
  fs.writeFileSync(path.join(distDir, 'version.json'), `${JSON.stringify(versionInfo, null, 2)}\n`);

  // 3. Clean stale hashed assets in root assets/ and docs/assets/
  fs.rmSync(rootAssets, { recursive: true, force: true });
  fs.rmSync(docsAssets, { recursive: true, force: true });
  fs.mkdirSync(rootAssets, { recursive: true });
  fs.mkdirSync(docsDir, { recursive: true });

  // 4. Copy compiled dist/* to docs/ AND the repo root.
  //    GitHub Pages may serve this repo from `main / (root)`, `main /docs`, or
  //    the Actions artifact. Copying the complete build (not just assets/)
  //    ensures sw.js, manifest.webmanifest and images exist on every path -
  //    a missing sw.js silently disabled the PWA update mechanism.
  fs.cpSync(distDir, docsDir, { recursive: true, force: true });
  fs.cpSync(distDir, root, { recursive: true, force: true });

  // 5. Place compiled production HTML into root index.html, 404.html, and docs/404.html
  //    so GitHub Pages ("main / root" OR "gh-pages" OR GitHub Actions) always serves compiled assets!
  const compiledHtml = path.join(distDir, 'index.html');
  fs.copyFileSync(compiledHtml, rootHtml);
  fs.copyFileSync(compiledHtml, root404);
  fs.copyFileSync(compiledHtml, path.join(docsDir, '404.html'));
  fs.copyFileSync(path.join(distDir, 'version.json'), path.join(root, 'version.json'));
  fs.writeFileSync(path.join(root, '.nojekyll'), '');
  fs.writeFileSync(path.join(docsDir, '.nojekyll'), '');

  console.log('✅ Built and synced compiled bundle to dist/, root index.html, assets/, and docs/ cleanly!');
} catch (err) {
  // Restore index.vite.html -> index.html only if build failed before producing dist
  console.error('❌ Build failed:', err);
  process.exit(1);
}
