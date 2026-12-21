/**
 * Unified HTML page shell shared by the CLI, `serve` mode and the Obsidian
 * plugin.
 *
 * Handles:
 *  - `<meta name="generator" content="dense-explain">` and optional source/hash
 *    metadata
 *  - anti-flash appearance boot script (reading the single skins/styles source
 *    of truth from `src/model/skins.js`)
 *  - modular runtime assets (`core` + optional `math` / `pele`), either linked
 *    from a directory or inlined for single-file portability
 *  - mounting the precompiled MDX function-body module via `DenseExplain.mount`
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { SKINS, COMPONENT_STYLES, normalizeSkin, normalizeStyle } from '../model/skins.js';
import { runtimeFlavour, runtimeFilesForFeatures } from './runtime-manifest.js';

export const PAGE_SHELL_VERSION = 6;
export const CLI_APPEARANCE_KEY = 'concept_atlas_appearance';
export const CLI_LEGACY_APPEARANCE_KEY = 'concept_atlas_scroll_theme';
export const OBSIDIAN_APPEARANCE_KEY = 'dense_explain_obsidian_appearance';

const FONTS =
  '<link rel="preconnect" href="https://fonts.googleapis.com">\n' +
  '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n' +
  '<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;700&family=Lora:ital,wght@0,500;0,600;0,700;1,400&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Noto+Serif+SC:wght@500;600;700;900&display=swap" rel="stylesheet">';

const SKIN_IDS = SKINS.map(skin => skin.id);
const STYLE_IDS = COMPONENT_STYLES.map(style => style.id);

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * JSON that is safe inside a `<script>` element: `<` and line separators are
 * escaped so a document containing `</script>` or U+2028 cannot break out.
 */
