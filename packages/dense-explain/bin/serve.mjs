#!/usr/bin/env node
/**
 * Lightweight local preview server backed by the prebuilt modular runtime and
 * on-demand `@mdx-js/mdx` compilation (zero Vite runtime overhead).
 *
 * Cold start is <50 ms, every request compiles in tens of milliseconds, and an
 * SSE stream (`/events`) keeps the server alive while browser tabs stay open
 * and triggers automatic reload when a watched document changes on disk.
 *
 * This entry point dispatches to `serve/`: argument parsing, background daemon
 * controls, document/session helpers, HTTP routes and server lifecycle.
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, printUsage } from './serve/args.mjs';
import { reportLiveServer, startDetached, stopLiveServer } from './serve/daemon.mjs';
import { startPreviewServer } from './serve/server.mjs';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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
  const openDoc = options.open ? path.resolve(baseDir, options.open) : null;
  if (options.stop) return stopLiveServer(options.json);
  if (options.status) return reportLiveServer(options.json);
  if (options.detach && !process.env.DENSE_EXPLAIN_DETACHED) {
    return startDetached(argv, options);
  }

  return startPreviewServer(options, { baseDir, openDoc });
}
