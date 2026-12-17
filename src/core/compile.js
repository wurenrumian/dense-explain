/**
 * Unified Markdown/MDX compilation pipeline shared by the CLI and the Obsidian
 * plugin.
 *
 * Documents compile to `@mdx-js/mdx` function-body modules (~20-50 ms per page)
 * and mount onto the prebuilt modular runtime (`core` + optional `math`/`pele`),
 * eliminating per-document Vite builds and keeping CLI and Obsidian output
 * identical.
 */

import { compile } from '@mdx-js/mdx';
import remarkGfm from 'remark-gfm';
import { convertMarkdownToScroll } from '../model/convert-markdown.js';
import { remarkDataTables } from '../model/remark-data-tables.js';
import { analyzeMdxSource } from '../model/validate-content.js';
import { maskCode } from './code-mask.js';
import { extractMath, applyMath } from './math.js';
import { extractCallouts } from './callouts.js';

export const RUNTIME_ALL_FILES = ['core.js', 'core.css', 'math.js', 'math.css', 'pele.js'];

/**
 * Neutralizes top-level `import`/`export` lines outside code so plain Markdown
 * text starting with those keywords does not trigger MDX ESM parsing errors.
 */
export function neutralizeMdxModuleLines(markdown) {
  const { masked, restore } = maskCode(String(markdown).replace(/\r\n/g, '\n'));
  const neutralized = masked.replace(
    /^([ \t]*(?:>[ \t]*)*)(import|export)(?=[ \t]|[{(*'"`]|$)/gm,
    (whole, prefix, keyword) => `${prefix}${keyword === 'import' ? '&#105;mport' : '&#101;xport'}`
  );
  return restore(neutralized);
}

/**
 * True when an MDX source contains top-level ESM lines that function-body
 * evaluation cannot execute without a module loader.
 */
export function hasEsmModuleLines(source) {
  const { masked } = maskCode(String(source).replace(/\r\n/g, '\n'));
  return /^[ \t]*(?:import|export)\b/m.test(masked);
}

/**
 * Converts Markdown into scroll MDX using the full shared pipeline:
 * callouts (`> [!type]`) + math (`$…$`/`$$…$$`) + deterministic structural
 * conversion. `--plain` disables all three upgrades.
 *
 * @param {string} markdown
 * @param {{fallbackTitle?:string, plain?:boolean, math?:boolean, callouts?:boolean}} [options]
 * @returns {string}
 */
export function markdownToScrollMdx(
  markdown,
  { fallbackTitle, plain = false, math = !plain, callouts = !plain } = {}
) {
  let working = neutralizeMdxModuleLines(String(markdown).replace(/\r\n/g, '\n'));
  const calloutPass =
    callouts && !plain ? extractCallouts(working) : { markdown: working, restore: value => value };
  working = calloutPass.markdown;

  const mathPass = math && !plain ? extractMath(working) : { markdown: working, items: [] };
  let mdx = convertMarkdownToScroll(mathPass.markdown, {
    fallbackTitle,
    plain: Boolean(plain)
  });
  if (mathPass.items.length) mdx = applyMath(mdx, mathPass.items);
  return calloutPass.restore(mdx);
}

/**
 * Compiles scroll MDX source into an executable function-body module string.
 *
 * @param {string} source
 * @param {{plain?:boolean, analysis?:object, analysisOptions?:object, fallbackTitle?:string}} [options]
 */
export async function compileMdxSource(
  source,
  { plain = false, analysis = null, analysisOptions = {}, fallbackTitle = '未命名笔记' } = {}
) {
  const mdx = String(source).replace(/\r\n/g, '\n');
  const inspected = analysis || analyzeMdxSource(mdx, analysisOptions);
  let code;
  try {
    code = String(
      await compile(mdx, {
        outputFormat: 'function-body',
        providerImportSource: null,
        remarkPlugins: plain ? [remarkGfm] : [remarkGfm, remarkDataTables]
      })
    );
  } catch (error) {
    error.mdx = mdx;
    throw error;
  }
  return {
    mdx,
    code,
    title: inspected.title || fallbackTitle,
    features: inspected.features,
    diagnostics: inspected.diagnostics,
    carrier: inspected.carrier,
    stats: inspected.stats
  };
}

/** Logical flavour label for metadata (`data-flavour`). */
export function runtimeFlavour(features = {}) {
  const math = Boolean(features.math);
  const pele = Boolean(features.pele);
  if (math && pele) return 'full';
  if (math) return 'math';
  if (pele) return 'mermaid';
  return 'lite';
}

/**
 * Ordered list of modular runtime assets needed for a document's features.
 * Addon scripts (`math.js`, `pele.js`) always load before `core.js` so
 * `globalThis.__DE_ADDONS__` is ready before `DenseExplain.mount()` runs.
 */
export function runtimeFilesForFeatures(features = {}) {
  const math = Boolean(features.math);
  const pele = Boolean(features.pele);
  return {
    css: ['core.css', ...(math ? ['math.css'] : [])],
    js: [...(math ? ['math.js'] : []), ...(pele ? ['pele.js'] : []), 'core.js']
  };
}
