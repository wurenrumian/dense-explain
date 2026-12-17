/**
 * Getting a generated page out of the output directory.
 *
 * Two forms, because the trade-off is real:
 *  - single file: one HTML with the modular runtime and images inlined,
 *    portable but only the entry page (cross-page links cannot survive);
 *  - bundle: a zip of the entry page plus the pages it links to, the shared
 *    assets they reference, and the runtime parts they need. Links keep working.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { IMAGE_MIME_TYPES } from '../../../../src/core/assets.js';
import { runtimeFilesForFeatures } from '../../../../src/core/compile.js';
import { escapeInlineScript, escapeInlineStyle } from '../../../../src/core/page-shell.js';
import { createZip } from './zip.js';

const FLAVOUR = /data-flavour="(lite|mermaid|math|full)"/;
const ASSET = /_assets\/([^"'\\\s)]+)/g;

function featuresForFlavour(flavour) {
  return {
    math: flavour === 'math' || flavour === 'full',
    pele: flavour === 'mermaid' || flavour === 'full'
  };
}

/** Inlines modular runtime files and images so one HTML file can be moved anywhere. */
export async function inlinePage({ outDir, file, runtimeDir }) {
  let html = await fs.readFile(file, 'utf8');
  const flavour = (html.match(FLAVOUR) || [null, 'lite'])[1];
  const { css: cssFiles, js: jsFiles } = runtimeFilesForFeatures(featuresForFlavour(flavour));
  const runtime = runtimeDir ?? path.join(outDir, 'runtime');

  for (const name of cssFiles) {
    const css = await fs.readFile(path.join(runtime, name), 'utf8');
    const pattern = new RegExp(`<link rel="stylesheet" href="[^"]*${name.replace('.', '\\.')}">`);
    html = html.replace(
      pattern,
      () => `<style data-de-runtime="${name}">${escapeInlineStyle(css)}</style>`
    );
  }
  for (const name of jsFiles) {
    const js = await fs.readFile(path.join(runtime, name), 'utf8');
    const pattern = new RegExp(`<script src="[^"]*${name.replace('.', '\\.')}"><\\/script>`);
    html = html.replace(
      pattern,
      () => `<script data-de-runtime="${name}">${escapeInlineScript(js)}</script>`
    );
  }

  const assets = new Set([...html.matchAll(ASSET)].map(match => decodeURIComponent(match[1])));
  for (const name of assets) {
    let data;
    try {
      data = await fs.readFile(path.join(outDir, '_assets', name));
    } catch {
      continue;
    }
    const mime = IMAGE_MIME_TYPES[path.extname(name).toLowerCase()] || 'application/octet-stream';
    const uri = `data:${mime};base64,${data.toString('base64')}`;
    html = html
      .split(`_assets/${encodeURI(name)}`)
      .join(uri)
      .split(`_assets/${name}`)
      .join(uri);
  }
  return html;
}

/**
 * @param {{outDir:string, slugs:string[], name:string}} options
 * @returns {Promise<{path:string, files:number, bytes:number}>}
 */
export async function exportBundle({ outDir, slugs, name }) {
  const entries = [];
  const runtimeFiles = new Set();
  const assets = new Set();

  for (const slug of slugs) {
    const pagePath = path.join(outDir, `${slug}.html`);
    const html = await fs.readFile(pagePath, 'utf8').catch(() => null);
    if (!html) continue;
    entries.push({ name: `${slug}.html`, data: html });
    const flavour = (html.match(FLAVOUR) || [null, 'lite'])[1];
    const { css, js } = runtimeFilesForFeatures(featuresForFlavour(flavour));
    for (const file of [...css, ...js]) runtimeFiles.add(file);
    for (const match of html.matchAll(ASSET)) assets.add(decodeURIComponent(match[1]));
  }

  for (const asset of assets) {
    const data = await fs.readFile(path.join(outDir, '_assets', asset)).catch(() => null);
    if (data) entries.push({ name: `_assets/${asset}`, data });
  }

  for (const file of runtimeFiles) {
    const data = await fs.readFile(path.join(outDir, 'runtime', file)).catch(() => null);
    if (data) entries.push({ name: `runtime/${file}`, data });
  }

  const archive = createZip(entries);
  const target = path.join(outDir, `${name}.zip`);
  await fs.writeFile(target, archive);
  return { path: target, files: entries.length, bytes: archive.length };
}
