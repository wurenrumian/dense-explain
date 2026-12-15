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

import { maskCode } from './code-mask.js';

const token = index => `\u0000de-math-${index}\u0000`;

/** Keeps YAML frontmatter out of formula extraction; it becomes attributes. */
function maskFrontmatter(text) {
  const lines = String(text).split('\n');
  if (!lines.length || lines[0].trim() !== '---') return { masked: String(text), restore: v => v };
  let close = -1;
  for (let index = 1; index < lines.length; index += 1) {
    const trimmed = lines[index].trim();
    if (trimmed === '---' || trimmed === '...') {
      close = index;
      break;
    }
  }
  if (close === -1) return { masked: String(text), restore: v => v };
  const block = lines.slice(0, close + 1).join('\n');
  const rest = lines.slice(close + 1).join('\n');
  const marker = '\u0000de-math-fm-0\u0000';
  return {
    masked: rest ? `${marker}\n${rest}` : marker,
    restore: value => String(value).replace(marker, () => block)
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
 * Headings become plain string props (`<ScrollSection title="...">`), where a
 * JSX formula cannot live. Keep the formula's TeX as readable heading text
 * instead of letting a post-conversion component splice break the attribute.
 */
function normalizeHeadingMath(masked) {
  return masked
    .split('\n')
    .map(line => {
      if (!/^[ \t]{0,3}#{1,6}[ \t]+/.test(line)) return line;
      return line
        .replace(/\$\$([\s\S]+?)\$\$/g, (whole, tex) => (tex.trim() ? tex.trim() : whole))
        .replace(/(?<![\\$])\$([^$\n]+)\$(?!\$)/g, (whole, tex) =>
          looksLikeMath(tex) ? tex.trim() : whole
        );
    })
    .join('\n');
}

/**
 * Display math inside a blockquote (`> $$…$$`, also across `>` lines) stays
 * inside the quote: only the `>` markers come off, and the token keeps the
 * quote prefix on its own line.
 */
function extractQuotedDisplayMath(text, stash) {
  const lines = text.split('\n');
  const out = [];
  const prefixPattern = /^[ \t]{0,3}(?:>[ \t]?)+/;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const open = line.match(/^([ \t]{0,3}(?:>[ \t]?)+)\$\$(.*)$/);
    if (!open) {
      out.push(line);
      continue;
    }
    const prefix = open[1];
    const rest = open[2];
    const singleClose = rest.indexOf('$$');
    if (singleClose !== -1) {
      const trailing = rest.slice(singleClose + 2);
      const tex = rest.slice(0, singleClose);
      if (!tex.trim() || trailing.trim() !== '') {
        out.push(line);
        continue;
      }
      out.push(prefix + stash(tex, true));
      continue;
    }

    const parts = [rest];
    let end = -1;
    for (let next = index + 1; next < lines.length; next += 1) {
      const match = lines[next].match(prefixPattern);
      if (!match) break;
      const content = lines[next].slice(match[0].length);
      const close = content.indexOf('$$');
      if (close !== -1) {
        if (content.slice(close + 2).trim() !== '') break;
        parts.push(content.slice(0, close));
        end = next;
        break;
      }
      parts.push(content);
    }
    if (end === -1) {
      out.push(line);
      continue;
    }
    const tex = parts.join('\n');
    if (tex.trim()) out.push(prefix + stash(tex, true));
    else out.push(line);
    index = end;
  }
  return out.join('\n');
}

/**
 * @param {string} markdown
 * @param {{inline?: boolean}} [options]
 * @returns {{markdown:string, items:Array<{token:string,tex:string,display:boolean}>}}
 */
export function extractMath(markdown, { inline = true } = {}) {
  const frontmatter = maskFrontmatter(String(markdown).replace(/\r\n/g, '\n'));
  const { masked, restore: restoreCode } = maskCode(frontmatter.masked);
  const items = [];
  const stash = (tex, display) => {
    const value = token(items.length);
    items.push({ token: value, tex: tex.trim(), display });
    return value;
  };

  let output = normalizeHeadingMath(masked);
  // Blockquote display math first, so the generic pass never pulls it out of
  // the quote by replacing it with blank lines.
  output = extractQuotedDisplayMath(output, stash);
  // Display math: `$$…$$`, possibly across lines. A block token must sit on its
  // own line so MDX parses the component as a block, not inline.
  output = output.replace(/\$\$([\s\S]+?)\$\$/g, (whole, tex) => {
    if (!tex.trim()) return whole;
    return `\n\n${stash(tex, true)}\n\n`;
  });

  if (inline) {
    output = output.replace(/(?<![\\$])\$([^$\n]+)\$(?!\$)/g, (whole, tex) => {
      if (!looksLikeMath(tex)) return whole;
      return stash(tex, false);
    });
  }

  return { markdown: frontmatter.restore(restoreCode(output)), items };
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
