/**
 * Builds one note plus (within the depth limit) the notes it links to.
 *
 * The page directory is flat and self-contained: pages, one `runtime/` pair per
 * flavour, and `<page>.assets/` for copied attachments. Nothing points back into
 * the vault, so the directory can be opened from `file://`, served over
 * localhost, or zipped and handed to someone else.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  compileNote,
  compileMdxNote,
  hasEsmModuleLines,
  buildPage,
  runtimeFlavour
} from '../render/pipeline.js';
import { slugifyHeading, stripInlineMarkdown } from '../../../../src/model/convert-markdown.js';
import {
  rewriteObsidianSyntax,
  stripObsidianComments,
  parseObsidianLink
} from '../render/obsidian-syntax.js';
import { maskCode } from '../render/code-mask.js';
import { rewriteStandardMarkdownLinks } from '../render/markdown-links.js';
import { rewriteMdxAssetSources } from '../render/mdx-assets.js';
import { slugForVaultPath, toVaultPath } from './slug.js';
import { pageFingerprint, readFingerprint } from './page-meta.js';
import { writeIndexPage } from './index-page.js';
import { resolveFile, isNote, obsidianUri, fullPathFor } from '../vault/lookup.js';

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'bmp', 'ico']);
const ATTACHMENT = /\.(png|jpe?g|gif|webp|avif|svg|bmp|ico|pdf|mp3|mp4|wav|webm)$/i;

/**
 * @param {object} options
 * @param {import('obsidian').App} options.app
 * @param {object} options.settings
 * @param {import('obsidian').TFile} options.entryFile
 * @param {string} options.outDir Absolute output directory
 * @param {string} options.runtimeRoot Directory holding `lite/` and `mermaid/`
 * @param {string} [options.runtimeVersion] Bumped when the renderer changes
 * @param {boolean} [options.force] Rebuild even when the fingerprint matches
 * @param {(message:string)=>void} [options.log]
 */
