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
import { analyzeMdxSource } from '../../../../src/model/validate-content.js';
import { rewriteObsidianSyntax, stripObsidianComments } from './obsidian-syntax.js';
import { renderPage } from './page-template.js';
import { extractMath, applyMath } from './math.js';
import { extractCallouts } from './callouts.js';

/**
 * @param {string} markdown Note body
 * @param {object} [options]
 * @param {(link:object)=>string|null} [options.resolveLink] Wikilink -> Markdown
 * @param {(link:object)=>string|null} [options.resolveAsset] Embed -> Markdown
 * @param {boolean} [options.plain] Keep structure as-is (no DataTable/Flow upgrades)
 * @returns {Promise<{mdx:string,code:string,title:string,features:{math:boolean,pele:boolean},diagnostics:object[],links:object[],assets:object[]}>}
 */
export async function compileNote(markdown, options = {}) {
  const cleaned = stripObsidianComments(String(markdown).replace(/\r\n/g, '\n'));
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
        remarkPlugins: [remarkGfm]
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