export function scriptSafeJson(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** Prevents an inline JS bundle from prematurely closing its `<script>` tag. */
export function escapeInlineScript(code) {
  return String(code).replace(/<\/(script)/gi, '<\\/$1');
}

/** Prevents an inline CSS bundle from prematurely closing its `<style>` tag. */
export function escapeInlineStyle(css) {
  return String(css).replace(/<\/(style)/gi, '<\\/$1');
}

function appearanceBoot({ skin, mode, style, storageKey, legacyKey }) {
  const safeSkin = normalizeSkin(skin) || 'aurora';
  const safeStyle = normalizeStyle(style) || 'manuscript';
  const safeMode = ['light', 'dark', 'system'].includes(mode) ? mode : 'system';

  return `<script>
(function () {
  var doc = document.documentElement;
  var stored = null;
  var legacy = null;
  try {
    stored = JSON.parse(localStorage.getItem(${JSON.stringify(storageKey)}) || 'null');${
      legacyKey ? `\n    legacy = localStorage.getItem(${JSON.stringify(legacyKey)});` : ''
    }
  } catch (e) {}
  var skin = '${safeSkin}';
  var mode = '${safeMode}';
  var style = '${safeStyle}';
  var skins = ${JSON.stringify(SKIN_IDS)};
  var styles = ${JSON.stringify(STYLE_IDS)};
  var systemDark = false;
  try { systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches; } catch (e) {}
  if (stored && (stored.mode === 'light' || stored.mode === 'dark' || stored.mode === 'system')) {
    mode = stored.mode;
  } else if (mode !== 'light' && mode !== 'dark' && mode !== 'system') {
    mode = legacy === 'light' || legacy === 'dark' ? legacy : 'system';
  }
  if (stored && skins.indexOf(stored.skin) >= 0) skin = stored.skin;
  if (stored && styles.indexOf(stored.style) >= 0) style = stored.style;
  doc.setAttribute('data-skin', skin);
  doc.setAttribute('data-theme', mode === 'system' ? (systemDark ? 'dark' : 'light') : mode);
  doc.setAttribute('data-style', style);
})();
</script>`;
}

/**
 * Renders a complete HTML document for a precompiled MDX module.
 *
 * @param {object} options
 * @param {string} options.code Compiled MDX function-body string
 * @param {string} options.title Page `<title>`
 * @param {{math?:boolean, pele?:boolean}} [options.features]
 * @param {{skin?:string, mode?:string, style?:string}} [options.defaults]
 * @param {string} [options.runtimeHref] Base URL/path for external runtime files
 * @param {Record<string,string>|null} [options.inlineRuntime] Map of filename -> file text when inlining
 * @param {string} [options.appearanceStorageKey]
 * @param {string|null} [options.legacyAppearanceKey]
 * @param {boolean} [options.showModeOptions=true] Show the 明暗 three-mode group (system/light/dark)
 * @param {string} [options.extraCss] Raw `<style>...</style>` or CSS rules appended after runtime styles
 * @param {string} [options.extraBodyScripts] Optional raw HTML appended at the end of `<body>`
 * @param {string[]} [options.headComments] Optional HTML comments placed inside `<head>`
 * @param {string} [options.source] Optional source note path metadata (Obsidian)
 * @param {string} [options.fingerprint] Optional cache fingerprint metadata (Obsidian)
 */
export function renderPageHtml({
  code,
  title = 'Dense Explain',
  features = {},
  defaults = {},
  runtimeHref = '.',
  inlineRuntime = null,
  appearanceStorageKey = CLI_APPEARANCE_KEY,
  legacyAppearanceKey = null,
  showModeOptions = true,
  extraCss = '',
  extraBodyScripts = '',
  headComments = [],
  source = '',
  fingerprint = ''
}) {
  const flavour = runtimeFlavour(features);
  const { css: cssFiles, js: jsFiles } = runtimeFilesForFeatures(features);
  const baseHref = String(runtimeHref || '.').replace(/\/+$/, '');
  const prefix = baseHref ? `${baseHref}/` : '';

  const headAssets = inlineRuntime
    ? cssFiles
        .map(
          name =>
            `<style data-de-runtime="${name}">${escapeInlineStyle(inlineRuntime[name] || '')}</style>`
        )
        .join('\n')
    : cssFiles
        .map(name => `<link rel="stylesheet" href="${escapeHtml(`${prefix}${name}`)}">`)
        .join('\n');

  const bodyAssets = inlineRuntime
    ? jsFiles
        .map(
          name =>
            `<script data-de-runtime="${name}">${escapeInlineScript(inlineRuntime[name] || '')}</script>`
        )
        .join('\n')
    : jsFiles.map(name => `<script src="${escapeHtml(`${prefix}${name}`)}"></script>`).join('\n');

  const safeMode = ['light', 'dark', 'system'].includes(defaults.mode) ? defaults.mode : 'system';
  const mountOptions = {
    defaultMode: safeMode,
    appearanceStorageKey,
    showModeOptions: showModeOptions === true
  };

  const commentsBlock = headComments.length
    ? `${headComments.map(comment => `<!-- ${comment.replace(/-->/g, '--&gt;')} -->`).join('\n')}\n`
    : '';
  const metaSource = source
    ? `<meta name="dense-explain-source" content="${escapeHtml(source)}">\n<meta name="dense-explain-hash" content="${escapeHtml(fingerprint)}">\n`
    : '';
  const extraStyleBlock = extraCss
    ? extraCss.trim().startsWith('<style')
      ? `\n${extraCss.trim()}`
      : `\n<style>\n${extraCss.trim()}\n</style>`
    : '';
  const extraScriptsBlock = extraBodyScripts ? `\n${extraBodyScripts}` : '';

  return `<!doctype html>
<html lang="zh-CN" data-carrier="scroll" data-flavour="${flavour}">
<head>
${commentsBlock}<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="generator" content="dense-explain">
${metaSource}<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Ctext y='.9em' font-size='90'%3E%F0%9F%93%83%3C/text%3E%3C/svg%3E">
<title>${escapeHtml(title)}</title>
${appearanceBoot({
  skin: defaults.skin,
  mode: safeMode,
  style: defaults.style,
  storageKey: appearanceStorageKey,
  legacyKey: legacyAppearanceKey
})}
${FONTS}
${headAssets}${extraStyleBlock}
</head>
<body>
<div id="root"></div>
${bodyAssets}
<script type="application/json" id="de-doc-code">${scriptSafeJson(String(code))}</script>
<script>
(function () {
  var node = document.getElementById('de-doc-code');
  DenseExplain.mount(JSON.parse(node.textContent), ${scriptSafeJson(mountOptions)});
})();
</script>${extraScriptsBlock}
</body>
</html>
`;
}

const runtimeCache = new Map();

/**
 * Loads the prebuilt runtime files needed by `features` from `runtimeRoot`,
 * caching each file in memory per process so batch CLI builds only hit disk once.
 */
export async function loadRuntimeFiles(runtimeRoot, features = {}) {
  const resolved = path.resolve(runtimeRoot);
  const { css, js } = runtimeFilesForFeatures(features);
  const names = [...css, ...js];
  const bundle = {};
  await Promise.all(
    names.map(async name => {
      const key = `${resolved}\u0000${name}`;
      let text = runtimeCache.get(key);
      if (text === undefined) {
        text = await fs.readFile(path.join(resolved, name), 'utf8');
        runtimeCache.set(key, text);
      }
      bundle[name] = text;
    })
  );
  return bundle;
}
