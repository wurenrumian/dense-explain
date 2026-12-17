/**
 * Standard Markdown links that point into the vault.
 *
 * Obsidian notes mix `[[wikilinks]]` with plain `![](attachments/a.png)`,
 * `[note](folder/note.md)`, and reference definitions like `[doc]: note.md`.
 * The converter keeps those as-is, which would produce dead paths once the
 * page lands outside the vault, so they are rewritten to copied assets and
 * generated pages before conversion.
 */

import { maskCode } from '../../../../src/core/code-mask.js';

const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;
const IMAGE = /!\[([^\]]*)\]\((<[^<>\n]+>|[^)\s]+)(\s+"[^"]*")?\)/g;
const LINK = /(?<!!)\[([^\]]+)\]\((<[^<>\n]+>|[^)\s]+)(\s+"[^"]*")?\)/g;
const DEFINITION =
  /^([ \t]{0,3}\[([^\]\n]+)\]:[ \t]*)(<[^>\n]+>|\[\[[^\]\n]+\]\]|\S+)([ \t]+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?[ \t]*$/gm;

function unwrapDestination(raw) {
  return raw.startsWith('<') && raw.endsWith('>') ? raw.slice(1, -1) : raw;
}

async function replaceAsync(text, pattern, transform) {
  const matches = [...text.matchAll(pattern)];
  let output = '';
  let last = 0;
  for (const match of matches) {
    output += text.slice(last, match.index);
    output += await transform(match);
    last = match.index + match[0].length;
  }
  return output + text.slice(last);
}

/**
 * @param {string} markdown
 * @param {{resolve:(src:string)=>Promise<string|null>}} options
 *   `resolve` receives the raw destination (angle brackets stripped) and
 *   returns the replacement URL, or null to leave the link untouched. It also
 *   receives Obsidian wikilink syntax when a reference definition points at
 *   one (`[n]: [[Note]]`), because the wikilink pass deliberately skips
 *   definition targets.
 */
export async function rewriteStandardMarkdownLinks(markdown, { resolve }) {
  const { masked, restore } = maskCode(markdown);
  let text = masked;

  text = await replaceAsync(text, IMAGE, async match => {
    const target = unwrapDestination(match[2]);
    if (!target || EXTERNAL.test(target)) return match[0];
    const url = await resolve(target);
    if (!url) return match[0];
    return `![${match[1]}](${url}${match[3] || ''})`;
  });

  // Links are rewritten after images so an image replacement cannot shift a
  // link match; both operate on the current masked text.
  text = await replaceAsync(text, LINK, async match => {
    const target = unwrapDestination(match[2]);
    if (!target || EXTERNAL.test(target)) return match[0];
    const url = await resolve(target);
    if (!url) return match[0];
    return `[${match[1]}](${url}${match[3] || ''})`;
  });

  // Reference definitions: `[id]: B.md` or `[id]: [[B]]`. Footnote definitions
  // (`[^1]: text`) are not link destinations and must stay untouched.
  text = await replaceAsync(text, DEFINITION, async match => {
    const label = match[2].trim();
    if (label.startsWith('^')) return match[0];
    const raw = match[3];
    const target = unwrapDestination(raw);
    if (!target || EXTERNAL.test(target)) return match[0];
    const url = await resolve(target);
    if (!url) return match[0];
    return `${match[1]}${url}${match[4] || ''}`;
  });

  return restore(text);
}
