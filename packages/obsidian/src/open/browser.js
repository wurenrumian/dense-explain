/**
 * Opens a generated page in a browser.
 *
 * The point of leaving Obsidian is Chrome's own side panel (Gemini reads the
 * page you are on), so the default is a real Chrome window, not the embedded
 * webview. `default` uses the OS handler; `custom` takes an executable path.
 *
 * Pages are served from a loopback-only static server bound to 127.0.0.1
 * instead of file://: Chrome's Gemini side panel is not guaranteed to receive
 * page context for local files, while it reads http://127.0.0.1 pages the
 * same way as any other site. The output directory is already self-contained,
 * so this only adds a tiny read-only file handler and relative links keep
 * working. Users who prefer file:// can turn the setting off.
 */

import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export function chromeCandidates(platform = process.platform) {
  if (platform === 'win32') {
    const roots = [
      process.env.PROGRAMFILES,
      process.env['PROGRAMFILES(X86)'],
      process.env.LOCALAPPDATA
    ].filter(Boolean);
    return roots.map(root => `${root}\\Google\\Chrome\\Application\\chrome.exe`);
  }
  if (platform === 'darwin') {
    return [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium'
    ];
  }
  return [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ];
}

export function findChrome(settings) {
  if (settings.browserPath && fs.existsSync(settings.browserPath)) return settings.browserPath;
  return chromeCandidates().find(candidate => fs.existsSync(candidate)) || null;
}

/** Toggles the platform file manager at a folder (used by the ribbon menu). */
export function openFolder(folderPath) {
  try {
    const { shell } = require('electron');
    // openPath opens the OS file manager for a directory.
    const result = shell.openPath(folderPath);
    return { ok: true, result };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.mdx': 'text/plain; charset=utf-8',
  '.zip': 'application/zip'
};

/** One server per output directory, reused across opens until plugin unload. */
const outputServers = new Map();

/**
 * Starts (or reuses) a read-only static server for an output directory on an
 * OS-assigned loopback port. Every request is confined to that directory.
 */
export async function ensureOutputServer(outDir) {
  const root = path.resolve(outDir);
  const existing = outputServers.get(root);
  if (existing) return existing;

  const server = http.createServer(async (req, res) => {
    const send = (status, headers = {}, body = '') => {
      if (res.headersSent) {
        res.end();
        return;
      }
      res.writeHead(status, { 'Cache-Control': 'no-store', ...headers });
      if (req.method === 'HEAD') res.end();
      else res.end(body);
    };
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        send(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' }, 'Method Not Allowed');
        return;
      }
      const rawPath = String(req.url || '/').split('?')[0];
      let decoded;
      try {
        decoded = decodeURIComponent(rawPath);
      } catch {
        send(400, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Bad Request');
        return;
      }
      if (decoded.includes('\0')) {
        send(400, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Bad Request');
        return;
      }
      const relativePath = decoded === '/' ? '/index.html' : decoded;
      const filePath = path.resolve(root, `.${path.sep}${relativePath.replace(/^\/+/, '')}`);
      const relative = path.relative(root, filePath);
      if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
        send(403, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Forbidden');
        return;
      }
      const info = await fsPromises.stat(filePath);
      if (!info.isFile()) {
        send(404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Not Found');
        return;
      }
      const headers = {
        'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
        'Content-Length': info.size,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      };
      if (req.method === 'HEAD') {
        res.writeHead(200, headers);
        res.end();
        return;
      }
      res.writeHead(200, headers);
      const stream = fs.createReadStream(filePath);
      stream.on('error', () => res.destroy());
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    } catch {
      send(404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Not Found');
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const info = { root, port, url: `http://127.0.0.1:${port}`, server };
  server.on('close', () => {
    if (outputServers.get(root) === info) outputServers.delete(root);
  });
  outputServers.set(root, info);
  return info;
}

/** Stops every loopback static server started for generated pages. */
export function closeOutputServers() {
  for (const info of outputServers.values()) {
    try {
      info.server.close();
      info.server.closeAllConnections?.();
    } catch {
      // Already closed.
    }
  }
  outputServers.clear();
}

async function pageUrl(filePath, settings) {
  const fileUrl = pathToFileURL(filePath).href;
  if (settings.serveLocally === false) return { url: fileUrl, viaServer: null };
  try {
    const info = await ensureOutputServer(path.dirname(filePath));
    const name = encodeURIComponent(path.basename(filePath));
    return { url: `${info.url}/${name}`, viaServer: info.url };
  } catch {
    // A local server failure should still let the page open directly.
    return { url: fileUrl, viaServer: null };
  }
}

/**
 * @param {string} filePath Absolute path of the generated HTML
 * @param {object} settings
 * @returns {Promise<{ok:boolean, error?:string, via:string, url?:string, server?:string}>}
 */
export async function openPage(filePath, settings) {
  const resolved = await pageUrl(filePath, settings);
  const url = resolved.url;
  if (settings.browser === 'custom' || settings.browser === 'chrome') {
    const executable = findChrome(settings);
    if (executable) {
      spawn(executable, [url], { detached: true, stdio: 'ignore' }).unref();
      return {
        ok: true,
        via: executable,
        url,
        ...(resolved.viaServer ? { server: resolved.viaServer } : {})
      };
    }
    if (settings.browser === 'custom') {
      return { ok: false, via: 'custom', error: `找不到浏览器：${settings.browserPath || '（未设置路径）'}` };
    }
  }
  // Fall back to the OS handler (Windows/macOS/Linux all support openExternal).
  try {
    const { shell } = require('electron');
    shell.openExternal(url);
    return {
      ok: true,
      via: 'system',
      url,
      ...(resolved.viaServer ? { server: resolved.viaServer } : {})
    };
  } catch (error) {
    return { ok: false, via: 'system', error: error.message };
  }
}
