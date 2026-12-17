/**
 * Masks fenced code blocks and inline code spans with opaque tokens.
 *
 * Every text rewrite pass (comments, math, callouts, wikilinks, Markdown links,
 * JSX asset rewriting, ESM neutralization) has to leave code samples untouched.
 * Keeping one shared implementation avoids each pass re-inventing fence closing
 * rules and missing inline code.
 */

const FENCE_OPEN = /^\s{0,3}(`{3,}|~{3,})(.*)$/;

/**
 * Masks fenced code blocks and inline code spans reversibly.
 *
 * @param {string} text
 * @returns {{masked:string, restore:(value:string)=>string}}
 */
export function maskCode(text) {
  const blocks = [];
  const token = index => `\u0000de-mask-${index}\u0000`;
  const hide = value => {
    const index = blocks.length;
    blocks.push(value);
    return token(index);
  };

  const lines = String(text).replace(/\r\n/g, '\n').split('\n');
  let fence = null;
  const out = lines.map(line => {
    const match = line.match(FENCE_OPEN);
    if (!fence && match && !(match[1][0] === '`' && match[2].includes('`'))) {
      fence = { marker: match[1][0], length: match[1].length };
      return hide(line);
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
      return hide(line);
    }
    return line;
  });

  // Inline code in the remaining prose. Fenced blocks are already tokens and
  // contain no backticks, so a simple span match cannot swallow them.
  const joined = out.join('\n').replace(/(`+)([\s\S]*?)\1/g, match => hide(match));

  return {
    masked: joined,
    restore: value =>
      String(value).replace(/\u0000de-mask-(\d+)\u0000/g, (whole, index) => blocks[Number(index)])
  };
}

/**
 * Blanks out fenced code blocks for non-reversible tag scans (e.g. detecting
 * whether a fragment already has `<ScrollHeader>` or `<ScrollSection>`).
 */
export function maskFencedBlocks(text) {
  const lines = String(text).replace(/\r\n/g, '\n').split('\n');
  let fence = null;
  return lines
    .map(line => {
      const match = line.match(FENCE_OPEN);
      if (!fence && match && !(match[1][0] === '`' && match[2].includes('`'))) {
        fence = { marker: match[1][0], length: match[1].length };
        return '';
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
        return '';
      }
      return line;
    })
    .join('\n');
}
