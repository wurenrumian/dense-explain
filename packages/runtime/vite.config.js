import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { katexWoff2Only } from '../../src/build/katex-woff2.js';

const packageRoot = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(packageRoot, '../..');

/**
 * Modular prebuilt renderer shared by both the CLI and the Obsidian plugin.
 *
 * Instead of bundling 4 overlapping full runtimes (lite/mermaid/math/full),
 * we build 3 non-overlapping IIFE artifacts into one flat directory:
 *  - `core`: React + ScrollApp + MDXComponents + base CSS (`core.js`, `core.css`)
 *  - `math`: KaTeX + woff2-only font CSS (`math.js`, `math.css`)
 *  - `pele`: Pele Mermaid renderer (`pele.js`)
 *
 * Pages load or inline `core` plus only the addons their document actually uses
 * before calling `DenseExplain.mount(code)`. IIFE (not ESM) keeps `file://`
 * pages working in Chrome.
 */
const part = ['core', 'math', 'pele'].includes(process.env.DE_RUNTIME_PART)
  ? process.env.DE_RUNTIME_PART
  : 'core';
const outDir = process.env.DE_RUNTIME_OUT || path.join(packageRoot, 'dist');

const DELEGATES = {
  pele: `function render(...args) {
  const pele = globalThis.__DE_ADDONS__ && globalThis.__DE_ADDONS__.pele;
  if (!pele) throw new Error('Pele addon is not loaded in this page.');
  return pele.render(...args);
}
export { render };
export default { render };
`,
  katex: `const katex = {
  renderToString(...args) {
    const impl = globalThis.__DE_ADDONS__ && globalThis.__DE_ADDONS__.katex;
    if (!impl) throw new Error('KaTeX addon is not loaded in this page.');
    return impl.renderToString(...args);
  }
};
export default katex;
`,
  'katex-css': ''
};

/** Delegates optional renderers in `core` to addon scripts loaded on demand. */
function addonDelegates() {
  const map = {
    pele: 'pele',
    katex: 'katex',
    'katex/dist/katex.min.css': 'katex-css'
  };
  return {
    name: 'dense-explain-addon-delegates',
    enforce: 'pre',
    resolveId(source) {
      return Object.hasOwn(map, source) ? `\0de-addon:${map[source]}` : null;
    },
    load(id) {
      if (!id.startsWith('\0de-addon:')) return null;
      return DELEGATES[id.slice('\0de-addon:'.length)] ?? null;
    }
  };
}

const PARTS = {
  core: {
    entry: path.join(packageRoot, 'src/main.jsx'),
    name: 'DenseExplain',
    js: 'core.js',
    css: 'core.css',
    plugins: [react(), addonDelegates()]
  },
  math: {
    entry: path.join(packageRoot, 'src/addons/math.js'),
    name: 'DenseExplainMathAddon',
    js: 'math.js',
    css: 'math.css',
    plugins: [katexWoff2Only()]
  },
  pele: {
    entry: path.join(packageRoot, 'src/addons/pele.js'),
    name: 'DenseExplainPeleAddon',
    js: 'pele.js',
    css: null,
    plugins: []
  }
};

const spec = PARTS[part];

export default defineConfig({
  root: packageRoot,
  plugins: spec.plugins,
  define: {
    // Vite leaves process.env.NODE_ENV in library builds for the consumer to
    // define; a page opened straight off disk has no `process`.
    'process.env.NODE_ENV': JSON.stringify(
      process.env.DE_RUNTIME_DEV === '1' ? 'development' : 'production'
    )
  },
  esbuild: { jsx: 'automatic' },
  resolve: {
    alias: {
      // Share one component/style implementation with the repo instead of
      // forking it into this package.
      '@de': path.join(repoRoot, 'src')
    }
  },
  build: {
    outDir,
    emptyOutDir: false,
    target: 'es2020',
    minify: process.env.DE_RUNTIME_NO_MINIFY === '1' ? false : 'esbuild',
    cssMinify: part === 'math' ? false : undefined,
    cssCodeSplit: false,
    assetsInlineLimit: 1024 * 1024,
    reportCompressedSize: false,
    lib: {
      entry: spec.entry,
      name: spec.name,
      formats: ['iife'],
      fileName: () => spec.js
    },
    rollupOptions: {
      output: {
        assetFileNames: asset =>
          spec.css && asset.name && asset.name.endsWith('.css')
            ? spec.css
            : 'assets/[name][extname]'
      }
    }
  }
});
