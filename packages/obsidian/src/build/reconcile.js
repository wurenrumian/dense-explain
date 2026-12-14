/**
 * Keeps the output directory consistent with itself.
 *
 * A page records which note produced it (`<meta name="dense-explain-source">`)
 * and which notes it had to fall back to Obsidian for (`obsidian://` links).
 * When a later run generates one of those notes, the old page still points at
 * Obsidian; reconciling rebuilds exactly the pages whose gaps can now be
 * filled, instead of rebuilding the whole directory or waiting for the user to
 * open that note again.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { TFile } from 'obsidian';
import { buildProject } from './project.js';
import { slugForVaultPath } from './slug.js';
import { readSource } from './page-meta.js';
import { resolveFile, isNote } from '../vault/lookup.js';

// The href lives inside a compiled module string, so it may carry JSON escapes
// and percent-encoded Chinese. Stop at the first character that cannot be part
// of a URL in that context.
const OBSIDIAN_LINK = /obsidian:\/\/open\?[^"'\\\s]*?file=([^&"'\\\s]+)/g;
const MAX_RECONCILE = 25;
// Scanning means reading every page; cap it so a large output directory cannot
// turn "open a note" into a multi-second read.
const MAX_SCAN = 300;

export function readSourceOf(html) {
  return readSource(html);
}

/** Notes a page had to hand to Obsidian because no page existed at the time. */
export function unresolvedTargets(html) {
  const targets = new Set();
  for (const match of html.matchAll(OBSIDIAN_LINK)) {
    try {
      targets.add(decodeURIComponent(match[1]));
    } catch {
      targets.add(match[1]);
    }
  }
  return [...targets];
}

async function listPages(outDir) {
  const names = await fs.readdir(outDir).catch(() => []);
  return names.filter(
    name => name.endsWith('.html') && name !== 'index.html' && !name.endsWith('.standalone.html')
  );
}

/**
 * Rebuilds pages whose `obsidian://` links now have a generated page to point
 * at. Bounded on purpose: a single open should never trigger a vault-wide
 * rebuild; whatever is left is reported and picked up next time.
 *
 * @returns {Promise<{scanned:number, rebuilt:string[], pending:number}>}
 */
export async function reconcileOutput({
  app,
  settings,
  outDir,
  runtimeRoot,
  runtimeVersion = '0',
  limit = MAX_RECONCILE,
  log = () => {}
}) {
  const pages = await listPages(outDir);
  const scanned = pages.slice(0, MAX_SCAN);
  const existing = new Set(pages.map(name => name.slice(0, -'.html'.length)));
  const stale = [];

  for (const name of scanned) {
    const html = await fs.readFile(path.join(outDir, name), 'utf8');
    const source = readSource(html);
    if (!source) continue;
    const targets = unresolvedTargets(html);
    if (!targets.length) continue;
    const rescuable = targets.some(target => {
      const file = resolveFile(app, target, source);
      return file && isNote(file) && existing.has(slugForVaultPath(file.path));
    });
    if (rescuable) stale.push({ name, source });
  }

  const rebuilt = [];
  for (const item of stale.slice(0, limit)) {
    const file = app.vault.getAbstractFileByPath(item.source) ?? resolveFile(app, item.source, item.source);
    if (!(file instanceof TFile) || !isNote(file)) continue;
    // depth 0: reconciling refreshes this page's links, it does not pull in a
    // new neighbourhood.
    await buildProject({
      app,
      settings: { ...settings, depth: 0, keepOutput: true },
      entryFile: file,
      outDir,
      runtimeRoot,
      runtimeVersion,
      // The link set changed even if the note text did not, so the fingerprint
      // check must not skip this rebuild.
      force: true,
      log
    });
    rebuilt.push(item.name);
  }

  return {
    scanned: scanned.length,
    rebuilt,
    pending:
      Math.max(0, stale.length - rebuilt.length) + Math.max(0, pages.length - scanned.length)
  };
}

/**
 * Pages whose source note no longer exists (deleted, renamed, or outside the
 * vault now). Pages without a source tag are reported separately: they may be
 * from an older build, so they are never assumed deletable.
 */
export async function scanOutput({ app, outDir }) {
  const pages = await listPages(outDir);
  const orphans = [];
  const unknown = [];
  for (const name of pages) {
    const html = await fs.readFile(path.join(outDir, name), 'utf8');
    const source = readSource(html);
    if (!source) {
      unknown.push(name);
      continue;
    }
    const file = app.vault.getAbstractFileByPath(source);
    if (!(file instanceof TFile)) orphans.push({ name, source });
  }
  return { total: pages.length, orphans, unknown };
}

export async function removeOutputFiles(outDir, names) {
  for (const name of names) {
    await fs.rm(path.join(outDir, name), { force: true });
  }
  return names.length;
}

/**
 * Drops asset files no page references any more, and the per-page `<slug>.assets/`
 * folders older plugin versions created.
 */
export async function pruneAssets(outDir) {
  const pages = await listPages(outDir);
  const referenced = new Set();
  for (const name of pages) {
    const html = await fs.readFile(path.join(outDir, name), 'utf8');
    for (const match of html.matchAll(/_assets\/([^"'\\\s)]+)/g)) {
      referenced.add(decodeURIComponent(match[1]));
    }
  }

  let removed = 0;
  const pool = path.join(outDir, '_assets');
  const files = await fs.readdir(pool).catch(() => []);
  for (const name of files) {
    if (referenced.has(name)) continue;
    await fs.rm(path.join(pool, name), { force: true });
    removed += 1;
  }

  // Legacy per-page asset folders.
  for (const entry of await fs.readdir(outDir).catch(() => [])) {
    if (!entry.endsWith('.assets')) continue;
    await fs.rm(path.join(outDir, entry), { recursive: true, force: true });
    removed += 1;
  }
  return removed;
}
