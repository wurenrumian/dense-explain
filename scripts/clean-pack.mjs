/**
 * Prepares the npm package for packing.
 *
 * Vite writes its dependency cache to `template/node_modules/.vite` when the
 * template is used (builds, previews, tests). `files: ["template"]` then copies
 * that cache into the tarball — 6.1.0 shipped ~50 cache files and 2.2 MB
 * instead of 43 files / ~150 kB. The cache is disposable, so drop the whole
 * directory before pack and fail loudly if it survives.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cache = path.join(repoRoot, 'packages', 'dense-explain', 'template', 'node_modules');

fs.rmSync(cache, { recursive: true, force: true });

if (fs.existsSync(cache)) {
  console.error(`prepack: could not remove ${path.relative(repoRoot, cache)}`);
  process.exit(1);
}

console.log('prepack: template build cache removed.');
