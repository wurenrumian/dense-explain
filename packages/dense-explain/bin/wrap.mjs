/**
 * Shared frontmatter, fragment and Mermaid wrapping used by `preview` and
 * `serve`. Keeps bare fragments and raw `.mmd`/`.mermaid` diagrams inside the
 * real scroll carrier (`ScrollDocument` / `ScrollHeader` / `ScrollSection`).
 */

import path from 'node:path';
import { analyzeMdxSource } from '../lib/model/validate-content.js';
import { maskFencedBlocks } from '../lib/core/code-mask.js';

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/**
 * Splits a leading YAML-ish frontmatter block from the body. Only blocks that
 * actually contain `key: value` lines are treated as frontmatter, so a
 * document starting with a `---` thematic break is left alone.
 */
export function splitFrontmatter(source) {
  const text = source.replace(/^\uFEFF/, '');
  const match = text.match(FRONTMATTER_RE);
  if (!match) return { meta: {}, body: text };
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const pair = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (pair) meta[pair[1]] = pair[2].replace(/^["']|["']$/g, '').trim();
  }
  if (!Object.keys(meta).length) return { meta: {}, body: text };
  return { meta, body: text.slice(match[0].length) };
}

function escapeAttr(value) {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/**
 * Wraps an arbitrary fragment in the real scroll carrier; a full
 * `<ScrollDocument>` is returned untouched.
 */
export function wrapFixtureSource(source, { fallbackTitle = 'Preview' } = {}) {
  const { meta, body } = splitFrontmatter(source);
  const trimmed = body.trim();
  const fallback = (meta.title || '').trim() || fallbackTitle;

  const analysis = analyzeMdxSource(trimmed);
  if (analysis.carrier === 'scroll') {
    return {
      source: `${trimmed}\n`,
      title: analysis.title || fallback,
      fragment: false
    };
  }

  const visible = maskFencedBlocks(trimmed);
  const hasHeader = /<ScrollHeader\b/.test(visible);
  const hasSection = /<ScrollSection\b/.test(visible);
  const header = hasHeader ? '' : `  <ScrollHeader title="${escapeAttr(fallback)}" />\n`;
  const content = hasSection
    ? `\n${trimmed}\n`
    : `  <ScrollSection id="preview">\n\n${trimmed}\n\n  </ScrollSection>\n`;
  return {
    source: `<ScrollDocument>\n${header}${content}</ScrollDocument>\n`,
    title: fallback,
    fragment: true
  };
}

/** `.mmd` / `.mermaid` are accepted directly by preview and the live server. */
export function isMermaidInput(file) {
  return ['.mmd', '.mermaid'].includes(path.extname(file).toLowerCase());
}

/**
 * Wraps raw Mermaid source in the real reading carrier as a single diagram.
 */
export function mermaidPreviewSource(source, { fallbackTitle = 'Mermaid' } = {}) {
  const title = (fallbackTitle || 'Mermaid').trim() || 'Mermaid';
  const chart = source.replace(/^\uFEFF/, '');
  return {
    source:
      `<ScrollDocument>\n` +
      `  <ScrollHeader title="${escapeAttr(title)}" />\n` +
      `  <ScrollSection id="preview">\n` +
      `    <Mermaid title="${escapeAttr(title)}" chart={${JSON.stringify(chart)}} />\n` +
      `  </ScrollSection>\n` +
      `</ScrollDocument>\n`,
    title,
    fragment: true
  };
}
