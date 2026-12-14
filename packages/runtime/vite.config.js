import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { optionalFeatures } from '../../src/build/optional-features.js';

const packageRoot = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(packageRoot, '../..');

/**
 * The scroll renderer, built once and reused by every page.
 *
 * Unlike the CLI build, content is not part of this bundle: a page loads
 * `runtime.js` and hands it the already-compiled MDX module through
 * `DenseExplain.mount(code)`. That is what turns a per-document Vite build
 * (1.4-4.2s) into per-document string assembly.
 *
 * IIFE (not ESM) on purpose: Chrome refuses to load ES modules from `file://`
 * pages, and the plugin opens pages straight off disk.
 *
 * Two flavours are built because one bundle cannot be trimmed per page:
 *  - `lite`: no KaTeX, no Pele. Markdown direct conversion never emits <Math>
 *    or <Mermaid>, so this is the default for vault notes.
 *  - `mermaid`: adds Pele for notes whose ```mermaid fences became <Mermaid>.
 *    KaTeX stays stubbed: `.md` direct conversion never upgrades `$$` to
 *    <Math>, and KaTeX's inlined woff2 payload is ~1.4 MB.
 */
const flavour = ['mermaid', 'math', 'full'].includes(process.env.DE_RUNTIME_FLAVOUR)
  ? process.env.DE_RUNTIME_FLAVOUR
  : 'lite';
const outDir = process.env.DE_RUNTIME_OUT || path.join(packageRoot, 'dist', flavour);
const features = {
  math: flavour === 'math' || flavour === 'full',
  pele: flavour === 'mermaid' || flavour === 'full'
};

export default defineConfig({
  root: packageRoot,
  plugins: [react(), optionalFeatures()],
  define: {
    __ATLAS_FEATURES__: JSON.stringify(features),
    // Vite leaves process.env.NODE_ENV in library builds for the consumer to
    // define; a page opened straight off disk has no `process`.
    'process.env.NODE_ENV': JSON.stringify(
      process.env.DE_RUNTIME_DEV === '1' ? 'development' : 'production'
    )
  },
  esbuild: { jsx: 'automatic' },
  resolve: {
    alias: {
      // Share one component/样式 implementation with the repo instead of
      // forking it into this package.
      '@de': path.join(repoRoot, 'src')
    }
  },
  build: {
    outDir,
    emptyOutDir: true,
    target: 'es2020',
    minify: process.env.DE_RUNTIME_NO_MINIFY === '1' ? false : 'esbuild',
    cssCodeSplit: false,
    reportCompressedSize: false,
    lib: {
      entry: path.join(packageRoot, 'src/main.jsx'),
      name: 'DenseExplain',
      formats: ['iife'],
      fileName: () => 'runtime.js'
    },
    rollupOptions: {
      output: {
        assetFileNames: asset => (asset.name && asset.name.endsWith('.css') ? 'runtime.css' : 'assets/[name][extname]')
      }
    }
  }
});
