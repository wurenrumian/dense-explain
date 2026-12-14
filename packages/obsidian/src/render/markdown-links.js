/**
 * Standard Markdown links that point into the vault.
 *
 * Obsidian notes mix `[[wikilinks]]` with plain `![](attachments/a.png)` and
 * `[note](folder/note.md)`. The converter keeps those as-is, which would produce
 * dead paths once the page lands outside the vault, so they are rewritten to
 * copied assets and generated pages before conversion.
 */

const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;
const FENCE = /^\s{0,3}(`{3,}|~{3,})/;

/** Masks fenced blocks so samples and code are never rewritten. */
function splitCodeFences(markdown) {
  const chunks = [];
  let buffer = '';
  let fence = null;
  for (const line of String(markdown).split('\n')) {
    const match = line.match(FENCE);
    if (!fence && match) fence = match[1][0];
    buffer += line + '\n';
    if (fence && match && match[1][0] === fence && match[0].trim().length === match[1].length) {
      // Closing fence: keep the finished fence out of the rewrite pass.
      chunks.push({ code: true, text: buffer });
      buffer = '';
      fence = null;
    }
  }
  if (buffer) chunks.push({ code: fence !== null, text: buffer });
  return chunks;
}

/**
 * @param {string} markdown
 * @param {{resolve:(src:string)=>Promise<string|null>}} options
 *   `resolve` receives the raw destination and returns the replacement URL, or
 *   null to leave the link untouched.
 */
export async function rewriteStandardMarkdownLinks(markdown, { resolve }) {
  const chunks = splitCodeFences(markdown);
  for (const chunk of chunks) {
    if (chunk.code) continue;

    const images = [...chunk.text.matchAll(/!\[([^\]]*)\]\(([^)\s]+)(\s+"[^"]*")?\)/g)];
    for (const match of images) {
      if (!match[2] || EXTERNAL.test(match[2])) continue;
      const url = await resolve(match[2]);
      if (!url) continue;
      chunk.text = chunk.text.replace(match[0], () => `![${match[1]}](${url}${match[3] || ''})`);
    }

    // Links are rewritten after images so an image replacement cannot shift a
    // link match; both operate on the current chunk text.
    const links = [...chunk.text.matchAll(/(?<!!)\[([^\]]+)\]\(([^)\s]+)(\s+"[^"]*")?\)/g)];
    for (const match of links) {
      if (!match[2] || EXTERNAL.test(match[2])) continue;
      const url = await resolve(match[2]);
      if (!url) continue;
      chunk.text = chunk.text.replace(match[0], () => `[${match[1]}](${url}${match[3] || ''})`);
    }
  }
  return chunks.map(chunk => chunk.text).join('');
}
