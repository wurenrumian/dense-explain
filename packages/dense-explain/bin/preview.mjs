#!/usr/bin/env node
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile } from 'node:fs/promises';
import { statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { analyzeMdxSource, countBySeverity } from '../lib/model/validate-content.js';
import { normalizeSkin, normalizeStyle } from '../lib/model/skins.js';
import { markdownToScrollMdx } from '../lib/core/compile.js';
import { findBrowser as findSharedBrowser } from '../lib/core/browser.js';
import { liveStateFile } from './live-state.mjs';
import { buildStandalonePage } from './runtime-path.mjs';
import {
  isMermaidInput,
  mermaidPreviewSource,
  splitFrontmatter,
  wrapFixtureSource
} from './wrap.mjs';
import { captureScreenshot } from './cdp.mjs';

export {
  captureScreenshot,
  isMermaidInput,
  mermaidPreviewSource,
  splitFrontmatter,
  wrapFixtureSource
};

export function findBrowser(explicit = null) {
  return findSharedBrowser({ explicit, includeEdge: true, checkEnv: true });
}

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cliPath = path.join(packageRoot, 'bin', 'cli.mjs');
const execFileAsync = promisify(execFile);

const VALUE_FLAGS = new Set([
  '-o',
  '--output',
  '--out-dir',
  '--skin',
  '--style',
  '--default-mode',
  '--browser',
  '--png-width',
  '--png-height',
  '--png-wait',
  '--png-pad',
  '--png-selector',
  '--png-section',
  '--png-output'
]);
const BOOLEAN_FLAGS = new Set([
  '--json',
  '--open',
  '--keep',
  '--plain',
  '--live',
  '--no-validate',
  '--link-assets',
  '--inline-assets',
  '--png',
  '--help',
  '-h',
  '--version',
  '-v'
]);

function printUsage() {
  console.log(`Usage: npx dense-explain preview <input.mdx|input.md|input.mmd|input.mermaid> [options]

Builds a fragment, document or raw Mermaid diagram through the real scroll
pipeline and writes a single-file preview. Without -o it lands beside the input.

  -o, --output <file|dir>      Output HTML file, or a directory
  --out-dir <dir>              Output directory when -o is omitted
  --json                       Print a machine-readable result on stdout
  --live                       Iterate against the shared background preview
                               server: reuse or start it, print its URL, and
                               skip the single-file build (combine with --png)
  --png                        Screenshot the whole page (height fits content)
  --png-selector <css>         Capture only the element matching this selector
  --png-section <title>        Capture the section whose heading matches
  --png-output <file>          Screenshot path (default: <output>.png); implies --png
  --png-pad <px>               Padding around a selector/section capture (default 16)
  --png-width <px>             Viewport width (default 1440)
  --png-height <px>            Viewport height for layout; full-page height is automatic
  --png-wait <ms>              Max wait for React/fonts (default 5000)
  --browser <path>             Chrome/Edge binary (else CHROME_PATH or a standard install)
  --skin <id>                  Bake a palette (same ids as the CLI)
  --style <id>                 Bake a component style
  --default-mode <mode>        dark | light | system
  --inline-assets              Inline local images (default for previews)
  --link-assets                Keep local images relative; ship assets yourself
  --open                       Open the result in the default browser
  --keep                       Keep the temporary wrapped .mdx beside the input
  --plain                      Convert .md without structured upgrades
  --no-validate                Build even when the fragment has validation errors
  -h, --help                   Show this text

A bare fragment is wrapped in <ScrollDocument> + <ScrollHeader> and, when it
does not already contain sections, a <ScrollSection id="preview">. A full
document is built unchanged. Frontmatter title: (or the file name) names the
header.

Screenshots use an installed Chrome/Edge (no bundled browser) and wait for
React and first paint, with a best-effort webfont wait (capped at 2.5s), so the
image is not blank.
Node 22+ is required for screenshots (global WebSocket).`);
}

function fail(message) {
  throw new Error(message);
}

function parsePositiveInt(value, flag) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0)
    fail(`${flag} needs a positive integer, got: ${value}`);
  return parsed;
}

function parseNonNegativeInt(value, flag) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 0)
    fail(`${flag} needs a non-negative integer, got: ${value}`);
  return parsed;
}

