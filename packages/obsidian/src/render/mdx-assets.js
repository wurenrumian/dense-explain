/**
 * Local image sources inside MDX documents.
 *
 * Obsidian's reading view resolves `./assets/fig.png` against the note's
 * folder, so a Dense Explain document shows its figures inside the vault.
 * The generated page lives outside the vault (and may be exported as a zip or
 * single file), so the same relative path would point at nothing. This pass
 * hands every local JSX `src` attribute to a resolver; returning a copied
 * `_assets/…` URL rewrites the tag before compilation, returning null leaves
 * it untouched. Keeping the vault behind a callback leaves this module free of
 * Obsidian imports, like the other render passes.
 */

import { maskCode } from './code-mask.js';

// An opening/self-closing JSX tag. Quoted attribute values may contain `>`, so
// the attribute body is matched as a sequence of quoted strings or bare chars.
const JSX_TAG = /<([A-Za-z][\w.]*)((?:"[^"]*"|'[^']*'|[^>"'])*)\/?>/g;

// `src="…"`, `src='…'`, `src={"…"}` and `src={'…'}`. Template literals with
// interpolation are left alone: they are expressions, not fixed paths.
const SRC_ATTR = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*(?:"([^"]*)"|'([^']*)')\s*\})/;

/**
 * @param {string} markdown MDX source
 * @param {{resolve:(src:string)=>Promise<string|null>|string|null}} options
 *   `resolve` receives the raw attribute value and returns the replacement URL
 *   (or null to keep the original tag).
 * @returns {Promise<string>}
 */
export async function rewriteMdxAssetSources(markdown, { resolve } = {}) {
  const source = String(markdown).replace(/\r\n/g, '\n');
  if (!resolve) return source;
  const { masked, restore } = maskCode(source);
  const matches = [...masked.matchAll(JSX_TAG)];
  if (!matches.length) return source;

  let output = '';
  let last = 0;
  let changed = false;
  for (const match of matches) {
    const tag = match[0];
    const attr = tag.match(SRC_ATTR);
    if (!attr) continue;
    const raw = attr[1] ?? attr[2] ?? attr[3] ?? attr[4];
    if (!raw) continue;
    const url = await resolve(raw);
    if (!url || url === raw) continue;
    const replaced = tag.replace(SRC_ATTR, () => `src="${url}"`);
    output += masked.slice(last, match.index) + replaced;
    last = match.index + tag.length;
    changed = true;
  }
  if (!changed) return source;
  return restore(output + masked.slice(last));
}
