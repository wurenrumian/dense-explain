/**
 * Dense Explain / generic MDX -> Markdown for Obsidian's reading view.
 *
 * Component wrappers are removed; shapes with a natural Markdown or Obsidian
 * equivalent become that element (headings, callouts, blockquotes, math,
 * mermaid/code fences, images, tables, lists). Anything else keeps its title
 * and text content and drops the tag. Nothing is evaluated as JavaScript.
 */

import { maskMdxCode, parseTree } from './parser.js';
import { renderNodes, str } from './renderers.js';

function collectFigures(nodes, map) {
  for (const node of nodes) {
    if (node.type !== 'component') continue;
    if ((node.name === 'Figure' || node.name === 'Image') && node.attrs.id) {
      const id = str(node.attrs.id);
      if (id && !map.has(id)) map.set(id, map.size + 1);
    }
    collectFigures(node.children, map);
  }
}

function collectReferences(nodes, map) {
  for (const node of nodes) {
    if (node.type !== 'component') continue;
    if (node.name === 'References' && Array.isArray(node.attrs.items)) {
      for (const item of node.attrs.items) {
        const id = item && typeof item === 'object' ? str(item.id ?? item.key ?? item.label) : '';
        if (id && !map.has(id)) map.set(id, map.size + 1);
      }
    }
    collectReferences(node.children, map);
  }
}

/**
 * Converts MDX source into Markdown that Obsidian's reading view can render
 * without showing JSX component tags. Code fences and inline code are masked
 * throughout so their contents are never rewritten.
 */
export function mdxToMarkdown(source) {
  const { masked, restore } = maskMdxCode(String(source ?? '').replace(/\r\n/g, '\n'));
  const withoutComments = masked.replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
  const nodes = parseTree(withoutComments);
  const ctx = {
    figures: new Map(),
    references: new Map()
  };
  collectFigures(nodes, ctx.figures);
  collectReferences(nodes, ctx.references);
  const markdown = renderNodes(nodes, ctx).trim();
  return restore(markdown);
}
