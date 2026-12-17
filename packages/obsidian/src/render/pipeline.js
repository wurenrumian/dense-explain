/**
 * Vault note -> standalone page, backed by the shared `src/core/compile.js`
 * pipeline and prebuilt modular runtime.
 */

import {
  compileMdxSource,
  hasEsmModuleLines,
  markdownToScrollMdx,
  neutralizeMdxModuleLines
} from '@de/core/compile.js';
import { runtimeFilesForFeatures, runtimeFlavour } from '@de/core/runtime-manifest.js';
import { rewriteObsidianSyntax, stripObsidianComments } from './obsidian-syntax.js';
import { renderPage } from './page-template.js';

export { neutralizeMdxModuleLines, hasEsmModuleLines, runtimeFlavour, runtimeFilesForFeatures };

/**
 * Compiles a Markdown vault note (or ESM-containing `.mdx` fallback) through
 * Obsidian syntax preprocessing and the shared scroll compilation pipeline.
 */
export async function compileNote(markdown, options = {}) {
  const cleaned = stripObsidianComments(String(markdown).replace(/\r\n/g, '\n'));
  const {
    markdown: rewritten,
    links,
    assets
  } = rewriteObsidianSyntax(cleaned, {
    resolveLink: options.resolveLink,
    resolveAsset: options.resolveAsset
  });
  const mdx = markdownToScrollMdx(rewritten, {
    plain: Boolean(options.plain),
    math: options.math !== false,
    callouts: !options.plain
  });
  try {
    const compiled = await compileMdxSource(mdx, { plain: Boolean(options.plain) });
    return { ...compiled, links, assets };
  } catch (error) {
    error.markdown = String(markdown);
    throw error;
  }
}

/**
 * Compiles an existing Dense Explain `.mdx` note directly as MDX (preserving
 * all semantic components).
 */
export async function compileMdxNote(source, options = {}) {
  try {
    const compiled = await compileMdxSource(source, { plain: Boolean(options.plain) });
    return { ...compiled, links: [], assets: [] };
  } catch (error) {
    error.markdown = String(source);
    throw error;
  }
}

/**
 * Assembles the final Obsidian HTML page for a compiled document.
 */
export function buildPage(
  compiled,
  { defaults, runtime = null, runtimeHref = 'runtime', source = '', fingerprint = '' }
) {
  return renderPage({
    code: compiled.code,
    title: compiled.title,
    features: compiled.features,
    defaults,
    runtimeHref,
    source,
    fingerprint,
    inlineRuntime: runtime
  });
}
