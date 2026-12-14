/**
 * Obsidian math (`$…$`, `$$…$$`) -> scroll `<Math>` / `<MathBlock>`.
 *
 * The Markdown direct converter deliberately leaves formulas as text; MathJax
 * / LaTeX is an Obsidian convention, not GFM. This is the plugin-layer bridge:
 * it runs before conversion (so the converter never escapes the braces in
 * `\frac{a}{b}`) and splices real components into the generated MDX afterwards.
 *
 * Inline `$` is the risky half: a note can contain money (`$5`) or shell
 * snippets. The heuristic below requires a LaTeX-ish signal and rejects plain
 * numbers, so `$5-$10` stays text while `$O(\log n)$` becomes math.
 */

const FENCE = /^\s{0,3}(`{3,}|~{3,})/;

const token = index => `\u0000de-math-${index}\u0000`;

/** Masks fenced code and inline code so `$` inside samples is never touched. */
function maskCode(text) {
  const stored = [];
  const hide = value => {
    stored.push(value);
    return `\u0000de-math-mask-${stored.length - 1}\u0000`;
  };
  const lines = String(text).split('\n');
  let fence = null;
  const out = lines.map(line => {
    const open = line.match(FENCE);
    if (!fence && open) fence = open[1][0];
    else if (
      fence &&
      open &&
      open[1][0] === fence &&
      open[0].trim().length === open[1].length
    ) {
      fence = null;
      return hide(line);
    }
    if (fence) return hide(line);
    return line.replace(/(`+)([\s\S]*?)\1/g, match => hide(match));
  });
  return {
    masked: out.join('\n'),
    restore: value => value.replace(/\u0000de-math-mask-(\d+)\u0000/g, (_, i) => stored[Number(i)])
  };
}

/**
 * Whether a `$…$` span is more likely math than money or prose.
 * Requires a LaTeX signal; a bare number (`$5`, `$10.99`) is rejected.
 */
export function looksLikeMath(raw) {
  const text = raw.trim();
  if (!text || text.length > 80) return false;
  if (raw !== raw.trim()) return false; // `a $ b $` is not math
  if (/^\d[\d.,:/-]*$/.test(text)) return false; // 5, 10.99, 08:30
  if (/\s{2,}/.test(text)) return false;
  return /[\\^_{}=<>]/.test(text) || /^[A-Za-z][A-Za-z0-9]{0,2}$/.test(text);
}

/**
 * @param {string} markdown
 * @param {{inline?: boolean}} [options]
 * @returns {{markdown:string, items:Array<{token:string,tex:string,display:boolean}>}}
 */
export function extractMath(markdown, { inline = true } = {}) {
  const { masked, restore } = maskCode(String(markdown).replace(/\r\n/g, '\n'));
  const items = [];
  const stash = (tex, display) => {
    const value = token(items.length);
    items.push({ token: value, tex: tex.trim(), display });
    return value;
  };

  // Display math first: `$$…$$`, possibly across lines. A block token must sit
  // on its own line so MDX parses the component as a block, not inline.
  let output = masked.replace(/\$\$([\s\S]+?)\$\$/g, (whole, tex) => {
    if (!tex.trim()) return whole;
    return `\n\n${stash(tex, true)}\n\n`;
  });

  if (inline) {
    output = output.replace(/(?<![\\$])\$([^$\n]+)\$(?!\$)/g, (whole, tex) => {
      if (!looksLikeMath(tex)) return whole;
      return stash(tex, false);
    });
  }

  return { markdown: restore(output), items };
}

/**
 * Replaces the tokens with components after the Markdown converter has done
 * its work. `formula` is passed as a JSON string literal so braces, quotes and
 * newlines survive MDX parsing.
 */
export function applyMath(mdx, items) {
  let output = String(mdx);
  for (const item of items) {
    const tag = item.display ? 'MathBlock' : 'Math';
    output = output.replace(item.token, () => `<${tag} formula={${JSON.stringify(item.tex)}} />`);
  }
  return output;
}
