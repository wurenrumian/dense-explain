/**
 * Vault note -> standalone page, without a per-document Vite build.
 *
 * The CLI bundles each document with Vite (1.4-4.2s) because content and
 * renderer ship together. Here the renderer is prebuilt (packages/runtime) and
 * only the document is compiled: Markdown -> scroll MDX (the shared converter)
 * -> MDX function body (evaluated in the page) -> HTML shell.
 */

import { compile } from '@mdx-js/mdx';
import remarkGfm from 'remark-gfm';
import { convertMarkdownToScroll } from '../../../../src/model/convert-markdown.js';
import { remarkDataTables } from '../../../../src/model/remark-data-tables.js';
import { analyzeMdxSource } from '../../../../src/model/validate-content.js';
import { rewriteObsidianSyntax, stripObsidianComments } from './obsidian-syntax.js';
import { renderPage } from './page-template.js';
import { extractMath, applyMath } from './math.js';
import { extractCallouts } from './callouts.js';
import { maskCode } from './code-mask.js';

/**
 * MDX files are treated as plain Markdown by the plugin (no JSX/ESM is
 * evaluated). A line starting with `import` or `export` still trips the MDX
 * compiler after conversion, so render the keywords as HTML entities while
 * leaving fenced and inline code untouched. Visually it is the same text
 * ordinary Markdown would show.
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
 * @param {string} markdown Note body
 * @param {object} [options]
 * @param {(link:object)=>string|null} [options.resolveLink] Wikilink -> Markdown
 * @param {(link:object)=>string|null} [options.resolveAsset] Embed -> Markdown
 * @param {boolean} [options.plain] Keep structure as-is (no DataTable/Flow upgrades)
 * @returns {Promise<{mdx:string,code:string,title:string,features:{math:boolean,pele:boolean},diagnostics:object[],links:object[],assets:object[]}>}
 */
export async function compileNote(markdown, options = {}) {
  const cleaned = neutralizeMdxModuleLines(
    stripObsidianComments(String(markdown).replace(/\r\n/g, '\n'))
  );
  const { markdown: rewritten, links, assets } = rewriteObsidianSyntax(cleaned, {
    resolveLink: options.resolveLink,
    resolveAsset: options.resolveAsset
  });
  // Callouts are lifted out as Markdown + token tags, so their content still
  // goes through the normal converter (and math extraction) before the JSX
  // tags are put back.
  const callouts = extractCallouts(rewritten);
  // Math is lifted out before conversion so the converter cannot escape the
  // braces in `\frac{a}{b}`, and spliced back in as components afterwards.
  const math =
    options.math === false ? { markdown: callouts.markdown, items: [] } : extractMath(callouts.markdown);
  let mdx = convertMarkdownToScroll(math.markdown, { plain: Boolean(options.plain) });
  if (math.items.length) mdx = applyMath(mdx, math.items);
  mdx = callouts.restore(mdx);
  const analysis = analyzeMdxSource(mdx);
  let code;
  try {
    code = String(
      await compile(mdx, {
        outputFormat: 'function-body',
        providerImportSource: null,
        remarkPlugins: options.plain ? [remarkGfm] : [remarkGfm, remarkDataTables]
      })
    );
  } catch (error) {
    // Keep the generated MDX around: the caller maps the parser's line back to
    // the note, which is the file the writer can actually fix.
    error.mdx = mdx;
    error.markdown = String(markdown);
    throw error;
  }
  return {
    mdx,
    code,
    title: analysis.title || '未命名笔记',
    features: analysis.features,
    diagnostics: analysis.diagnostics,
    links,
    assets
  };
}

/**
 * True when an MDX source contains top-level ESM lines the function-body
 * compiler cannot execute without a module loader (they are plain text in
 * Markdown fallback mode).
 */
export function hasEsmModuleLines(markdown) {
  const { masked } = maskCode(String(markdown).replace(/\r\n/g, '\n'));
  return /^[ \t]*(?:import|export)\b/m.test(masked);
}

/**
 * Compiles an existing Dense Explain MDX document as real MDX (components
 * preserved) instead of flattening it through the Markdown converter. The
 * document has no imports/exports; those fall back to Markdown handling.
 */
export async function compileMdxNote(source, _options = {}) {
  const mdx = String(source).replace(/\r\n/g, '\n');
  const analysis = analyzeMdxSource(mdx);
  let code;
  try {
    code = String(
      await compile(mdx, {
        outputFormat: 'function-body',
        providerImportSource: null,
        remarkPlugins: [remarkGfm, remarkDataTables]
      })
    );
  } catch (error) {
    error.mdx = mdx;
    error.markdown = String(source);
    throw error;
  }
  return {
    mdx,
    code,
    title: analysis.title || '未命名笔记',
    features: analysis.features,
    diagnostics: analysis.diagnostics,
    links: [],
    assets: []
  };
}

/** Flavour of the prebuilt renderer a document needs. */
export function runtimeFlavour(features = {}) {
  const math = Boolean(features.math);
  const pele = Boolean(features.pele);
  if (math && pele) return 'full';
  if (math) return 'math';
  if (pele) return 'mermaid';
  return 'lite';
}

/**
 * @param {{code:string,title:string,features:object}} compiled
 * @param {{defaults:{skin:string,mode:string,style:string}, runtime:{js:string,css:string}|null, runtimeHref?:string, source?:string, fingerprint?:string}} options
 */
export function buildPage(
  compiled,
  { defaults, runtime = null, runtimeHref = '.', source = '', fingerprint = '' }
) {
  const flavour = runtimeFlavour(compiled.features);
  return renderPage({
    code: compiled.code,
    title: compiled.title,
    flavour,
    defaults,
    runtimeHref,
    source,
    fingerprint,
    inlineRuntime: runtime
  });
}
