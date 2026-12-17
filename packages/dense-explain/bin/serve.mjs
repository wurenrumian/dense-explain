#!/usr/bin/env node
/**
 * Lightweight local preview server backed by the prebuilt modular runtime and
 * on-demand `@mdx-js/mdx` compilation (zero Vite runtime overhead).
 *
 * Cold start is <50 ms, every request compiles in tens of milliseconds, and an
 * SSE stream (`/events`) keeps the server alive while browser tabs stay open
 * and triggers automatic reload when a watched document changes on disk.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { mkdir, open, readFile, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeMdxSource, countBySeverity } from '../lib/model/validate-content.js';
import { normalizeSkin, normalizeStyle } from '../lib/model/skins.js';
import { IMAGE_MIME_TYPES, rewriteAssetSourcesSync } from '../lib/core/assets.js';
import { RUNTIME_ALL_FILES, compileMdxSource, markdownToScrollMdx } from '../lib/core/compile.js';
import {
  CLI_APPEARANCE_KEY,
  CLI_LEGACY_APPEARANCE_KEY,
  renderPageHtml
} from '../lib/core/page-shell.js';
import { liveStateFile, liveStateRoot } from './live-state.mjs';
import { resolveRuntimeRoot } from './runtime-path.mjs';
import {
  captureScreenshot,
  findBrowser,
  isMermaidInput,
  mermaidPreviewSource,
  wrapFixtureSource
} from './preview.mjs';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cliPath = path.join(packageRoot, 'bin', 'cli.mjs');
const RUNTIME_ALLOWED = new Set(RUNTIME_ALL_FILES);

const MIME = {
  ...IMAGE_MIME_TYPES,
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm'
};

const VALUE_FLAGS = new Set([
  '--port',
  '--host',
  '--root',
  '--open',
  '--skin',
  '--style',
  '--default-mode',
  '--features',
  '--idle',
  '--browser'
]);

function printUsage() {
  console.log(`Usage: npx dense-explain serve [options]

Starts a local, lightweight preview server backed by the prebuilt modular
runtime and on-demand MDX compilation (tens of milliseconds per render).
Nothing leaves 127.0.0.1 and there is no token: same-user local tools are
trusted, and the server refuses non-loopback hosts and cross-site requests.

  --port <n>                   Port to listen on (default 0: the OS picks a free
                               high port; pass a number only to pin it)
  --host <addr>                Bind address (default 127.0.0.1; loopback only)
  --root <dir>                 Optional allowlist for document paths (default:
                               any local .md/.mdx/.mmd/.mermaid; one server
                               serves the machine)
  --open <file>                Initial document served at / (.md/.mdx/.mmd/.mermaid)
  --skin <id>                  Default palette baked into the shell
  --style <id>                 Default component style baked into the shell
  --default-mode <mode>        dark | light | system
  --features <auto|text|full>  Compatibility option (modular runtime loads addons on demand)
  --idle <10m|30s|0>           Shut down after inactivity with no open tabs (0 disables)
  --browser <path>             Chrome/Edge binary for POST /shot
  --detach                     Start in the background (no terminal is kept),
                               write the state under the user's home
                               (~/.dense-explain/server.json), and reuse a
                               healthy machine-wide instance instead of another
  --stop                       Stop the shared background instance
  --status                     Report whether the shared background instance is alive
  --json                       Print a machine-readable ready line
  -h, --help                   Show this text

Endpoints:
  GET  /?doc=<path>            The real scroll page for a document (live reload enabled)
  POST /render {source|doc}    Wrap/validate a document; returns its preview URL
  POST /shot   {source|doc, selector?, section?}
                               Capture a PNG into the user state dir (shots/)
  GET  /health                 pid, uptime, served documents and active tabs
  POST /close                  Shut the server down

Relative images keep working for GET /?doc= (served from the document's folder).
Screenshots need Node 22+.`);
}

function fail(message) {
  throw new Error(message);
}

function parseDuration(value, flag) {
  const match = /^(\d+)(ms|s|m|h)?$/.exec(String(value).trim());
  if (!match) fail(`${flag} needs a duration like 30s, 10m or 0, got: ${value}`);
  const unit = match[2] || 'ms';
  const factor = { ms: 1, s: 1000, m: 60000, h: 3600000 }[unit];
  return Number.parseInt(match[1], 10) * factor;
}

function parseArgs(argv) {
  const options = {
    port: 0,
    host: '127.0.0.1',
    root: null,
    open: null,
    skin: null,
    style: null,
    defaultMode: null,
    features: 'auto',
    idle: 10 * 60 * 1000,
    browser: null,
    detach: false,
    stop: false,
    status: false,
    json: false,
    help: false,
    version: false
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    if (arg === '--version' || arg === '-v') {
      options.version = true;
      continue;
    }
    if (arg === '--json') {
      options.json = true;
      continue;
    }
    if (arg === '--detach') {
      options.detach = true;
      continue;
    }
    if (arg === '--stop') {
      options.stop = true;
      continue;
    }
    if (arg === '--status') {
      options.status = true;
      continue;
    }
    if (VALUE_FLAGS.has(arg)) {
      const value = argv[i + 1];
      if (value === undefined || (value.startsWith('-') && value.length > 1)) {
        fail(`Missing value for ${arg}`);
      }
      i += 1;
      if (arg === '--port') options.port = Number.parseInt(value, 10);
      else if (arg === '--host') options.host = value;
      else if (arg === '--root') options.root = value;
      else if (arg === '--open') options.open = value;
      else if (arg === '--skin') options.skin = value;
      else if (arg === '--style') options.style = value;
      else if (arg === '--default-mode') options.defaultMode = value;
      else if (arg === '--features') options.features = value;
      else if (arg === '--idle') options.idle = parseDuration(value, arg);
      else if (arg === '--browser') options.browser = value;
      continue;
    }
    if (arg.startsWith('-') && arg.length > 1) fail(`Unknown flag: ${arg}`);
    if (options.open) fail('Provide one initial document; use --open <file>.');
    options.open = arg;
  }
  if (!Number.isFinite(options.port) || options.port < 0 || options.port > 65535) {
    fail(`--port must be 0-65535, got: ${options.port}`);
  }
  if (options.host !== '127.0.0.1' && options.host !== 'localhost' && options.host !== '::1') {
    fail('serve is local-only: --host must be 127.0.0.1, localhost or ::1');
  }
  if (options.skin !== null && !normalizeSkin(options.skin)) fail(`Unknown skin: ${options.skin}`);
  if (options.style !== null && !normalizeStyle(options.style)) {
    fail(`Unknown component style: ${options.style}`);
  }
  if (options.defaultMode !== null && !['dark', 'light', 'system'].includes(options.defaultMode)) {
    fail(`Invalid --default-mode: ${options.defaultMode} (use dark, light or system)`);
  }
  if (!['auto', 'text', 'full'].includes(options.features)) {
    fail(`Invalid --features: ${options.features} (use auto, text or full)`);
  }
  return options;
}

const MAX_BODY = 4 * 1024 * 1024;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function reject(status, message) {
  throw new RequestError(status, message);
}

function json(res, status, payload) {
  const body = `${JSON.stringify(payload, null, 2)}\n`;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, rej) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY) {
        rej(new RequestError(413, `Request body exceeds ${MAX_BODY} bytes.`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text.trim()) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        rej(new RequestError(400, 'Request body must be JSON.'));
      }
    });
    req.on('error', rej);
  });
}

function assertDocument(file) {
  const ext = path.extname(file).toLowerCase();
  if (!['.mdx', '.md', '.mmd', '.mermaid'].includes(ext))
    reject(400, `Not an .mdx, .md, .mmd or .mermaid file: ${file}`);
  try {
    fs.statSync(file);
  } catch {
    reject(404, `Input does not exist: ${file}`);
  }
  return ext;
}

function sessionName(value) {
  return /^[A-Za-z0-9_-]{1,40}$/.test(value || '') ? value : 'default';
}

function hostAllowed(hostHeader, port) {
  if (!hostHeader) return false;
  const allowed = new Set([
    `127.0.0.1:${port}`,
    `localhost:${port}`,
    `[::1]:${port}`,
    '127.0.0.1',
    'localhost',
    '[::1]'
  ]);
  return allowed.has(hostHeader.toLowerCase());
}

async function readServerState(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

async function serverAlive(url, timeoutMs = 800) {
  if (!url) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${url.replace(/\/$/, '')}/health`, {
      signal: controller.signal
    });
    if (!response.ok) return false;
    const body = await response.json();
    return body?.ok === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function printServerState(state, asJson) {
  if (asJson) {
    process.stdout.write(
      `${JSON.stringify(
        {
          ok: true,
          url: state.url,
          port: state.port,
          pid: state.pid,
          root: state.root,
          detached: true
        },
        null,
        2
      )}\n`
    );
    return;
  }
  console.log(`Live preview: ${state.url}  (pid ${state.pid}, detached)`);
}

async function stopLiveServer(asJson) {
  const stateFile = liveStateFile();
  const state = await readServerState(stateFile);
  if (!state) {
    if (asJson) process.stdout.write(`${JSON.stringify({ ok: true, running: false }, null, 2)}\n`);
    else console.log('No running preview server.');
    return 0;
  }
  try {
    await fetch(`${state.url.replace(/\/$/, '')}/close`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    });
  } catch {
    // Already stopped.
  }
  for (let i = 0; i < 50; i += 1) {
    if (!(await serverAlive(state.url))) break;
    await delay(100);
  }
  await rm(stateFile, { force: true }).catch(() => {});
  if (asJson) {
    process.stdout.write(
      `${JSON.stringify({ ok: true, stopped: true, pid: state.pid }, null, 2)}\n`
    );
  } else {
    console.log(`Stopped preview server (pid ${state.pid}).`);
  }
  return 0;
}

async function reportLiveServer(asJson) {
  const state = await readServerState(liveStateFile());
  if (!state) {
    if (asJson) process.stdout.write(`${JSON.stringify({ ok: true, running: false }, null, 2)}\n`);
    else console.log('No running preview server.');
    return 0;
  }
  const running = await serverAlive(state.url);
  if (asJson) {
    process.stdout.write(
      `${JSON.stringify(
        { ok: true, running, url: state.url, pid: state.pid, root: state.root },
        null,
        2
      )}\n`
    );
  } else {
    console.log(
      running
        ? `Running: ${state.url}  (pid ${state.pid})`
        : `Stale server.json for ${state.url} (pid ${state.pid}); run serve --stop.`
    );
  }
  return running ? 0 : 1;
}

async function startDetached(argv, options) {
  const stateDir = liveStateRoot();
  const stateFile = liveStateFile();
  const lockFile = path.join(stateDir, 'server.lock');
  const existing = await readServerState(stateFile);
  if (existing && (await serverAlive(existing.url))) {
    printServerState(existing, options.json);
    return 0;
  }

  await mkdir(stateDir, { recursive: true });
  let lockHandle = null;
  const lockDeadline = Date.now() + 35000;
  while (!lockHandle && Date.now() < lockDeadline) {
    try {
      lockHandle = await open(lockFile, 'wx');
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const alive = await readServerState(stateFile);
      if (alive && (await serverAlive(alive.url))) {
        printServerState(alive, options.json);
        return 0;
      }
      const info = await stat(lockFile).catch(() => null);
      if (info && Date.now() - info.mtimeMs > 35000) {
        await rm(lockFile, { force: true }).catch(() => {});
      }
      await delay(100);
    }
  }
  if (!lockHandle) reject(500, `Timed out waiting for preview server lock (${lockFile}).`);

  try {
    const raced = await readServerState(stateFile);
    if (raced && (await serverAlive(raced.url))) {
      printServerState(raced, options.json);
      return 0;
    }

    const args = argv.filter(arg => arg !== '--detach');
    const child = spawn(process.execPath, [cliPath, 'serve', ...args], {
      cwd: process.cwd(),
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: { ...process.env, DENSE_EXPLAIN_DETACHED: '1' }
    });
    child.unref();

    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      const state = await readServerState(stateFile);
      if (state && (await serverAlive(state.url))) {
        printServerState(state, options.json);
        return 0;
      }
      await delay(100);
    }
    reject(500, `Detached server did not become ready within 30s (state: ${stateFile}).`);
  } finally {
    await lockHandle.close().catch(() => {});
    await rm(lockFile, { force: true }).catch(() => {});
  }
}

function liveReloadScript(watchedFile) {
  if (!watchedFile) return '';
  const url = `/events?file=${encodeURIComponent(watchedFile)}`;
  return `<script>
(function () {
  if (typeof EventSource !== 'function') return;
  try {
    var es = new EventSource(${JSON.stringify(url)});
    es.addEventListener('reload', function () { location.reload(); });
  } catch (e) {}
})();
</script>`;
}

export async function serveCommand(argv) {
  try {
    return await runServe(argv);
  } catch (error) {
    console.error(`❌ ${error.message}`);
    return 1;
  }
}

async function runServe(argv) {
  const options = parseArgs(argv);
  if (options.version) {
    const pkg = JSON.parse(await readFile(path.join(packageRoot, 'package.json'), 'utf8'));
    console.log(pkg.version);
    return 0;
  }
  if (options.help) {
    printUsage();
    return 0;
  }

  const baseDir = process.cwd();
  const root = options.root ? path.resolve(options.root) : null;
  const openDoc = options.open ? path.resolve(baseDir, options.open) : null;
  if (options.stop) return stopLiveServer(options.json);
  if (options.status) return reportLiveServer(options.json);
  if (options.detach && !process.env.DENSE_EXPLAIN_DETACHED) {
    return startDetached(argv, options);
  }

  const runtimeRoot = resolveRuntimeRoot();
  const stateDir = liveStateRoot();
  const stateFile = liveStateFile();
  const sessionDir = path.join(stateDir, 'sessions');
  const shotDir = path.join(stateDir, 'shots');

  function resolveDoc(input) {
    const absolute = path.resolve(baseDir, input);
    if (!root) return absolute;
    const relative = path.relative(root, absolute);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      reject(403, `Path is outside --root: ${input}`);
    }
    return absolute;
  }

  const created = new Set();
  const sessionOrigins = new Map();
  const served = new Set();
  const watchers = new Map();
  const sseClients = new Set();
  let lastActivity = Date.now();
  let closing = false;

  const httpServer = http.createServer();

  const cleanup = async () => {
    if (closing) return;
    closing = true;
    for (const entry of watchers.values()) {
      try {
        entry.watcher.close();
      } catch {
        // Ignore already-closed watchers.
      }
    }
    watchers.clear();
    for (const res of sseClients) {
      try {
        res.end();
      } catch {
        // Ignore closed socket.
      }
    }
    sseClients.clear();
    await new Promise(resolve => {
      httpServer.close(resolve);
      httpServer.closeAllConnections?.();
    });
    const state = await readServerState(stateFile);
    if (!state || state.pid === process.pid) await rm(stateFile, { force: true }).catch(() => {});
    for (const file of created) await rm(file, { force: true }).catch(() => {});
    await rmdir(sessionDir).catch(() => {});
    await rmdir(stateDir).catch(() => {});
  };

  function watchForReload(file, res) {
    let entry = watchers.get(file);
    if (!entry) {
      const subscribers = new Set();
      let debounce = null;
      let watcher = null;
      try {
        watcher = fs.watch(file, () => {
          clearTimeout(debounce);
          debounce = setTimeout(() => {
            for (const client of subscribers) {
              try {
                client.write('event: reload\ndata: 1\n\n');
              } catch {
                // Handled by close event.
              }
            }
          }, 80);
        });
        watcher.on('error', () => {});
      } catch {
        // File might not be watchable; keep SSE open for keepalive anyway.
      }
      entry = { watcher, subscribers };
      watchers.set(file, entry);
    }
    entry.subscribers.add(res);
    return () => {
      entry.subscribers.delete(res);
      if (entry.subscribers.size === 0) {
        try {
          entry.watcher?.close();
        } catch {
          // Ignore.
        }
        watchers.delete(file);
      }
    };
  }

  async function materialize(source, { session = 'default', origin = null } = {}) {
    const safeSession = sessionName(session);
    await mkdir(sessionDir, { recursive: true });
    const file = path.join(sessionDir, `${safeSession}.mdx`);
    await writeFile(file, source, 'utf8');
    created.add(file);
    if (origin) sessionOrigins.set(safeSession, origin);
    else sessionOrigins.delete(safeSession);
    return file;
  }

  async function prepareDocument(input, { fallbackTitle, plain = false } = {}) {
    const ext = assertDocument(input);
    const raw = await readFile(input, 'utf8');
    if (isMermaidInput(input)) {
      const wrapped = mermaidPreviewSource(raw, {
        fallbackTitle: fallbackTitle || path.basename(input, ext)
      });
      return {
        source: wrapped.source,
        fragment: true,
        original: input,
        ext,
        plain: false,
        analysis: analyzeMdxSource(wrapped.source, { filePath: input })
      };
    }
    if (ext === '.md') {
      const source = markdownToScrollMdx(raw, {
        fallbackTitle: fallbackTitle || path.basename(input, ext),
        plain: Boolean(plain)
      });
      return {
        source,
        fragment: false,
        original: input,
        ext,
        plain: Boolean(plain),
        analysis: analyzeMdxSource(source, { filePath: input })
      };
    }
    const wrapped = wrapFixtureSource(raw, {
      fallbackTitle: fallbackTitle || path.basename(input, ext)
    });
    return {
      source: wrapped.source,
      fragment: wrapped.fragment,
      original: input,
      ext,
      plain: Boolean(plain),
      analysis: analyzeMdxSource(wrapped.source, { filePath: input })
    };
  }

  function resolveAppearance(input = {}) {
    const skin = input.skin ? normalizeSkin(input.skin) : null;
    if (input.skin && !skin) reject(400, `Unknown skin: ${input.skin}`);
    const style = input.style ? normalizeStyle(input.style) : null;
    if (input.style && !style) reject(400, `Unknown component style: ${input.style}`);
    const mode = input.defaultMode || input.mode || null;
    if (mode && !['dark', 'light', 'system'].includes(mode)) {
      reject(400, `Invalid defaultMode: ${mode} (use dark, light or system)`);
    }
    return {
      skin: skin || (options.skin ? normalizeSkin(options.skin) : null),
      style: style || (options.style ? normalizeStyle(options.style) : null),
      defaultMode: mode || options.defaultMode || null
    };
  }

  async function renderLivePage({ source, analysis, originFile, watchFile, plain, appearance }) {
    const rewritten = originFile
      ? rewriteAssetSourcesSync(source, {
          resolveJsx: ({ src }) =>
            !src || /^(https?:|data:|\/|#)/i.test(src)
              ? null
              : `/asset?doc=${encodeURIComponent(originFile)}&src=${encodeURIComponent(src)}`,
          resolveMarkdown: ({ src }) =>
            !src || /^(https?:|data:|\/|#)/i.test(src)
              ? null
              : `/asset?doc=${encodeURIComponent(originFile)}&src=${encodeURIComponent(src)}`
        }).code
      : source;

    const compiled = await compileMdxSource(rewritten, {
      plain: Boolean(plain),
      analysis,
      fallbackTitle: originFile ? path.parse(originFile).name : 'Dense Explain'
    });
    const errors = countBySeverity(compiled.diagnostics).error;
    const headComments = errors ? [`${errors} validation error(s)`] : [];

    return renderPageHtml({
      code: compiled.code,
      title: compiled.title,
      features: compiled.features,
      defaults: {
        skin: appearance.skin || 'aurora',
        mode: appearance.defaultMode || 'system',
        style: appearance.style || 'manuscript'
      },
      runtimeHref: '/runtime',
      appearanceStorageKey: CLI_APPEARANCE_KEY,
      legacyAppearanceKey: CLI_LEGACY_APPEARANCE_KEY,
      headComments,
      extraBodyScripts: liveReloadScript(watchFile)
    });
  }

  async function fileForRequest(payload) {
    if (payload.doc) {
      const file = resolveDoc(payload.doc);
      const label = path.relative(baseDir, file);
      const docLabel = label.startsWith('..') ? file : label.split(path.sep).join('/');
      const prepared = await prepareDocument(file, {
        fallbackTitle: payload.title,
        plain: Boolean(payload.plain)
      });
      served.add(file);
      if (prepared.ext === '.mdx' && !prepared.fragment) {
        return { file, doc: docLabel, origin: file, prepared };
      }
      const materialized = await materialize(prepared.source, {
        session: payload.session,
        origin: file
      });
      return { file: materialized, doc: docLabel, origin: file, prepared };
    }
    if (typeof payload.source === 'string') {
      const wrapped = wrapFixtureSource(payload.source, {
        fallbackTitle: payload.title || 'Preview'
      });
      const materialized = await materialize(wrapped.source, { session: payload.session });
      const analysis = analyzeMdxSource(wrapped.source, { filePath: materialized });
      return {
        file: materialized,
        doc: null,
        origin: null,
        prepared: { source: wrapped.source, fragment: wrapped.fragment, plain: false, analysis }
      };
    }
    reject(400, 'Provide either "doc" (a path) or "source" (MDX text).');
  }

  function previewUrlFor(file, session, appearance = {}, plain = false) {
    const portNow = httpServer.address().port;
    const underState = file.startsWith(`${stateDir}${path.sep}`);
    const params = new URLSearchParams();
    if (underState) params.set('state', sessionName(session));
    else params.set('doc', file);
    if (appearance.skin) params.set('skin', appearance.skin);
    if (appearance.style) params.set('style', appearance.style);
    if (appearance.defaultMode) params.set('mode', appearance.defaultMode);
    if (plain) params.set('plain', '1');
    return `http://127.0.0.1:${portNow}/?${params.toString()}`;
  }

  async function handle(req, res) {
    lastActivity = Date.now();
    const address = httpServer.address();
    const port = address && typeof address === 'object' ? address.port : options.port;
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
        const docFile = resolveDoc(docParam);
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
        const unwatch = fileParam ? watchForReload(fileParam, res) : () => {};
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
          lastActivity = Date.now();
        });
        return;
      }

      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/preview')) {
        const docParam = url.searchParams.get('doc');
        const stateParam = url.searchParams.get('state');
        const plainParam = url.searchParams.get('plain') === '1';
        const appearance = resolveAppearance({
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
          originFile = sessionOrigins.get(safe) || null;
          watchFile = originFile || file;
        } else if (docParam) {
          file = resolveDoc(docParam);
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

        const prepared = await prepareDocument(file, { plain: plainParam });
        served.add(originFile || file);
        const html = await renderLivePage({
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
        const appearance = resolveAppearance(payload);
        const { file, doc, prepared } = await fileForRequest(payload);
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
          url: previewUrlFor(file, payload.session, appearance, Boolean(payload.plain)),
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
        const appearance = resolveAppearance(payload);
        const { file, prepared } = await fileForRequest(payload);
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
        const pageUrl = previewUrlFor(file, payload.session, appearance, Boolean(payload.plain));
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
        setTimeout(() => cleanup().then(() => process.exit(0)), 20);
        return;
      }

      return json(res, 404, { ok: false, error: `No route for ${req.method} ${url.pathname}` });
    } catch (error) {
      return json(res, error.status || 500, { ok: false, error: error.message });
    }
  }

  httpServer.on('request', async (req, res) => {
    if (closing) return;
    try {
      await handle(req, res);
    } catch (error) {
      if (!res.headersSent) json(res, error.status || 500, { ok: false, error: error.message });
    }
  });

  await new Promise((resolve, rej) => {
    httpServer.once('error', error => {
      if (error.code === 'EADDRINUSE' || error.code === 'EACCES') {
        rej(
          new RequestError(
            409,
            `Cannot listen on ${options.host}:${options.port} (${error.code}). ` +
              'Use --port 0 to let the OS pick a free port.'
          )
        );
        return;
      }
      rej(error);
    });
    httpServer.listen(options.port, options.host, resolve);
  });
  const port = httpServer.address().port;
  const url = `http://127.0.0.1:${port}/`;

  await mkdir(stateDir, { recursive: true });
  await writeFile(
    stateFile,
    `${JSON.stringify(
      { ok: true, url, port, pid: process.pid, root, startedAt: new Date().toISOString() },
      null,
      2
    )}\n`,
    'utf8'
  );

  if (options.json) {
    process.stdout.write(
      `${JSON.stringify({ ok: true, url, port, pid: process.pid, root }, null, 2)}\n`
    );
  } else {
    console.log(`Dense Explain live preview: ${url}`);
    console.log(`  root: ${root || '(any local path)'}`);
    console.log(`  doc:  ${url}?doc=<${root ? 'path inside root' : 'local path'}>`);
    console.log(`  stop: POST /close, or Ctrl+C`);
  }

  if (openDoc) {
    const openUrl = `${url}?doc=${encodeURIComponent(openDoc)}`;
    const [command, args] =
      process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '', openUrl]]
        : process.platform === 'darwin'
          ? ['open', [openUrl]]
          : ['xdg-open', [openUrl]];
    spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  }

  if (options.idle > 0) {
    const timer = setInterval(
      () => {
        if (sseClients.size === 0 && Date.now() - lastActivity >= options.idle) {
          clearInterval(timer);
          console.log(`Idle for ${Math.round(options.idle / 1000)}s; shutting down.`);
          cleanup().then(() => process.exit(0));
        }
      },
      Math.min(30000, Math.max(1000, options.idle / 2))
    );
    timer.unref();
  }

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      cleanup().then(() => process.exit(0));
    });
  }

  return new Promise(() => {});
}
