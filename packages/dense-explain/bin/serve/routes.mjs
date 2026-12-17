/**
 * HTTP route handlers for the local preview server.
 */

import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { countBySeverity } from '../../lib/model/validate-content.js';
import { RUNTIME_ALL_FILES } from '../../lib/core/runtime-manifest.js';
import { captureScreenshot, findBrowser } from '../preview.mjs';
import { MIME, hostAllowed, json, readBody, sessionName } from './http.mjs';

const RUNTIME_ALLOWED = new Set(RUNTIME_ALL_FILES);

export function createRequestHandler({
  options,
  baseDir,
  root,
  openDoc,
  runtimeRoot,
  sessionDir,
  shotDir,
  getPort,
  docs,
  reloadHub,
  served,
  sseClients,
  touch,
  onClose
}) {
  async function handle(req, res) {
    touch();
    const port = getPort();
    if (!hostAllowed(req.headers.host, port)) {
      return json(res, 403, { ok: false, error: 'Host not allowed (local-only server).' });
    }
    if (
      req.headers.origin &&
      !/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|$)/.test(req.headers.origin)
    ) {
      return json(res, 403, { ok: false, error: 'Cross-origin request refused.' });
    }

    let url;
    try {
      url = new URL(req.url, `http://127.0.0.1:${port}`);
    } catch {
      return json(res, 400, { ok: false, error: 'Bad request URL.' });
    }

    try {
      if (req.method === 'GET' && url.pathname === '/health') {
        return json(res, 200, {
          ok: true,
          pid: process.pid,
          root,
          uptimeMs: Math.round(process.uptime() * 1000),
          documents: served.size,
          clients: sseClients.size
        });
      }

      if (req.method === 'GET' && url.pathname.startsWith('/runtime/')) {
        const name = url.pathname.slice('/runtime/'.length);
        if (!RUNTIME_ALLOWED.has(name)) {
          return json(res, 404, { ok: false, error: 'Runtime asset not found.' });
        }
        const target = path.join(runtimeRoot, name);
        const body = await readFile(target);
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(name)] || 'application/octet-stream',
          'Content-Length': body.length,
          'Cache-Control': 'no-cache',
          'X-Content-Type-Options': 'nosniff'
        });
        res.end(body);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/asset') {
        const docParam = url.searchParams.get('doc');
        const srcParam = url.searchParams.get('src');
        if (!docParam || !srcParam || srcParam.includes('\0')) {
          return json(res, 400, { ok: false, error: 'Missing doc or src parameter.' });
        }
        const docFile = docs.resolveDoc(docParam);
        const docDir = path.dirname(docFile);
        const assetPath = path.resolve(docDir, srcParam);
        const rel = path.relative(root || docDir, assetPath);
        if (rel.startsWith('..') || path.isAbsolute(rel)) {
          return json(res, 403, { ok: false, error: 'Asset path outside allowed directory.' });
        }
        const body = await readFile(assetPath).catch(() => null);
        if (!body) return json(res, 404, { ok: false, error: 'Asset not found.' });
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(assetPath).toLowerCase()] || 'application/octet-stream',
          'Content-Length': body.length,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff'
        });
        res.end(body);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/events') {
        const fileParam = url.searchParams.get('file');
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive'
        });
        res.write(': connected\n\n');
        sseClients.add(res);
        const unwatch = fileParam ? reloadHub.watchForReload(fileParam, res) : () => {};
        const keepalive = setInterval(() => {
          try {
            res.write(': ping\n\n');
          } catch {
            // Closed.
          }
        }, 25000);
        keepalive.unref();
        req.on('close', () => {
          clearInterval(keepalive);
          unwatch();
          sseClients.delete(res);
          touch();
        });
        return;
      }

      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/preview')) {
        const docParam = url.searchParams.get('doc');
        const stateParam = url.searchParams.get('state');
        const plainParam = url.searchParams.get('plain') === '1';
        const appearance = docs.resolveAppearance({
          skin: url.searchParams.get('skin'),
          style: url.searchParams.get('style'),
          mode: url.searchParams.get('mode')
        });

        let file = openDoc;
        let originFile = openDoc;
        let watchFile = openDoc;
        if (stateParam) {
          const safe = sessionName(stateParam);
          file = path.join(sessionDir, `${safe}.mdx`);
          originFile = docs.originForSession(safe);
          watchFile = originFile || file;
        } else if (docParam) {
          file = docs.resolveDoc(docParam);
          originFile = file;
          watchFile = file;
        }

        if (!file) {
          const scope = root
            ? `path inside ${root.replace(/&/g, '&amp;')}`
            : 'local .md or .mdx path';
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store'
          });
          res.end(
            `<!doctype html><meta charset="utf-8"><title>dense-explain serve</title>
<body style="font:15px/1.6 system-ui;padding:2rem;max-width:44rem">
<h1>dense-explain serve</h1>
<p>Ready. Open <code>/?doc=&lt;${scope}&gt;</code>, or POST a fragment to <code>/render</code>.</p>
<ul><li><code>POST /render {"source":"## Hi"}</code> → preview URL</li>
<li><code>POST /shot {"source":"## Hi"}</code> → PNG path</li>
<li><code>POST /close</code> → stop</li></ul></body>`
          );
          return;
        }

        const prepared = await docs.prepareDocument(file, { plain: plainParam });
        served.add(originFile || file);
        const html = await docs.renderLivePage({
          source: prepared.source,
          analysis: prepared.analysis,
          originFile,
          watchFile,
          plain: plainParam,
          appearance
        });
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store'
        });
        res.end(html);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/render') {
        if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) {
          return json(res, 415, { ok: false, error: 'Content-Type must be application/json.' });
        }
        const payload = await readBody(req);
        const appearance = docs.resolveAppearance(payload);
        const { file, doc, prepared } = await docs.fileForRequest(payload);
        const { error, warning } = countBySeverity(prepared.analysis.diagnostics);
        if (error) {
          return json(res, 422, {
            ok: false,
            file,
            diagnostics: prepared.analysis.diagnostics,
            error: `${error} validation error(s).`
          });
        }
        return json(res, 200, {
          ok: true,
          url: docs.previewUrlFor(
            file,
            payload.session,
            appearance,
            Boolean(payload.plain),
            getPort()
          ),
          doc,
          file,
          diagnostics: prepared.analysis.diagnostics,
          warnings: warning
        });
      }

      if (req.method === 'POST' && url.pathname === '/shot') {
        if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) {
          return json(res, 415, { ok: false, error: 'Content-Type must be application/json.' });
        }
        const payload = await readBody(req);
        const appearance = docs.resolveAppearance(payload);
        const { file, prepared } = await docs.fileForRequest(payload);
        const { error } = countBySeverity(prepared.analysis.diagnostics);
        if (error) {
          return json(res, 422, {
            ok: false,
            file,
            diagnostics: prepared.analysis.diagnostics,
            error: `${error} validation error(s).`
          });
        }
        const browser = findBrowser(options.browser);
        if (!browser) {
          return json(res, 500, {
            ok: false,
            error: 'No Chrome/Edge found. Install one, set CHROME_PATH, or pass --browser.'
          });
        }
        const pageUrl = docs.previewUrlFor(
          file,
          payload.session,
          appearance,
          Boolean(payload.plain),
          getPort()
        );
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const png = payload.output
          ? path.resolve(baseDir, payload.output)
          : path.join(shotDir, `${payload.session || 'default'}-${stamp}.png`);
        await mkdir(path.dirname(png), { recursive: true });
        const started = Date.now();
        const bytes = await captureScreenshot({
          browser,
          html: pageUrl,
          png,
          width: payload.width || 1440,
          height: payload.height || 1000,
          waitMs: payload.wait || 5000,
          selector: payload.selector || null,
          section: payload.section || null,
          pad: payload.pad || 0
        });
        return json(res, 200, { ok: true, png, bytes, ms: Date.now() - started, url: pageUrl });
      }

      if (req.method === 'POST' && url.pathname === '/close') {
        json(res, 200, { ok: true, closing: true });
        setTimeout(() => onClose(), 20);
        return;
      }

      return json(res, 404, { ok: false, error: `No route for ${req.method} ${url.pathname}` });
    } catch (error) {
      return json(res, error.status || 500, { ok: false, error: error.message });
    }
  }

  return handle;
}