function parseArgs(argv) {
  const options = {
    input: null,
    output: null,
    outDir: null,
    json: false,
    open: false,
    keep: false,
    plain: false,
    live: false,
    validate: true,
    inline: true,
    skin: null,
    style: null,
    defaultMode: null,
    png: false,
    pngWidth: 1440,
    pngHeight: 1000,
    pngWait: 5000,
    pngPad: 16,
    pngSelector: null,
    pngSection: null,
    pngOutput: null,
    browser: null,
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
    if (arg === '--mode') {
      fail(
        '`--mode` was removed in 6.0: the only shell is scroll, so just drop the flag. (Atlas documents: migrate to ScrollDocument/ScrollSection.)'
      );
    }
    if (BOOLEAN_FLAGS.has(arg)) {
      if (arg === '--json') options.json = true;
      else if (arg === '--open') options.open = true;
      else if (arg === '--keep') options.keep = true;
      else if (arg === '--plain') options.plain = true;
      else if (arg === '--live') options.live = true;
      else if (arg === '--no-validate') options.validate = false;
      else if (arg === '--inline-assets') options.inline = true;
      else if (arg === '--link-assets') options.inline = false;
      else if (arg === '--png') options.png = true;
      continue;
    }
    if (VALUE_FLAGS.has(arg)) {
      const value = argv[i + 1];
      if (value === undefined || (value.startsWith('-') && value.length > 1)) {
        fail(`Missing value for ${arg}`);
      }
      i += 1;
      if (arg === '-o' || arg === '--output') options.output = value;
      else if (arg === '--out-dir') options.outDir = value;
      else if (arg === '--skin') options.skin = value;
      else if (arg === '--style') options.style = value;
      else if (arg === '--default-mode') options.defaultMode = value;
      else if (arg === '--browser') options.browser = value;
      else if (arg === '--png-width') options.pngWidth = parsePositiveInt(value, arg);
      else if (arg === '--png-height') options.pngHeight = parsePositiveInt(value, arg);
      else if (arg === '--png-wait') options.pngWait = parsePositiveInt(value, arg);
      else if (arg === '--png-pad') options.pngPad = parseNonNegativeInt(value, arg);
      else if (arg === '--png-selector') options.pngSelector = value;
      else if (arg === '--png-section') options.pngSection = value;
      else if (arg === '--png-output') options.pngOutput = value;
      continue;
    }
    if (arg.startsWith('-') && arg.length > 1) fail(`Unknown flag: ${arg}`);
    if (options.input) fail('Provide one input file; batch previews are not supported.');
    options.input = arg;
  }
  if (options.pngSelector || options.pngSection || options.pngOutput) options.png = true;
  return options;
}

