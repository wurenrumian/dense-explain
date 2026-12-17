import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import mdx from '@mdx-js/rollup';
import { viteSingleFile } from 'vite-plugin-singlefile';
import remarkGfm from 'remark-gfm';
import { normalizeSkin, normalizeStyle } from './src/model/skins.js';
import { remarkDataTables } from './src/model/remark-data-tables.js';
import { optionalFeatures } from './src/build/optional-features.js';
import { katexWoff2Only } from './src/build/katex-woff2.js';
import { inlineLocalAssets } from './src/core/assets.js';

/**
 * Resolves relative image paths on MDX components and markdown images using
 * the shared `inlineLocalAssets` pass (`per-tag inline > --inline-assets > link`).
 */
function inlineMdxAssets() {
  const state = { defaultInline: false };
  return {
    name: 'concept-atlas-inline-assets',
    enforce: 'pre',
    configResolved(config) {
      const raw = (config.define || {}).__ATLAS_INLINE_ASSETS__;
      const value = typeof raw === 'string' ? raw.replace(/^"([\s\S]*)"$/, '$1') : raw;
      state.defaultInline = value === 'true' || value === true;
    },
    transform(code, id) {
      if (!id.endsWith('.mdx')) return null;
      const baseDir = path.dirname(id.split('?')[0]);
      const result = inlineLocalAssets(code, { baseDir, defaultInline: state.defaultInline });
      return result.changed ? { code: result.code, map: null } : null;
    }
  };
}

/** Define values arrive as JSON literals (`"ember"`); unwrap and validate. */
function resolveToken(raw, validate) {
  if (typeof raw !== 'string') return null;
  const value = raw.replace(/^"([\s\S]*)"$/, '$1');
  return validate(value);
}

/** Bakes compile-time appearance defaults into the repository demo HTML. */
function appearanceDefaults() {
  let skin = null;
  let mode = null;
  let style = null;
  return {
    name: 'concept-atlas-appearance-defaults',
    configResolved(config) {
      const define = config.define || {};
      skin = resolveToken(define.__ATLAS_DEFAULT_SKIN__, normalizeSkin);
      mode = resolveToken(define.__ATLAS_DEFAULT_MODE__, value =>
        ['dark', 'light', 'system'].includes(value) ? value : null
      );
      style = resolveToken(define.__ATLAS_DEFAULT_STYLE__, normalizeStyle);
    },
    transformIndexHtml(html) {
      let output = html;
      if (skin) output = output.split('__ATLAS_DEFAULT_SKIN__').join(skin);
      if (mode) output = output.split('__ATLAS_DEFAULT_MODE__').join(mode);
      if (style) output = output.split('__ATLAS_DEFAULT_STYLE__').join(style);
      return output;
    }
  };
}

/** Bakes the per-document `<title>` into the repository demo HTML. */
function pageTitle() {
  let title = null;
  return {
    name: 'concept-atlas-page-title',
    configResolved(config) {
      title = resolveToken(
        config.define && config.define.__ATLAS_PAGE_TITLE__,
        value => value.trim() || null
      );
    },
    transformIndexHtml(html) {
      if (!title) return html;
      const escaped = title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      return html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escaped}</title>`);
    }
  };
}

function plainMode(state) {
  return {
    name: 'concept-atlas-plain-mode',
    configResolved(config) {
      state.plain =
        resolveToken(config.define && config.define.__ATLAS_PLAIN__, value => value === 'true') ===
        true;
    }
  };
}

const plainState = { plain: false };

export default defineConfig({
  plugins: [
    katexWoff2Only(),
    inlineMdxAssets(),
    plainMode(plainState),
    {
      enforce: 'pre',
      ...mdx({
        providerImportSource: null,
        remarkPlugins: [remarkGfm, [remarkDataTables, { enabled: () => !plainState.plain }]]
      })
    },
    react(),
    optionalFeatures(),
    appearanceDefaults(),
    pageTitle(),
    viteSingleFile()
  ],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    reportCompressedSize: false,
    cssMinify: false
  }
});
