/**
 * Where generated pages live and how the setting resolves.
 *
 * The default is a hidden `.dense-explain` folder at the vault root so pages
 * sit with the notes they came from and are easy to find, back up or delete.
 * The setting also accepts a path relative to the vault (`output/pages`) or an
 * absolute path. Old defaults (user cache directory and the even older system
 * temp directory) are migrated once when the plugin loads.
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/** Old default: user cache directory. Kept for migration and fallbacks. */
export function userCacheOutputDir({
  env = process.env,
  platform = process.platform,
  homedir = os.homedir()
} = {}) {
  if (platform === 'win32') {
    const base = env.LOCALAPPDATA || path.join(homedir, 'AppData', 'Local');
    return path.join(base, 'dense-explain');
  }
  if (platform === 'darwin') {
    return path.join(homedir, 'Library', 'Caches', 'dense-explain');
  }
  const base = env.XDG_CACHE_HOME || path.join(homedir, '.cache');
  return path.join(base, 'dense-explain');
}

/** Even older default location (`<system temp>/dense-explain`). */
export function legacyTempOutputDir(tmpdir = os.tmpdir()) {
  return path.join(tmpdir, 'dense-explain');
}

/** Filesystem root of the vault, from Obsidian's adapter. */
export function vaultRootDir(app) {
  const adapter = app?.vault?.adapter;
  if (!adapter) return null;
  if (typeof adapter.getBasePath === 'function') {
    const base = adapter.getBasePath();
    if (base) return base;
  }
  if (adapter.basePath) return adapter.basePath;
  if (typeof adapter.getFullPath === 'function') {
    try {
      const base = adapter.getFullPath('');
      if (base) return String(base).replace(/[\\/]+$/, '');
    } catch {
      // Fall through when the adapter cannot resolve an empty path.
    }
  }
  return null;
}

/** Default output: `<vault>/.dense-explain` (cache dir only if no vault root). */
export function defaultOutputDir(app) {
  const root = vaultRootDir(app);
  return root ? path.join(root, '.dense-explain') : userCacheOutputDir();
}

/**
 * Resolve the output-directory setting:
 *  - empty        -> `<vault>/.dense-explain`
 *  - absolute     -> used as-is
 *  - `~/...`      -> expanded under the home directory
 *  - relative     -> relative to the vault root
 */
export function resolveOutputDir(raw, app) {
  const value = String(raw ?? '').trim();
  if (!value) return defaultOutputDir(app);
  if (value === '~' || value.startsWith('~/') || value.startsWith('~\\')) {
    return path.join(os.homedir(), value.slice(2));
  }
  if (path.isAbsolute(value)) return value;
  const root = vaultRootDir(app);
  return root ? path.resolve(root, value) : path.resolve(value);
}

async function moveDir(from, to) {
  await fs.mkdir(path.dirname(to), { recursive: true });
  try {
    await fs.rename(from, to);
    return true;
  } catch {
    // Cross-volume move: stage the copy next to the destination so a failed
    // copy never leaves a half-migrated target.
    const staging = `${to}.migrating-${process.pid}`;
    try {
      await fs.rm(staging, { recursive: true, force: true });
      await fs.cp(from, staging, { recursive: true });
      await fs.rename(staging, to);
      return true;
    } catch {
      await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
      return false;
    }
  }
}

/**
 * Moves an old default output into the new vault default when the user still
 * uses the default (empty `outputDir` setting). Custom output directories are
 * never touched. A duplicate legacy copy is removed when the target already
 * has a non-empty cache.
 *
 * @param {{settings?:{outputDir?:string}, app?:object, target?:string, legacy?:string[]}} [options]
 * @returns {Promise<{moved:boolean, reason?:string, from?:string, to?:string}>}
 */
export async function migrateLegacyOutput({ settings, app, target, legacy } = {}) {
  if (settings && String(settings.outputDir || '').trim()) {
    return { moved: false, reason: 'custom-output' };
  }
  const to = target ?? resolveOutputDir('', app);
  const candidates = (legacy ?? [userCacheOutputDir(), legacyTempOutputDir()]).filter(
    dir => path.resolve(dir) !== path.resolve(to)
  );
  const existing = [];
  for (const dir of new Set(candidates)) {
    const stat = await fs.stat(dir).catch(() => null);
    if (stat && stat.isDirectory()) existing.push(dir);
  }
  if (!existing.length) return { moved: false, reason: 'no-legacy' };

  const dest = await fs.stat(to).catch(() => null);
  let destEmpty = false;
  if (dest && dest.isDirectory()) {
    destEmpty = (await fs.readdir(to).catch(() => [])).length === 0;
  }

  const from = existing[0];
  if (!dest || destEmpty) {
    if (dest && destEmpty) await fs.rm(to, { recursive: true, force: true });
    const ok = await moveDir(from, to);
    if (!ok) return { moved: false, reason: 'move-failed' };
    await fs.rm(from, { recursive: true, force: true }).catch(() => {});
  }

  // Any remaining legacy directory is a duplicate (target already had pages,
  // or several old defaults existed); the generated pages are disposable.
  for (const dir of existing) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
  return { moved: true, from, to };
}
