/**
 * Shared background server lifecycle: state file, health probes, --stop,
 * --status and --detach.
 */

import { spawn } from 'node:child_process';
import { mkdir, open, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { liveStateFile, liveStateRoot } from '../live-state.mjs';
import { delay, reject } from './http.mjs';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const cliPath = path.join(packageRoot, 'bin', 'cli.mjs');

export async function readServerState(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

export async function serverAlive(url, timeoutMs = 800) {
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

export async function stopLiveServer(asJson) {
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

export async function reportLiveServer(asJson) {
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

export async function startDetached(argv, options) {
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