export async function buildProject({
  app,
  settings,
  entryFile,
  outDir,
  runtimeRoot,
  runtimeVersion = '0',
  force = false,
  log = () => {}
}) {
  const depth = Math.max(0, Math.min(3, Number(settings.depth) || 0));
  const defaults = { skin: settings.skin, mode: settings.mode, style: settings.style };
  const warnings = [];
  const pages = [];
  const usedFlavours = new Set();
  const queue = [{ file: entryFile, level: 0 }];
  const seen = new Set();

  if (!settings.keepOutput) await fs.rm(outDir, { recursive: true, force: true });
  await fs.mkdir(outDir, { recursive: true });

  // Pages already on disk: a link to an existing page stays a page link even
  // beyond the depth limit, because the file is there to open. Depth then only
  // decides how much gets pre-generated, not what is clickable.
  const existingPages = new Set(
    (await fs.readdir(outDir).catch(() => []))
      .filter(name => name.endsWith('.html') && !name.endsWith('.standalone.html'))
      .map(name => name.slice(0, -'.html'.length))
  );

  /** Copies a vault file into the shared asset pool and returns its page URL. */
  async function assetUrl(file) {
    try {
      // Content-addressed: the same image used by ten notes is stored once, and
      // a changed image gets a new name instead of overwriting a cached copy.
      let bytes;
      const source = fullPathFor(app, file);
      if (source) {
        try {
          bytes = await fs.readFile(source);
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
      }
      if (!bytes) bytes = Buffer.from(await app.vault.readBinary(file));

      const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
      const extension = path.extname(file.name).toLowerCase();
      const name = `${hash}${extension}`;
      const pool = path.join(outDir, '_assets');
      const target = path.join(pool, name);
      const existing = await fs.stat(target).catch(() => null);
      if (!existing || existing.size !== bytes.length) {
        await fs.mkdir(pool, { recursive: true });
        await fs.writeFile(target, bytes);
      }
      return encodeURI(`_assets/${name}`);
    } catch (error) {
      warnings.push(`附件复制失败：${file.path}（${error.message}）`);
      return null;
    }
  }

  while (queue.length) {
    const job = queue.shift();
    const sourcePath = toVaultPath(job.file);
    if (seen.has(sourcePath)) continue;
    seen.add(sourcePath);

    const slug = slugForVaultPath(sourcePath);
    const markdown = await app.vault.read(job.file);
    const pagePath = path.join(outDir, `${slug}.html`);

    const prepared = await prepareMarkdown(markdown, {
      app,
      slug,
      sourcePath,
      level: job.level,
      depth,
      queue,
      seen,
      existingPages,
      assetUrl
    });

    // The fingerprint covers the *prepared* text, so a link that changed from
    // `obsidian://` to a page (because that page now exists) counts as a change.
    // Attachment copies above are skipped when the file is already current, so
    // preparing costs a couple of milliseconds and no churn.
    const fingerprint = pageFingerprint({ markdown: prepared, settings, depth, runtimeVersion });
    if (!force) {
      const existing = await fs.readFile(pagePath, 'utf8').catch(() => null);
      if (existing && readFingerprint(existing) === fingerprint) {
        existingPages.add(slug);
        pages.push({ slug, path: pagePath, title: '', links: 0, skipped: true });
        log(`dense-explain: ${sourcePath} 未变化，跳过`);
        continue;
      }
    }

    const extension = String(job.file.extension || '').toLowerCase();
    const compiled =
      extension === 'mdx' && !hasEsmModuleLines(prepared)
        ? await compileMdxNote(prepared)
        : await compileNote(prepared, { plain: settings.plain, math: settings.math !== false });

    const flavour = runtimeFlavour(compiled.features);
    usedFlavours.add(flavour);
    await fs.writeFile(
      pagePath,
      buildPage(compiled, {
        defaults,
        runtimeHref: `runtime/${flavour}`,
        source: sourcePath,
        fingerprint
      })
    );
    existingPages.add(slug);
    pages.push({ slug, path: pagePath, title: compiled.title, links: compiled.links.length });
    log(`dense-explain: ${sourcePath} -> ${pagePath}`);
  }

  for (const flavour of usedFlavours) {
    await copyRuntime({ runtimeRoot, outDir, flavour, version: runtimeVersion });
  }

  if (settings.indexPage !== false) await writeIndexPage({ outDir });

  return {
    entryPath: path.join(outDir, `${slugForVaultPath(toVaultPath(entryFile))}.html`),
    pages,
    warnings
  };
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function keyForBlock(file, id) {
  return `${toVaultPath(file).toLowerCase()}\u0000${id}`;
}

/** Heading text as the converter sees it, with wikilinks reduced to labels. */
function plainHeadingText(text) {
  const withWiki = String(text).replace(/!?\[\[([^\]\n]+)\]\]/g, (whole, inner) => {
    const parsed = parseObsidianLink(inner);
    return parsed.alias || parsed.target || whole;
  });
  return stripInlineMarkdown(withWiki);
}

/**
 * Slug of the H2 section containing a block identifier (`^id`). Mirrors the
 * converter's H2 -> ScrollSection mapping and duplicate-heading suffixes.
 */
function sectionSlugForBlock(markdown, blockId) {
  const lines = String(markdown)
    .replace(/\r\n/g, '\n')
    .split('\n');
  const fenceOpen = /^\s{0,3}(`{3,}|~{3,})(.*)$/;
  const blockPattern = new RegExp(`(?:^|[ \\t])\\^${escapeRegex(blockId)}(?=[ \\t]|$)`);
  const counts = new Map();
  let fence = null;
  let current = null;
  const slugFor = text => {
    const base = slugifyHeading(plainHeadingText(text));
    const seen = counts.get(base) || 0;
    counts.set(base, seen + 1);
    return seen === 0 ? base : `${base}-${seen}`;
  };
  for (const line of lines) {
    const match = line.match(fenceOpen);
    if (!fence && match && !(match[1][0] === '`' && match[2].includes('`'))) {
      fence = { marker: match[1][0], length: match[1].length };
      continue;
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
      continue;
    }
    const heading = line.match(/^(#{1,2})\s+(.*?)\s*#*\s*$/);
    if (heading) {
      current = {
        level: heading[1].length,
        slug: heading[1].length === 2 ? slugFor(heading[2]) : ''
      };
      if (blockPattern.test(line)) return current.slug;
      continue;
    }
    if (blockPattern.test(line)) return current && current.level === 2 ? current.slug : '';
  }
  return '';
}

function parseDestination(raw) {
  const value = String(raw);
  const hash = value.indexOf('#');
  const rawPath = hash === -1 ? value : value.slice(0, hash);
  const rawFragment = hash === -1 ? '' : value.slice(hash);
  let pathPart = rawPath;
  let fragment = rawFragment;
  try {
    pathPart = decodeURI(rawPath);
  } catch {
    // Keep the raw path when it is not valid percent-encoding.
  }
  try {
    fragment = decodeURI(rawFragment);
  } catch {
    // Keep the raw fragment.
  }
  return {
    pathPart,
    rawFragment,
    subpath: fragment.startsWith('#') ? fragment.slice(1) : fragment
  };
}

/**
 * Pre-reads the target notes of block references so `[[B#^id]]` can point at
 * the containing H2 section even though link rewriting itself is synchronous.
 */
async function collectBlockAnchors(app, markdown, sourcePath, sourceMarkdown) {
  const { masked } = maskCode(markdown);
  const wanted = new Map();
  const consider = (targetRaw, subpath) => {
    if (!subpath) return;
    const parts = String(subpath)
      .split('#')
      .map(part => part.trim())
      .filter(Boolean);
    if (!parts.length) return;
    const last = parts[parts.length - 1];
    if (!last.startsWith('^')) return;
    // With an explicit heading (`#Heading#^id`) the heading already names the
    // anchor; only a bare block reference needs the note content.
    if (parts.length > 1) return;
    const id = last.slice(1);
    if (!id) return;
    const target = resolveFile(app, targetRaw, sourcePath);
    if (!target || !isNote(target)) return;
    wanted.set(keyForBlock(target, id), { file: target, id });
  };

  for (const match of masked.matchAll(/!?\[\[([^\]\n]+)\]\]/g)) {
    const parsed = parseObsidianLink(match[1]);
    consider(parsed.target, parsed.subpath);
  }
  for (const match of masked.matchAll(
    /\]\((?:<([^<>\n]+)>|([^)\s]+))(?:\s+"[^"]*")?\)/g
  )) {
    const destination = parseDestination(match[1] ?? match[2]);
    consider(destination.pathPart, destination.subpath);
  }
  for (const match of masked.matchAll(
    /^[ \t]{0,3}\[[^\]\n]+\]:[ \t]*(?:<([^>\n]+)>|(\S+))/gm
  )) {
    const destination = parseDestination(match[1] ?? match[2]);
    consider(destination.pathPart, destination.subpath);
  }

  const anchors = new Map();
  const cache = new Map();
  for (const [key, { file, id }] of wanted) {
    let content = cache.get(file.path);
    if (content === undefined) {
      if (toVaultPath(file.path).toLowerCase() === toVaultPath(sourcePath).toLowerCase()) {
        content = sourceMarkdown;
      } else {
        content = await app.vault.read(file).catch(() => '');
      }
      cache.set(file.path, content);
    }
    anchors.set(key, sectionSlugForBlock(content, id));
  }
  return anchors;
}

/**
 * Two passes, in order: Obsidian wikilinks (attachment copies are async, so the
 * rewriter emits tokens that are filled in afterwards), then plain Markdown
 * links that point into the vault.
 */
async function prepareMarkdown(markdown, ctx) {
  const cleaned = stripObsidianComments(String(markdown).replace(/\r\n/g, '\n'));
  const pending = [];
  let seq = 0;

  const sourceKey = toVaultPath(ctx.sourcePath).toLowerCase();

  /**
   * Vault paths a relative destination can mean, most specific first:
   * resolved against the note's folder (`./`, `../`), then as written (for
   * vault-root paths and Obsidian's shortest-path lookups).
   */
  const vaultCandidates = (raw, sourcePath) => {
    const value = String(raw).replace(/\\/g, '/');
    let decoded = value;
    try {
      decoded = decodeURI(value);
    } catch {
      // Keep the raw path when it is not valid percent-encoding.
    }
    const base = path.posix.dirname(String(sourcePath).replace(/\\/g, '/'));
    const candidates = [];
    if (decoded.startsWith('/')) {
      candidates.push(decoded.replace(/^\/+/, ''));
    } else {
      candidates.push(path.posix.normalize(path.posix.join(base, decoded)));
    }
    candidates.push(decoded.replace(/^\/+/, ''));
    return [...new Set(candidates.filter(Boolean))];
  };

  const resolveVaultFile = (raw, sourcePath) => {
    for (const candidate of vaultCandidates(raw, sourcePath)) {
      const file = resolveFile(ctx.app, candidate, sourcePath);
      if (file) return file;
    }
    return null;
  };

  const pageHref = file => `${encodeURI(slugForVaultPath(file.path))}.html`;
  /** True when the target page is on disk (already generated in an earlier run). */
  const hasPage = file => ctx.existingPages.has(slugForVaultPath(file.path));
  const follow = file => {
    if (ctx.level >= ctx.depth) return false;
    if (!ctx.seen.has(file.path)) ctx.queue.push({ file, level: ctx.level + 1 });
    return true;
  };
  const blockAnchors = await collectBlockAnchors(ctx.app, cleaned, ctx.sourcePath, markdown);

  const pageAnchorFor = (file, subpath) => {
    if (!subpath) return '';
    const parts = String(subpath)
      .split('#')
      .map(part => part.trim())
      .filter(Boolean);
    if (!parts.length) return '';
    const last = parts[parts.length - 1];
    if (last.startsWith('^')) {
      if (parts.length > 1) {
        const heading = parts[parts.length - 2];
        return `#${slugifyHeading(plainHeadingText(heading))}`;
      }
      const slug = blockAnchors.get(keyForBlock(file, last.slice(1))) || '';
      return slug ? `#${slug}` : '';
    }
    return `#${slugifyHeading(plainHeadingText(last))}`;
  };

  const obsidianLinkHref = (file, subpath) =>
    `${obsidianUri(ctx.app, file)}${subpath ? encodeURI(`#${subpath}`) : ''}`;

  const linkHrefForFile = (file, subpath) => {
    const anchor = pageAnchorFor(file, subpath);
    if (toVaultPath(file.path).toLowerCase() === sourceKey) return anchor || pageHref(file);
    const willExist = follow(file) || hasPage(file);
    return willExist ? `${pageHref(file)}${anchor}` : obsidianLinkHref(file, subpath);
  };

  const token = (file, label, embed) => {
    const value = `\u0000de-asset-${seq++}\u0000`;
    pending.push({ token: value, file, label, embed });
    return value;
  };

  const resolveLink = link => {
    const target = resolveFile(ctx.app, link.target, ctx.sourcePath);
    const label = link.alias || (target ? target.basename : link.target);
    if (!target) {
      const query = new URLSearchParams({ vault: ctx.app.vault.getName(), file: link.target });
      const fragment = link.subpath ? encodeURI(`#${link.subpath}`) : '';
      return `[${label}](obsidian://open?${query.toString()}${fragment})`;
    }
    if (!isNote(target)) return token(target, label, false);
    const href = linkHrefForFile(target, link.subpath);
    if (href.startsWith('obsidian:')) {
      // No page and beyond the depth limit: the link opens Obsidian, which can
      // always show the note. Pointing at a page that does not exist would be
      // a dead link.
      return `[${label}](${href})`;
    }
    return `${link.embed ? '（嵌入）' : ''}[${label}](${href})`;
  };

  const resolveAsset = link => {
    const target = resolveFile(ctx.app, link.target, ctx.sourcePath);
    if (!target || isNote(target)) return null;
    return token(target, link.alias, true);
  };

  const resolveMarkdownDestination = async raw => {
    const wiki = raw.match(/^\[\[([^\]\n]+)\]\]$/);
    if (wiki) {
      const parsed = parseObsidianLink(wiki[1]);
      const target = resolveFile(ctx.app, parsed.target, ctx.sourcePath);
      if (!target) {
        const query = new URLSearchParams({ vault: ctx.app.vault.getName(), file: parsed.target });
        const fragment = parsed.subpath ? encodeURI(`#${parsed.subpath}`) : '';
        return `obsidian://open?${query.toString()}${fragment}`;
      }
      if (isNote(target)) return linkHrefForFile(target, parsed.subpath);
      const url = await ctx.assetUrl(target);
      return url ? `${url}${parsed.subpath ? encodeURI(`#${parsed.subpath}`) : ''}` : null;
    }
    const destination = parseDestination(raw);
    if (!destination.pathPart) return null;
    const target = resolveVaultFile(destination.pathPart, ctx.sourcePath);
    if (!target) return null;
    if (isNote(target)) return linkHrefForFile(target, destination.subpath);
    if (!ATTACHMENT.test(target.name)) return null;
    const url = await ctx.assetUrl(target);
    return url ? `${url}${destination.rawFragment}` : null;
  };

  const { markdown: rewritten } = rewriteObsidianSyntax(cleaned, { resolveLink, resolveAsset });

  // Plain Markdown links into the vault (inline, images and reference
  // definitions): notes map to pages, attachments are copied. Everything else
  // is left for the converter to keep as-is.
  let out = await rewriteStandardMarkdownLinks(rewritten, {
    resolve: resolveMarkdownDestination
  });

  for (const item of pending) {
    const url = await ctx.assetUrl(item.file);
    const alt =
      item.label && !/^\d+(?:x\d+)?$/i.test(item.label) ? item.label : item.file.name;
    const markup = url
      ? item.embed && IMAGE_EXTENSIONS.has(item.file.extension)
        ? `![${alt}](${url})`
        : `[${item.embed ? item.file.name : alt}](${url})`
      : alt;
    out = out.replace(item.token, () => markup);
  }

  // JSX components (`<Figure src="./assets/…">`, `<img src=…>`) bypass the
  // Markdown link passes above, but Obsidian's reading view still resolves
  // their paths against the note. Copy those images into `_assets/` too so
  // the generated page shows the same figures.
  out = await rewriteMdxAssetSources(out, {
    resolve: async raw => {
      if (!raw || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(raw)) return null;
      const target = resolveVaultFile(raw, ctx.sourcePath);
      if (!target || isNote(target) || !ATTACHMENT.test(target.name)) return null;
      return ctx.assetUrl(target);
    }
  });

  return stripBlockIds(out);
}

/**
 * Obsidian hides block identifiers (`^id`) in reading view; keep them out of
 * the rendered page while leaving code samples untouched.
 */
function stripBlockIds(markdown) {
  const { masked, restore } = maskCode(markdown);
  const stripped = masked
    .replace(/[ \t]+\^[A-Za-z][A-Za-z0-9-]*[ \t]*$/gm, '')
    .replace(/^\^[A-Za-z][A-Za-z0-9-]*[ \t]*\n?/gm, '');
  return restore(stripped);
}

async function copyRuntime({ runtimeRoot, outDir, flavour, version = '0' }) {
  const from = path.join(runtimeRoot, flavour);
  const to = path.join(outDir, 'runtime', flavour);
  await fs.mkdir(to, { recursive: true });
  // The renderer only changes when the bundled files change. The build writes a
  // fingerprint next to them; using the plugin version instead would leave a
  // stale runtime behind whenever the bundle changed without a version bump.
  const stamp =
    (await fs.readFile(path.join(from, '.fingerprint'), 'utf8').catch(() => null)) ??
    `${version}|${flavour}`;
  if ((await fs.readFile(path.join(to, '.version'), 'utf8').catch(() => '')) === stamp) return;
  for (const name of ['runtime.js', 'runtime.css']) {
    const source = path.join(from, name);
    const fresh = await fs.stat(source).catch(() => null);
    if (!fresh) throw new Error(`dense-explain runtime 缺失：${source}`);
    await fs.copyFile(source, path.join(to, name));
  }
  await fs.writeFile(path.join(to, '.version'), stamp);
}
