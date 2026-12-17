/**
 * Obsidian dialect -> plain Markdown.
 *
 * The renderer upstream only speaks GitHub-flavored Markdown: `[[Note]]` and
 * `![[image.png]]` survive as literal text. This module rewrites them before
 * the converter runs, using callbacks for anything that needs vault knowledge
 * (shortest-path resolution, attachment copying). Keeping the vault behind
 * callbacks makes the rewrite a pure function that can be unit tested without
 * Obsidian, and keeps `src/model/convert-markdown.js` free of Obsidian
 * semantics.
 *
 * Two rules the caller controls:
 *  - `resolveLink({ target, subpath, alias, embed })` returns Markdown text for
 *    a `[[...]]`. Returning null keeps the original literal text.
 *  - `resolveAsset({ path, alias, embed })` returns Markdown text for an
 *    embed whose target is a file (image, PDF, audio), or null.
 */

import { maskCode } from '../../../../src/core/code-mask.js';

/**
 * Splits the inside of `[[...]]`.
 * `target#subpath|alias` — the first `|` separates the alias, and the first
 * `#` inside the target separates the heading/block reference. Tables in
 * Obsidian require the pipe to be escaped (`[[Note\|alias]]`), so a backslash
 * immediately before the pipe is treated as the separator, not as part of
 * the target.
 */
function parseInner(inner) {
  let body = inner;
  let alias = null;
  const pipe = body.indexOf('|');
  if (pipe !== -1) {
    let before = body.slice(0, pipe);
    if (before.endsWith('\\')) before = before.slice(0, -1);
    alias = body.slice(pipe + 1).trim();
    body = before;
  }
  const hash = findUnescaped(body, '#');
  const target = (hash === -1 ? body : body.slice(0, hash)).trim();
  const subpath = hash === -1 ? null : body.slice(hash + 1).trim();
  return { target, subpath, alias };
}

/** Public parser for callers that need a wikilink's parts (e.g. definitions). */
export function parseObsidianLink(inner) {
  return parseInner(inner);
}

function findUnescaped(text, char) {
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\\') {
      i += 1;
      continue;
    }
    if (text[i] === char) return i;
  }
  return -1;
}

/**
 * Rewrites Obsidian wikilinks and embeds.
 *
 * @param {string} markdown
 * @param {object} handlers
 * @param {(link:{target:string,subpath:string|null,alias:string|null,embed:boolean})=>string|null} handlers.resolveLink
 * @param {(link:{target:string,subpath:string|null,alias:string|null,embed:boolean})=>string|null} handlers.resolveAsset
 * @returns {{markdown:string, links:object[], assets:object[]}}
 */
export function rewriteObsidianSyntax(markdown, { resolveLink, resolveAsset } = {}) {
  const { masked, restore } = maskCode(String(markdown).replace(/\r\n/g, '\n'));
  // Link reference definitions are Markdown-level targets (`[id]: Note.md` or
  // `[id]: [[Note]]`); a wikilink there is resolved by the Markdown link pass,
  // not turned into an inline `[label](url)` link that would corrupt the
  // definition.
  const definitions = [];
  const hidden = masked.replace(
    /^([ \t]{0,3}\[([^\]\n]+)\]:[ \t]*)(\[\[[^\]\n]+\]\][^\n]*)$/gm,
    (line, _prefix, label, _rest) => {
      if (label.trim().startsWith('^')) return line;
      const index = definitions.length;
      definitions.push(line);
      return `\u0000de-def-${index}\u0000`;
    }
  );
  const restoreDefinitions = value =>
    String(value).replace(
      /\u0000de-def-(\d+)\u0000/g,
      (whole, index) => definitions[Number(index)]
    );
  const links = [];
  const assets = [];

  const rewritten = hidden.replace(/(!?)\[\[([^\]\n]+)\]\]/g, (whole, bang, inner) => {
    const parsed = parseInner(inner);
    const embed = bang === '!';
    const link = { ...parsed, embed };
    // An embed of a note (`![[Note]]`) is not transcluded: the page keeps the
    // section structure, so it degrades to a plain link to that page.
    const replacement = embed ? (resolveAsset?.(link) ?? resolveLink?.(link)) : resolveLink?.(link);
    if (replacement == null) return whole;
    if (embed && resolveAsset) assets.push(link);
    else links.push(link);
    return replacement;
  });

  return { markdown: restore(restoreDefinitions(rewritten)), links, assets };
}

/** Removes `%%comment%%` (inline and block) — Obsidian keeps them out of preview. */
export function stripObsidianComments(markdown) {
  const { masked, restore } = maskCode(String(markdown));
  return restore(masked.replace(/%%[\s\S]*?%%/g, ''));
}

import { slugifyHeading } from '../../../../src/model/convert-markdown.js';

/** `[[Note#Heading]]` -> heading id used by the scroll shell. */
export { slugifyHeading as headingId };