function resolveOutput(options, input) {
  const stem = path.basename(input, path.extname(input));
  if (options.output) {
    const target = path.resolve(options.output);
    if (path.extname(target).toLowerCase() === '.html') return target;
    return path.join(target, `${stem}.html`);
  }
  if (options.outDir) return path.join(path.resolve(options.outDir), `${stem}.html`);
  return path.join(path.dirname(input), `${stem}.html`);
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function openInBrowser(file) {
  const [command, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', file]]
      : process.platform === 'darwin'
        ? ['open', [file]]
        : ['xdg-open', [file]];
  const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
}

function printDiagnostics(diagnostics) {
  for (const item of diagnostics) {
    const severity = item.severity === 'error' ? 'error' : 'warn ';
    console.error(`${severity} ${item.line}:${item.column}  ${item.code}  ${item.message}`);
  }
}

async function readLiveState() {
  try {
    return JSON.parse(await readFile(liveStateFile(), 'utf8'));
  } catch {
    return null;
  }
}

async function liveAlive(url) {
  try {
    const response = await fetch(`${url.replace(/\/$/, '')}/health`);
    if (!response.ok) return false;
    const body = await response.json();
    return body?.ok === true;
  } catch {
    return false;
  }
}

async function ensureLiveServer(options) {
  const existing = await readLiveState();
  if (existing?.url && (await liveAlive(existing.url))) return existing;

  const args = [cliPath, 'serve', '--detach', '--json'];
  for (const [flag, value] of [
    ['--skin', options.skin],
    ['--style', options.style],
    ['--default-mode', options.defaultMode],
    ['--browser', options.browser]
  ]) {
    if (value) args.push(flag, value);
  }
  try {
    const { stdout } = await execFileAsync(process.execPath, args, {
      cwd: process.cwd(),
      timeout: 60000,
      windowsHide: true
    });
    return JSON.parse(stdout);
  } catch (error) {
    fail(
      `Could not start the live preview server: ${String(error.stderr || error.message).trim()}`
    );
  }
}

async function postLive(url, route, body) {
  const response = await fetch(`${url.replace(/\/$/, '')}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const result = await response.json().catch(() => ({}));
  return { response, result };
}

async function runLive(options, input) {
  if (options.output || options.outDir) {
    fail('--live returns a preview URL; drop -o/--out-dir, or omit --live to build HTML.');
  }
  const cwd = process.cwd();
  const relative = path.relative(cwd, input);
  const label = relative.startsWith('..') ? input : relative.split(path.sep).join('/');
  const session = createHash('sha1').update(input).digest('hex').slice(0, 12);

  const state = await ensureLiveServer(options);
  const body = { doc: input, session };
  if (options.skin) body.skin = options.skin;
  if (options.style) body.style = options.style;
  if (options.defaultMode) body.defaultMode = options.defaultMode;
  if (options.plain) body.plain = true;
  if (options.pngSelector) body.selector = options.pngSelector;
  if (options.pngSection) body.section = options.pngSection;
  if (options.pngPad) body.pad = options.pngPad;
  if (options.pngOutput) body.output = path.resolve(options.pngOutput);
  if (options.png) {
    body.width = options.pngWidth;
    body.height = options.pngHeight;
    body.wait = options.pngWait;
  }

  const started = Date.now();
  const { response, result } = await postLive(state.url, options.png ? '/shot' : '/render', body);
  if (!response.ok || !result.ok) {
    if (result.diagnostics) printDiagnostics(result.diagnostics);
    console.error(result.error || `Live preview failed (HTTP ${response.status}).`);
    return 1;
  }

  const ms = Date.now() - started;
  const url = result.url || state.url;
  if (options.json) {
    process.stdout.write(
      `${JSON.stringify(
        {
          ok: true,
          live: true,
          input,
          doc: label,
          url,
          ...(options.png ? { png: result.png, pngBytes: result.bytes, pngMs: result.ms } : {}),
          ms,
          diagnostics: result.diagnostics || []
        },
        null,
        2
      )}\n`
    );
  } else {
    console.log(`Live preview: ${url}  (${ms}ms)`);
    if (options.png) {
      console.log(
        `Live image: ${result.png}  (${formatBytes(result.bytes)}, ${(result.ms / 1000).toFixed(1)}s)`
      );
    }
  }
  if (options.open) openInBrowser(url);
  return 0;
}

async function runPreview(argv) {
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
  if (!options.input) {
    printUsage();
    fail('Provide an existing .mdx or .md file.');
  }

  const input = path.resolve(options.input);
  const ext = path.extname(input).toLowerCase();
  if (!['.mdx', '.md', '.mmd', '.mermaid'].includes(ext))
    fail(`Not an .mdx, .md, .mmd or .mermaid file: ${input}`);
  try {
    statSync(input);
  } catch {
    fail(`Input does not exist: ${input}`);
  }

  const skin = options.skin === null ? null : normalizeSkin(options.skin);
  if (options.skin !== null && !skin) fail(`Unknown skin: ${options.skin}`);
  const style = options.style === null ? null : normalizeStyle(options.style);
  if (options.style !== null && !style) fail(`Unknown component style: ${options.style}`);
  if (options.defaultMode !== null && !['dark', 'light', 'system'].includes(options.defaultMode)) {
    fail(`Invalid --default-mode: ${options.defaultMode} (use dark, light or system)`);
  }

  if (options.live) {
    return runLive({ ...options, skin, style }, input);
  }

  const raw = await readFile(input, 'utf8');
  let source = raw;
  let title = null;
  let fragment = false;

  if (isMermaidInput(input)) {
    const wrapped = mermaidPreviewSource(raw, { fallbackTitle: path.basename(input, ext) });
    source = wrapped.source;
    title = wrapped.title;
    fragment = wrapped.fragment;
  } else if (ext === '.md') {
    source = markdownToScrollMdx(raw, {
      fallbackTitle: path.basename(input, ext),
      plain: options.plain
    });
  } else {
    const wrapped = wrapFixtureSource(raw, { fallbackTitle: path.basename(input, ext) });
    source = wrapped.source;
    title = wrapped.title;
    fragment = wrapped.fragment;
  }

  const output = resolveOutput(options, input);
  const inputDir = path.dirname(input);
  const analysis = analyzeMdxSource(source, {
    filePath: input,
    inlineAssets: options.inline,
    assetExists: spec => {
      try {
        statSync(path.resolve(inputDir, spec));
        return true;
      } catch {
        return false;
      }
    },
    assetSize: spec => {
      try {
        return statSync(path.resolve(inputDir, spec)).size;
      } catch {
        return null;
      }
    }
  });
  const { error: errorCount, warning: warningCount } = countBySeverity(analysis.diagnostics);
  if (!title) title = analysis.title;

  if (errorCount && options.validate) {
    printDiagnostics(analysis.diagnostics);
    if (options.json) {
      process.stdout.write(
        `${JSON.stringify(
          {
            ok: false,
            input,
            output,
            title,
            fragment,
            diagnostics: analysis.diagnostics
          },
          null,
          2
        )}\n`
      );
    }
    console.error(
      `Preview validation failed: ${errorCount} error(s), ${warningCount} warning(s). Fix them, or pass --no-validate to build anyway.`
    );
    return 1;
  }

  if (options.keep) {
    const kept = path.join(inputDir, `.dense-explain-preview-${process.pid}-${Date.now()}.mdx`);
    await writeFile(kept, source, 'utf8');
    console.error(`Kept wrapped preview source: ${kept}`);
  }

  const started = Date.now();
  let bytes;
  try {
    const built = await buildStandalonePage({
      source,
      baseDir: inputDir,
      output,
      title,
      analysis,
      plain: options.plain,
      inlineAssets: options.inline,
      skin,
      style,
      defaultMode: options.defaultMode
    });
    bytes = built.bytes;
  } catch (error) {
    if (options.json) {
      process.stdout.write(
        `${JSON.stringify(
          {
            ok: false,
            input,
            output,
            title,
            fragment,
            diagnostics: analysis.diagnostics,
            error: error.message
          },
          null,
          2
        )}\n`
      );
    }
    console.error(`Preview build failed: ${error.message}`);
    return 1;
  }
  const ms = Date.now() - started;

  const png = options.png
    ? options.pngOutput
      ? path.resolve(options.pngOutput)
      : output.replace(/\.html?$/i, '.png')
    : null;
  let pngBytes = null;
  let pngMs = null;

  if (png) {
    const browser = findBrowser(options.browser);
    if (!browser) {
      const message =
        'No Chrome/Edge found for --png. Install one, set CHROME_PATH, or pass --browser <path>.';
      if (options.json) {
        process.stdout.write(
          `${JSON.stringify(
            { ok: false, input, output, title, fragment, bytes, ms, png: null, pngError: message },
            null,
            2
          )}\n`
        );
      }
      console.error(`Image capture failed: ${message}`);
      return 1;
    }
    const pngStarted = Date.now();
    try {
      pngBytes = await captureScreenshot({
        browser,
        html: output,
        png,
        width: options.pngWidth,
        height: options.pngHeight,
        waitMs: options.pngWait,
        selector: options.pngSelector,
        section: options.pngSection,
        pad: options.pngPad
      });
      pngMs = Date.now() - pngStarted;
    } catch (error) {
      if (options.json) {
        process.stdout.write(
          `${JSON.stringify(
            {
              ok: false,
              input,
              output,
              title,
              fragment,
              bytes,
              ms,
              png: null,
              pngError: error.message
            },
            null,
            2
          )}\n`
        );
      }
      console.error(`Image capture failed: ${error.message}`);
      return 1;
    }
  }

  if (options.json) {
    process.stdout.write(
      `${JSON.stringify(
        {
          ok: true,
          input,
          output,
          title,
          fragment,
          bytes,
          ms,
          ...(png
            ? {
                png,
                pngBytes,
                pngMs,
                ...(options.pngSelector ? { pngSelector: options.pngSelector } : {}),
                ...(options.pngSection ? { pngSection: options.pngSection } : {})
              }
            : {}),
          diagnostics: analysis.diagnostics
        },
        null,
        2
      )}\n`
    );
  } else {
    if (warningCount) printDiagnostics(analysis.diagnostics);
    console.log(
      `${fragment ? 'Fragment' : 'Document'} preview: ${output}  (${formatBytes(bytes)}, ${(ms / 1000).toFixed(2)}s${errorCount ? `, ${errorCount} validation error(s) ignored` : ''})`
    );
    console.log(`file:///${output.replace(/\\/g, '/')}`);
    if (png) {
      const range = options.pngSection
        ? ` section "${options.pngSection}"`
        : options.pngSelector
          ? ` selector "${options.pngSelector}"`
          : ' full page';
      console.log(
        `Preview image${range}: ${png}  (${formatBytes(pngBytes)}, ${(pngMs / 1000).toFixed(1)}s)`
      );
    }
  }
  if (options.open) openInBrowser(output);
  return 0;
}

export async function previewCommand(argv) {
  try {
    return await runPreview(argv);
  } catch (error) {
    if (argv.includes('--json')) {
      process.stdout.write(`${JSON.stringify({ ok: false, error: error.message }, null, 2)}\n`);
    }
    console.error(`❌ ${error.message}`);
    return 1;
  }
}
