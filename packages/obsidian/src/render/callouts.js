/**
 * Obsidian callouts (`> [!note] Title`, `> [!quote] Author`) -> components.
 *
 * The Markdown converter wraps every plain `>` block in `<Quote>`, which is
 * also how Obsidian's quote callout should look. Other callout types become
 * `<Callout>` with the four tones the component supports; the remaining
 * Obsidian aliases map onto those tones. Content keeps ordinary Markdown (and
 * math / wikilinks, which are rewritten before this pass runs).
 */

import { maskCode } from './code-mask.js';

const WARN_TYPES = new Set(['warning', 'warn', 'caution', 'attention']);
const DANGER_TYPES = new Set(['failure', 'fail', 'missing', 'danger', 'error', 'bug']);
const QUOTE_TYPES = new Set(['quote', 'cite']);
const SUCCESS_TYPES = new Set(['tip', 'hint', 'important', 'success', 'check', 'done']);

function toneFor(type) {
  if (SUCCESS_TYPES.has(type)) return 'success';
  if (WARN_TYPES.has(type)) return 'warn';
  if (DANGER_TYPES.has(type)) return 'danger';
  return 'info';
}

function escapeAttr(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Replaces callout blocks with token pairs and returns a `restore` that swaps
 * the tokens for JSX tags after the Markdown converter has run.
 *
 * @param {string} markdown
 * @returns {{markdown:string, restore:(value:string)=>string}}
 */
export function extractCallouts(markdown) {
  const { masked, restore: restoreCode } = maskCode(String(markdown));
  const lines = masked.split('\n');
  const items = [];
  const out = [];
  const CALLOUT = /^>[ \t]*\[!([A-Za-z0-9_-]+)\]([+-]?)[ \t]*(.*)$/;

  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(CALLOUT);
    if (!match) {
      out.push(lines[index]);
      continue;
    }
    const type = match[1].toLowerCase();
    const title = match[3].trim();
    const content = [];
    let next = index + 1;
    while (next < lines.length && /^>/.test(lines[next])) {
      content.push(lines[next].replace(/^>[ \t]?/, ''));
      next += 1;
    }
    const id = items.length;
    const open = `\u0000de-callout-open-${id}\u0000`;
    const close = `\u0000de-callout-close-${id}\u0000`;
    const quote = QUOTE_TYPES.has(type);
    items.push({
      open,
      close,
      quote,
      tone: quote ? '' : toneFor(type),
      title
    });
    // Blank lines around the tags let MDX parse the callout content as blocks
    // inside the component instead of as a single inline paragraph.
    out.push('', open, '', ...content, '', close, '');
    index = next - 1;
  }

  const restored = restoreCode(out.join('\n'));
  return {
    markdown: restored,
    restore: value => {
      let output = String(value);
      for (const item of items) {
        const openTag = item.quote
          ? `<Quote${item.title ? ` author="${escapeAttr(item.title)}"` : ''}>`
          : `<Callout type="${item.tone}"${item.title ? ` title="${escapeAttr(item.title)}"` : ''}>`;
        const closeTag = item.quote ? '</Quote>' : '</Callout>';
        output = output.split(item.open).join(openTag).split(item.close).join(closeTag);
      }
      return output;
    }
  };
}
