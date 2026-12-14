/**
 * Getting a generated page out of the output directory.
 *
 * Two forms, because the trade-off is real:
 *  - single file: one HTML with the runtime and images inlined, portable but
 *    only the entry page (cross-page links cannot survive);
 *  - bundle: a zip of the entry page plus the pages it links to, the shared
 *    assets they reference, and the runtime they need. Links keep working.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { createZip } from './zip.js';

const FLAVOUR = /data-flavour="(lite|mermaid|math|full)"/;
const ASSET = /_assets\/([^"'\\\s)]+)/g;

const MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon'
};

/** Inlines runtime and images so one HTML file can be moved anywhere. */
export async function inlinePage({ outDir, file, runtimeDir }) {
  let html = await fs.readFile(file, 'utf8');
  const flavour = (html.match(FLAVOUR) || [null, 'lite'])[1];
  const runtime = runtimeDir ?? path.join(outDir, 'runtime', flavour);
  const [js, css] = await Promise.all([
    fs.readFile(path.join(runtime, 'runtime.js'), 'utf8'),
    fs.readFile(path.join(runtime, 'runtime.css'), 'utf8')
  ]);

  html = html
    .replace(/<link rel="stylesheet" href="[^"]*runtime\.css">/, () => `<style>${css}</style>`)
    .replace(/<script src="[^"]*runtime\.js"><\/script>/, () => `<script>${js}</script>`);

  const assets = new Set([...html.matchAll(ASSET)].map(match => decodeURIComponent(match[1])));
  for (const name of assets) {
    let data;
    try {
      data = await fs.readFile(path.join(outDir, '_assets', name));
    } catch {
      continue;
    }
    const uri = `data:${MIME[path.extname(name).toLowerCase()] || 'application/octet-stream'};base64,${data.toString('base64')}`;
    html = html.split(`_assets/${encodeURI(name)}`).join(uri).split(`_assets/${name}`).join(uri);
  }
  return html;
}

/**
 * @param {{outDir:string, slugs:string[], name:string}} options
 * @returns {Promise<{path:string, files:number, bytes:number}>}
 */
export async function exportBundle({ outDir, slugs, name }) {
  const entries = [];
  const flavours = new Set();
  const assets = new Set();

  for (const slug of slugs) {
    const pagePath = path.join(outDir, `${slug}.html`);
    const html = await fs.readFile(pagePath, 'utf8').catch(() => null);
    if (!html) continue;
    entries.push({ name: `${slug}.html`, data: html });
    const flavour = html.match(FLAVOUR);
    if (flavour) flavours.add(flavour[1]);
    for (const match of html.matchAll(ASSET)) assets.add(decodeURIComponent(match[1]));
  }

  for (const asset of assets) {
    const data = await fs.readFile(path.join(outDir, '_assets', asset)).catch(() => null);
    if (data) entries.push({ name: `_assets/${asset}`, data });
  }

  for (const flavour of flavours) {
    for (const file of ['runtime.js', 'runtime.css']) {
      const data = await fs.readFile(path.join(outDir, 'runtime', flavour, file)).catch(() => null);
      if (data) entries.push({ name: `runtime/${flavour}/${file}`, data });
    }
  }

  const archive = createZip(entries);
  const target = path.join(outDir, `${name}.zip`);
  await fs.writeFile(target, archive);
  return { path: target, files: entries.length, bytes: archive.length };
}
