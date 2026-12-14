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
import { compileNote, buildPage, runtimeFlavour } from '../render/pipeline.js';
import { slugifyHeading } from '../../../../src/model/convert-markdown.js';
import { rewriteObsidianSyntax, stripObsidianComments } from '../render/obsidian-syntax.js';
import { rewriteStandardMarkdownLinks } from '../render/markdown-links.js';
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

    const compiled = await compileNote(prepared, { plain: settings.plain, math: settings.math !== false });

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

/**
 * Two passes, in order: Obsidian wikilinks (attachment copies are async, so the
 * rewriter emits tokens that are filled in afterwards), then plain Markdown
 * links that point into the vault.
 */
async function prepareMarkdown(markdown, ctx) {
  const cleaned = stripObsidianComments(String(markdown).replace(/\r\n/g, '\n'));
  const pending = [];
  let seq = 0;

  const pageHref = file => `${encodeURI(slugForVaultPath(file.path))}.html`;
  /** True when the target page is on disk (already generated in an earlier run). */
  const hasPage = file => ctx.existingPages.has(slugForVaultPath(file.path));
  const follow = file => {
    if (ctx.level >= ctx.depth) return false;
    if (!ctx.seen.has(file.path)) ctx.queue.push({ file, level: ctx.level + 1 });
    return true;
  };
  /** Page link when it will exist after this run, Obsidian URI otherwise. */
  const linkFor = file => {
    const willExist = follow(file) || hasPage(file);
    return willExist ? pageHref(file) : obsidianUri(ctx.app, file);
  };
  const token = (file, label, embed) => {
    const value = `\u0000de-asset-${seq++}\u0000`;
    pending.push({ token: value, file, label, embed });
    return value;
  };
  const anchorFor = subpath =>
    subpath && !subpath.startsWith('^') ? `#${slugifyHeading(subpath)}` : '';

  const resolveLink = link => {
    const target = resolveFile(ctx.app, link.target, ctx.sourcePath);
    const label = link.alias || (target ? target.basename : link.target);
    if (!target) {
      const query = new URLSearchParams({ vault: ctx.app.vault.getName(), file: link.target });
      return `[${label}](obsidian://open?${query.toString()})`;
    }
    if (!isNote(target)) return token(target, label, false);
    const anchor = anchorFor(link.subpath);
    const href = linkFor(target);
    if (href.startsWith('obsidian:')) {
      // No page and beyond the depth limit: the link opens Obsidian, which can
      // always show the note. Pointing at a page that does not exist would be
      // a dead link.
      return `[${label}](${href}${anchor})`;
    }
    return `${link.embed ? '（嵌入）' : ''}[${label}](${href}${anchor})`;
  };

  const resolveAsset = link => {
    const target = resolveFile(ctx.app, link.target, ctx.sourcePath);
    if (!target || isNote(target)) return null;
    return token(target, link.alias, true);
  };

  const { markdown: rewritten } = rewriteObsidianSyntax(cleaned, { resolveLink, resolveAsset });

  // Plain Markdown links into the vault: notes map to pages, attachments are
  // copied. Everything else is left for the converter to keep as-is.
  let out = await rewriteStandardMarkdownLinks(rewritten, {
    resolve: async src => {
      const target = resolveFile(ctx.app, src, ctx.sourcePath);
      if (!target) return null;
      if (isNote(target)) {
        return linkFor(target);
      }
      if (!ATTACHMENT.test(target.name)) return null;
      return ctx.assetUrl(target);
    }
  });

  for (const item of pending) {
    const url = await ctx.assetUrl(item.file);
    const alt = item.label && !/^\d+$/.test(item.label) ? item.label : item.file.name;
    const markup = url
      ? item.embed && IMAGE_EXTENSIONS.has(item.file.extension)
        ? `![${alt}](${url})`
        : `[${item.embed ? item.file.name : alt}](${url})`
      : alt;
    out = out.replace(item.token, () => markup);
  }

  return out;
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
