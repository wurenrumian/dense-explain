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

const FENCE_OPEN = /^\s{0,3}(`{3,}|~{3,})(.*)$/;

/** Masks fenced code blocks and inline code so samples are never rewritten. */
function maskCode(text) {
  const blocks = [];
  const token = index => `\u0000de-mask-${index}\u0000`;
  const lines = text.split('\n');
  let fence = null;
  const out = lines.map(line => {
    const match = line.match(FENCE_OPEN);
    if (!fence && match) {
      fence = { marker: match[1][0], length: match[1].length };
      blocks.push(line);
      return token(blocks.length - 1);
    }
    if (fence) {
      if (
        match &&
        match[1][0] === fence.marker &&
        match[1].length >= fence.length &&
        match[2].trim() === ''
      ) {
        fence = null;
      }
      blocks.push(line);
      return token(blocks.length - 1);
    }
    return line;
  });

  // Inline code inside the remaining prose.
  const joined = out
    .join('\n')
    .replace(/(`+)([\s\S]*?)\1/g, (whole, ticks, body) => {
      // Never swallow a mask token; they contain no backticks so a simple
      // span match is safe.
      blocks.push(`${ticks}${body}${ticks}`);
      return token(blocks.length - 1);
    });

  return { masked: joined, restore: value => value.replace(/\u0000de-mask-(\d+)\u0000/g, (_, i) => blocks[Number(i)]) };
}

/**
 * Splits the inside of `[[...]]`.
 * `target#subpath|alias` — the first unescaped `|` separates the alias, and the
 * first `#` inside the target separates the heading/block reference.
 */
function parseInner(inner) {
  let body = inner;
  let alias = null;
  const pipe = findUnescaped(body, '|');
  if (pipe !== -1) {
    alias = body.slice(pipe + 1).trim();
    body = body.slice(0, pipe);
  }
  const hash = findUnescaped(body, '#');
  const target = (hash === -1 ? body : body.slice(0, hash)).trim();
  const subpath = hash === -1 ? null : body.slice(hash + 1).trim();
  return { target, subpath, alias };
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
  const links = [];
  const assets = [];

  const rewritten = masked.replace(/(!?)\[\[([^\]\n]+)\]\]/g, (whole, bang, inner) => {
    const parsed = parseInner(inner);
    const embed = bang === '!';
    const link = { ...parsed, embed };
    // An embed of a note (`![[Note]]`) is not transcluded: the page keeps the
    // section structure, so it degrades to a plain link to that page.
    const replacement = embed ? resolveAsset?.(link) ?? resolveLink?.(link) : resolveLink?.(link);
    if (replacement == null) return whole;
    if (embed && resolveAsset) assets.push(link);
    else links.push(link);
    return replacement;
  });

  return { markdown: restore(rewritten), links, assets };
}

/** Removes `%%comment%%` (inline and block) — Obsidian keeps them out of preview. */
export function stripObsidianComments(markdown) {
  return String(markdown).replace(/%%[\s\S]*?%%/g, '');
}

import { slugifyHeading } from '../../../../src/model/convert-markdown.js';

/** `[[Note#Heading]]` -> heading id used by the scroll shell. */
export { slugifyHeading as headingId };
