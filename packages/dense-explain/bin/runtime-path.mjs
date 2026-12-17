import { existsSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inlineLocalAssets } from '../lib/core/assets.js';
import { compileMdxSource } from '../lib/core/compile.js';
import {
  CLI_APPEARANCE_KEY,
  CLI_LEGACY_APPEARANCE_KEY,
  loadRuntimeFiles,
  renderPageHtml
} from '../lib/core/page-shell.js';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let writeCounter = 0;

/**
 * Finds the prebuilt modular runtime directory (`core.{js,css}`, `math.{js,css}`,
 * `pele.js`): prefers the packaged copy shipped inside npm tarballs and falls
 * back to `packages/runtime/dist` inside the monorepo.
 */
export function resolveRuntimeRoot() {
  const packaged = path.join(packageRoot, 'runtime');
  if (existsSync(path.join(packaged, 'core.js'))) return packaged;
  const monorepo = path.resolve(packageRoot, '../runtime/dist');
  if (existsSync(path.join(monorepo, 'core.js'))) return monorepo;
  throw new Error(
    'Dense Explain prebuilt runtime is missing. Run "npm run build:runtime" or reinstall the package.'
  );
}

/**
 * Atomically replaces `output` with `contents`, with a safe backup-and-swap
 * fallback for Windows when the destination file is momentarily locked.
 */
export async function writeFileAtomic(output, contents) {
  await mkdir(path.dirname(output), { recursive: true });
  const temp = path.join(
    path.dirname(output),
    `.dense-explain-${process.pid}-${(writeCounter += 1)}.tmp.html`
  );
  await writeFile(temp, contents, 'utf8');
  try {
    try {
      await rename(temp, output);
    } catch (error) {
      if (error.code !== 'EEXIST' && error.code !== 'EPERM' && error.code !== 'EACCES') throw error;
      const backup = `${output}.bak-${process.pid}-${Date.now()}`;
      let hasBackup = false;
      try {
        await rename(output, backup);
        hasBackup = true;
      } catch (backupError) {
        if (backupError.code !== 'ENOENT') throw backupError;
      }
      try {
        await rename(temp, output);
      } catch (swapError) {
        if (hasBackup) await rename(backup, output);
        throw swapError;
      }
      if (hasBackup) await rm(backup, { force: true });
    }
  } finally {
    await rm(temp, { force: true }).catch(() => {});
  }
}

/**
 * Compiles scroll MDX source and assembles a self-contained single-file HTML
 * page using the prebuilt modular runtime (~30-80 ms per page, zero Vite).
 */
export async function buildStandalonePage({
  source,
  baseDir,
  output,
  title = null,
  analysis = null,
  plain = false,
  inlineAssets = false,
  skin = null,
  style = null,
  defaultMode = null
}) {
  const { code: withAssets } = inlineLocalAssets(source, {
    baseDir,
    defaultInline: Boolean(inlineAssets)
  });
  const compiled = await compileMdxSource(withAssets, {
    plain: Boolean(plain),
    analysis,
    fallbackTitle: title || 'Dense Explain'
  });
  const runtimeRoot = resolveRuntimeRoot();
  const runtime = await loadRuntimeFiles(runtimeRoot, compiled.features);
  const html = renderPageHtml({
    code: compiled.code,
    title: title || compiled.title,
    features: compiled.features,
    defaults: {
      skin: skin || 'aurora',
      mode: defaultMode || 'system',
      style: style || 'manuscript'
    },
    inlineRuntime: runtime,
    appearanceStorageKey: CLI_APPEARANCE_KEY,
    legacyAppearanceKey: CLI_LEGACY_APPEARANCE_KEY
  });
  await writeFileAtomic(output, html);
  return { compiled, bytes: Buffer.byteLength(html, 'utf8') };
}
