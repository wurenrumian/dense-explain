/**
 * CLI argument parsing and usage text for `dense-explain serve`.
 */

import { normalizeSkin, normalizeStyle } from '../../lib/model/skins.js';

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

export function printUsage() {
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

export function parseArgs(argv) {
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
