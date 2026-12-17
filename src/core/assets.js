/**
 * Shared local asset rewriting for JSX tags (`<Figure src=...>`, `<img src=...>`)
 * and Markdown images (`![alt](src)`).
 *
 * Used by:
 *  - CLI single-file builds (`--inline-assets` / per-tag `inline={true|false}`)
 *  - Vite demo builds (root `vite.config.js`)
 *  - `serve` mode (rewriting relative images to `/asset?...` URLs)
 *  - Obsidian plugin (copying vault attachments into `_assets/<hash>.<ext>`)
 */

import fs from 'node:fs';
import path from 'node:path';
import { maskCode } from './code-mask.js';

export const IMAGE_MIME_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.bmp': 'image/bmp'
};

// An opening/self-closing JSX tag. Quoted attribute values may contain `>`, so
// the attribute body is matched as a sequence of quoted strings or bare chars.
const JSX_TAG_RE = /<([A-Za-z][\w.]*)((?:"[^"]*"|'[^']*'|[^>"'])*)\/?>/g;

// `src="…"`, `src='…'`, `src={"…"}` and `src={'…'}`. Template literals with
// interpolation are left alone: they are expressions, not fixed paths.
const SRC_ATTR_RE = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*(?:"([^"]*)"|'([^']*)')\s*\})/;

// A markdown image: ![alt](src) or ![alt](src "title").
const MARKDOWN_IMAGE_RE = /!\[([^\]]*)\]\(([^)\s]+)(\s+["'][^"']*["'])?\)/g;

/**
 * Reads a tag's per-image `inline` prop. Returns `true`/`false` when set
 * (bare `inline`, `inline={true}`, `inline={false}`, `inline="false"`) and
 * `null` when absent. Quoted values are consumed whole so `"inline"` inside
 * another prop is never mistaken for the prop itself.
 */
export function readInlineProp(tag) {
  const attr = /([:\w-]+)(?:\s*=\s*(\{[^}]*\}|"[^"]*"|'[^']*'|[^\s/>]+))?/g;
  for (const match of tag.matchAll(attr)) {
    if (match[1] !== 'inline') continue;
    if (match[2] === undefined) return true;
    let value = match[2]
      .trim()
      .replace(/^\{|\}$/g, '')
      .trim();
    if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1);
    return value !== 'false' && value !== '0';
  }
  return null;
}

function extractSrc(attrMatch) {
  return attrMatch[1] ?? attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? '';
}

/** Parses the src/inline info of a JSX tag, or null when it has no fixed src. */
function jsxCandidate(tag) {
  const attr = tag.match(SRC_ATTR_RE);
  if (!attr) return null;
  const src = extractSrc(attr);
  if (!src) return null;
  return { src, tag, inlineProp: readInlineProp(tag) };
}

function replaceJsxSrc(tag, next) {
  return tag.replace(SRC_ATTR_RE, () => `src="${next}"`);
}

function replaceMarkdownImage(whole, alt, src, title, next) {
  return !next || next === src ? whole : `![${alt}](${next}${title})`;
}

/**
 * Synchronous rewrite of JSX `src` attributes and Markdown images outside code.
 *
 * @param {string} source
 * @param {{resolveJsx?:(info:{src:string,tag:string,inlineProp:boolean|null})=>string|null, resolveMarkdown?:(info:{alt:string,src:string,title:string})=>string|null}} options
 * @returns {{code:string, changed:boolean}}
 */
export function rewriteAssetSourcesSync(source, { resolveJsx, resolveMarkdown } = {}) {
  const input = String(source).replace(/\r\n/g, '\n');
  const { masked, restore } = maskCode(input);
  let output = masked;
  let changed = false;

  if (resolveJsx) {
    output = output.replace(JSX_TAG_RE, tag => {
      const candidate = jsxCandidate(tag);
      if (!candidate) return tag;
      const next = resolveJsx(candidate);
      if (!next || next === candidate.src) return tag;
      changed = true;
      return replaceJsxSrc(tag, next);
    });
  }

  if (resolveMarkdown) {
    output = output.replace(MARKDOWN_IMAGE_RE, (whole, alt, src, title = '') => {
      const next = resolveMarkdown({ alt, src, title });
      if (!next || next === src) return whole;
      changed = true;
      return replaceMarkdownImage(whole, alt, src, title, next);
    });
  }

  return { code: changed ? restore(output) : input, changed };
}

/**
 * Asynchronous rewrite of JSX `src` attributes and Markdown images outside code.
 *
 * @param {string} source
 * @param {{resolveJsx?:(info:{src:string,tag:string,inlineProp:boolean|null})=>Promise<string|null>|string|null, resolveMarkdown?:(info:{alt:string,src:string,title:string})=>Promise<string|null>|string|null}} options
 * @returns {Promise<{code:string, changed:boolean}>}
 */
export async function rewriteAssetSources(source, { resolveJsx, resolveMarkdown } = {}) {
  const input = String(source).replace(/\r\n/g, '\n');
  const { masked, restore } = maskCode(input);
  let current = masked;
  let changed = false;

  if (resolveJsx) {
    const matches = [...current.matchAll(JSX_TAG_RE)];
    if (matches.length) {
      let out = '';
      let last = 0;
      let passChanged = false;
      for (const match of matches) {
        const tag = match[0];
        const candidate = jsxCandidate(tag);
        if (!candidate) continue;
        const next = await resolveJsx(candidate);
        if (!next || next === candidate.src) continue;
        out += current.slice(last, match.index) + replaceJsxSrc(tag, next);
        last = match.index + tag.length;
        passChanged = true;
      }
      if (passChanged) {
        current = out + current.slice(last);
        changed = true;
      }
    }
  }

  if (resolveMarkdown) {
    const matches = [...current.matchAll(MARKDOWN_IMAGE_RE)];
    if (matches.length) {
      let out = '';
      let last = 0;
      let passChanged = false;
      for (const match of matches) {
        const [whole, alt, src, title = ''] = match;
        const next = await resolveMarkdown({ alt, src, title });
        const replaced = replaceMarkdownImage(whole, alt, src, title, next);
        if (replaced === whole) continue;
        out += current.slice(last, match.index) + replaced;
        last = match.index + whole.length;
        passChanged = true;
      }
      if (passChanged) {
        current = out + current.slice(last);
        changed = true;
      }
    }
  }

  return { code: changed ? restore(current) : input, changed };
}

/**
 * Inlines local relative image sources into base64 data URIs according to:
 *   per-tag `inline` prop  >  `defaultInline` flag  >  default (keep link).
 *
 * Remote URLs, data URIs, absolute paths, anchors and missing files are untouched.
 */
export function inlineLocalAssets(source, { baseDir, defaultInline = false } = {}) {
  const resolveLocal = src => {
    if (!src || /^(https?:|data:|\/|#)/i.test(src)) return null;
    const file = path.resolve(baseDir, src);
    const mime = IMAGE_MIME_TYPES[path.extname(file).toLowerCase()];
    if (!mime || !fs.existsSync(file)) return null;
    return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
  };

  return rewriteAssetSourcesSync(source, {
    resolveJsx: ({ src, inlineProp }) => {
      const effective = inlineProp === null ? defaultInline : inlineProp;
      return effective ? resolveLocal(src) : null;
    },
    resolveMarkdown: defaultInline ? ({ src }) => resolveLocal(src) : null
  });
}
