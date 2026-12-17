/**
 * Preview server lifecycle: HTTP listener, shared state file, idle shutdown,
 * signals and opening the initial document.
 */

import { spawn } from 'node:child_process';
import { mkdir, rm, rmdir, writeFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { liveStateFile, liveStateRoot } from '../live-state.mjs';
import { resolveRuntimeRoot } from '../runtime-path.mjs';
import { readServerState } from './daemon.mjs';
import { createDocuments } from './documents.mjs';
import { RequestError, json } from './http.mjs';
import { createReloadHub } from './reload.mjs';
import { createRequestHandler } from './routes.mjs';

export async function startPreviewServer(options, { baseDir, openDoc }) {
  const root = options.root ? path.resolve(options.root) : null;
  const runtimeRoot = resolveRuntimeRoot();
  const stateDir = liveStateRoot();
  const stateFile = liveStateFile();
  const sessionDir = path.join(stateDir, 'sessions');
  const shotDir = path.join(stateDir, 'shots');

  const served = new Set();
  const sseClients = new Set();
  let lastActivity = Date.now();
  let closing = false;

  const httpServer = http.createServer();
  const reloadHub = createReloadHub();
  const docs = createDocuments({
    baseDir,
    root,
    stateDir,
    sessionDir,
    options,
    served
  });

  const cleanup = async () => {
    if (closing) return;
    closing = true;
    reloadHub.closeAll();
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
    await docs.cleanupSessions();
    await rmdir(stateDir).catch(() => {});
  };

  const getPort = () => {
    const address = httpServer.address();
    return address && typeof address === 'object' ? address.port : options.port;
  };

  const handle = createRequestHandler({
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
    touch: () => {
      lastActivity = Date.now();
    },
    onClose: () => cleanup().then(() => process.exit(0))
  });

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
    console.log('  stop: POST /close, or Ctrl+C');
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
