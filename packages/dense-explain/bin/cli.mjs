#!/usr/bin/env node
import { access, constants, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeMdxSource, countBySeverity } from '../lib/model/validate-content.js';
import { MDX_ATTRIBUTION_COMMENT } from '../lib/model/attribution.js';
import { SKINS, normalizeSkin, COMPONENT_STYLES, normalizeStyle } from '../lib/model/skins.js';
import { markdownToScrollMdx } from '../lib/core/compile.js';
import { buildStandalonePage } from './runtime-path.mjs';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let args = process.argv.slice(2);

function usage() {
  console.log('Usage:');
  console.log(
    '  npx dense-explain <input.mdx|input.md>... [--skin <id>] [--default-mode dark|light|system] [--style <id>] [-o output.html|dir] [--concurrency N] [--plain] [--emit-mdx <file>] [--inline-assets] [--json] [--no-validate]'
  );
  console.log('  npx dense-explain render <input.mdx|input.md>... [-o output.html|dir]');
  console.log(
    '  npx dense-explain preview <input.mdx|input.md|input.mmd|input.mermaid> [--live] [--png] [--png-selector <css>|--png-section <title>] [--png-output <file>] [-o output.html|dir]'
  );
  console.log(
    '  npx dense-explain serve [--port 0|number] [--root <dir>] [--open <file>] [--detach|--stop|--status] [--idle 10m]'
  );
  console.log('  npx dense-explain validate <input.mdx|input.md> [--strict] [--json]');
  console.log('  npx dense-explain create <output.mdx>');
  console.log('  npx dense-explain guide [-o output.mdx]');
  console.log('');
  console.log(
    '  The only shell is scroll (--mode was removed in 6.0). Existing outputs are overwritten; guide also overwrites assets/ beside its output. --force is a compatibility no-op.'
  );
  console.log(
    '  .md inputs are converted in memory to a structured scroll page (headings, formulas, callouts and unambiguous blocks become dense components) and compiled onto the prebuilt runtime. --plain skips the structured upgrades; --emit-mdx <file> (single input) also writes the generated MDX for inspection.'
  );
  console.log('  --help shows this text; --version prints the package version.');
  console.log(
    '  Multiple inputs build in parallel (default 2 at a time, cap 4); -o is then a directory.'
  );
  console.log(
    '  preview wraps a bare fragment in a real ScrollDocument (and a .mmd/.mermaid file in a single diagram page) and can screenshot it: --png captures the whole page, --png-selector <css> / --png-section <title> capture one element. Screenshots use an installed Chrome/Edge and need Node 22+; everything else still runs on Node 18+.'
  );
  console.log(
    '  Figures are kept as relative links by default (small HTML; ship the assets/ dir beside it). --inline-assets bakes every local image into the HTML as base64 instead; a per-tag inline={true|false} on <Figure> overrides that for one image. --link-assets is kept as an explicit alias for the default.'
  );
  console.log(
    '  Mermaid-syntax diagrams (<Mermaid>) are rendered by Pele and ship inline, so diagrams need no chart CDN. A document without <Mermaid> drops the renderer entirely. Fonts may load remotely and local images stay linked unless inlined.'
  );
  console.log(
    `  --skin bakes a default palette (${SKINS.map(skin => skin.id).join(', ')}); --default-mode bakes a default dark/light/system mode (omitted means follow the OS, switching live); --style bakes a default component style (${COMPONENT_STYLES.map(style => style.id).join(', ')}). Readers can still switch in the UI.`
  );
}

async function exists(filePath) {
  try {
    await access(filePath, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

/** Byte size of an asset, or null when it does not exist. */
function assetByteSize(filePath) {
  try {
    return statSync(filePath).size;
  } catch {
    return null;
  }
}

function flagValue(flags, names) {
  for (const name of names) {
    const index = flags.indexOf(name);
    if (index >= 0) return flags[index + 1];
  }
  return null;
}

function fail(message) {
  console.error(message);
  usage();
  process.exit(1);
}

const VALUE_FLAGS = new Set([
  '-o',
  '--output',
  '--concurrency',
  '--skin',
  '--default-mode',
  '--style',
  '--emit-mdx'
]);
const BOOLEAN_FLAGS = new Set([
  '--force',
  '--json',
  '--strict',
  '--plain',
  '--no-validate',
  '--link-assets',
  '--inline-assets',
  '--help',
  '-h',
  '--version',
  '-v'
]);
const COMMAND_NAMES = ['help', 'create', 'new', 'render', 'preview', 'serve', 'validate', 'guide'];

/** Splits argv into flags, flag values and positional arguments. */
function parseFlags(argv) {
  const flags = new Set();
  const values = new Map();
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (VALUE_FLAGS.has(arg)) {
      values.set(arg, argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('-') && arg.length > 1) {
      flags.add(arg);
    } else {
      positional.push(arg);
    }
  }
  return { flags, values, positional };
}

/**
 * Finds the subcommand even when flags precede it (`--force create x.mdx`),
 * skipping flag values so a value like `create` isn't mistaken for a command.
 * The first non-flag token that isn't a command means `render` with inputs.
 */
function extractCommand(argv) {
  const rest = [...argv];
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (VALUE_FLAGS.has(arg)) {
      i += 1;
      continue;
    }
    if (arg.startsWith('-') && arg.length > 1) continue;
    if (COMMAND_NAMES.includes(arg)) {
      rest.splice(i, 1);
      return { command: arg, rest };
    }
    return { command: 'render', rest };
  }
  return { command: 'render', rest };
}

function resolveOutputs(inputs, explicit) {
  const defaults = inputs.map(input => input.replace(/\.(mdx|md)$/i, '.html'));
  if (!explicit) return defaults;
  const target = path.resolve(explicit);
  if (inputs.length === 1) return [target];
  if (path.extname(target).toLowerCase() === '.html') {
    fail('`-o` must be a directory when building more than one input.');
  }
  return inputs.map(input =>
    path.join(target, `${path.basename(input, path.extname(input))}.html`)
  );
}

function printDiagnostics(
  source,
  options,
  { json, label = null, quiet = false, precomputed = null }
) {
  const result = precomputed || analyzeMdxSource(source, options);
  if (quiet) return result;
  if (json) {
    const { carrier, stats, diagnostics } = result;
    process.stdout.write(`${JSON.stringify({ carrier, stats, diagnostics }, null, 2)}\n`);
    return result;
  }
  if (label) console.error(`\n${label}`);
  const { diagnostics, carrier, stats } = result;
  for (const item of diagnostics) {
    const severity = item.severity === 'error' ? 'error' : 'warn ';
    const where = `${item.line}:${item.column}`;
    console.error(`${severity} ${where}  ${item.code}  ${item.message}`);
  }
  const { error, warning } = countBySeverity(diagnostics);
  const scope = carrier ? `${carrier} · ${stats.components} 个组件` : '未识别载体';
  if (error) console.error(`校验失败：${error} 个错误，${warning} 个警告（${scope}）`);
  else if (warning) console.error(`校验通过：${warning} 个警告（${scope}）`);
  else console.error(`校验通过：无问题（${scope}）`);
  return result;
}

const { command, rest } = extractCommand(args);
args = rest;

if (command === 'preview') {
  const { previewCommand } = await import('./preview.mjs');
  process.exit(await previewCommand(args));
}

if (command === 'serve') {
  const { serveCommand } = await import('./serve.mjs');
  process.exit(await serveCommand(args));
}

if (args.includes('--help') || args.includes('-h')) {
  usage();
  process.exit(0);
}
if (args.includes('--version') || args.includes('-v')) {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  console.log(pkg.version);
  process.exit(0);
}

for (let i = 0; i < args.length; i += 1) {
  const arg = args[i];
  if (arg === '--mode') {
    fail(
      '`--mode` was removed in 6.0: the only shell is scroll, so just drop the flag. (Atlas documents: migrate to ScrollDocument/ScrollSection.)'
    );
  }
  if (VALUE_FLAGS.has(arg)) {
    if (i + 1 >= args.length || (args[i + 1].startsWith('-') && args[i + 1].length > 1)) {
      fail(`Missing value for ${arg}`);
    }
    i += 1;
    continue;
  }
  if (arg.startsWith('-') && arg.length > 1 && !BOOLEAN_FLAGS.has(arg)) {
    fail(`Unknown flag: ${arg}`);
  }
}

if (command === 'help') {
  usage();
  process.exit(0);
}

if (command === 'guide') {
  const output = path.resolve(
    flagValue(args, ['-o', '--output']) || 'dense-explain-scroll-guide.mdx'
  );
  const source = path.join(packageRoot, 'references', 'scroll-guide.mdx');
  if (!(await exists(source))) {
    console.error('The scroll guide is missing from the package.');
    process.exit(1);
  }
  await mkdir(path.dirname(output), { recursive: true });
  const guide = await readFile(source, 'utf8');
  const guideWithAttribution = guide.startsWith(MDX_ATTRIBUTION_COMMENT)
    ? guide
    : `${MDX_ATTRIBUTION_COMMENT}\n${guide}`;
  await writeFile(output, guideWithAttribution, 'utf8');
  const assetsSource = path.join(packageRoot, 'references', 'assets');
  const assetsTarget = path.join(path.dirname(output), 'assets');
  if ((await exists(assetsSource)) && path.resolve(assetsSource) !== path.resolve(assetsTarget)) {
    await cp(assetsSource, assetsTarget, { recursive: true, force: true });
    console.log(`Copied guide assets to ${assetsTarget}`);
  }
  console.log(`Wrote scroll component guide: ${output}`);
  console.log('Read it to learn component usage and props, then write your own MDX.');
  process.exit(0);
}

if (command === 'create' || command === 'new') {
  const output = args[0] ? path.resolve(args[0]) : null;
  if (!output || path.extname(output).toLowerCase() !== '.mdx') {
    usage();
    process.exit(1);
  }
  await mkdir(path.dirname(output), { recursive: true });
  const template = `\
${MDX_ATTRIBUTION_COMMENT}
{/* shell 的 title 会成为浏览器标签页标题；页面图标固定为 📃。请把“主题名称”改成真实标题。 */}
<ScrollDocument>
  <ScrollHeader title="主题名称">用一两句话说明主题、背景和读者应该带走的判断。</ScrollHeader>

  <ScrollSection title="先建立整体认知">
    <ScrollProse>先解释主题是什么、解决什么问题，以及它和相邻概念的区别。</ScrollProse>
    <Insight title="核心判断">填写这篇文章最重要、最值得记住的一句话。</Insight>
  </ScrollSection>

  <ScrollSection title="解释关键机制">
    <ScrollProse>按输入、步骤、输出的顺序解释过程，不要只罗列名词。</ScrollProse>
    <Flow title="处理流程" steps={[{title:'输入',description:'原始条件或数据'},{title:'处理',description:'关键变化或判断'},{title:'输出',description:'结果与可观察证据'}]} />
    <CodeBlock language="bash" title="实践命令" code="npm run validate" caption="通用代码块可以放在任意章节；需要逐行讲解时加 lineNumbers。" />
  </ScrollSection>

  <ScrollSection title="边界与实践">
    <ScrollGrid columns="2">
      <Boundary>填写适用范围、限制条件和反例。</Boundary>
      <Example title="典型案例">填写一个能验证前文解释的具体案例。</Example>
    </ScrollGrid>
  </ScrollSection>
</ScrollDocument>
`;
  await writeFile(output, template, 'utf8');
  console.log(`Created MDX template: ${output}`);
  console.log('Tip: run "npx dense-explain guide" for a full component reference.');
  process.exit(0);
}

const parsed = parseFlags(args);
const json = parsed.flags.has('--json');
const strict = parsed.flags.has('--strict');
const skipValidate = parsed.flags.has('--no-validate');
const linkAssets = parsed.flags.has('--link-assets');
const inlineAssets = parsed.flags.has('--inline-assets');
const plain = parsed.flags.has('--plain');
const emitMdx = parsed.values.get('--emit-mdx') || null;
if (linkAssets && inlineAssets) {
  fail('--link-assets and --inline-assets are mutually exclusive (linking is the default).');
}

let skinFlag = null;
if (parsed.values.has('--skin')) {
  skinFlag = normalizeSkin(parsed.values.get('--skin'));
  if (!skinFlag)
    fail(
      `Unknown skin: ${parsed.values.get('--skin')} (available: ${SKINS.map(skin => skin.id).join(', ')})`
    );
}
let defaultModeFlag = null;
if (parsed.values.has('--default-mode')) {
  const raw = parsed.values.get('--default-mode');
  if (!['dark', 'light', 'system'].includes(raw))
    fail(`Invalid --default-mode: ${raw} (use dark, light or system)`);
  defaultModeFlag = raw;
}
let styleFlag = null;
if (parsed.values.has('--style')) {
  styleFlag = normalizeStyle(parsed.values.get('--style'));
  if (!styleFlag)
    fail(
      `Unknown component style: ${parsed.values.get('--style')} (available: ${COMPONENT_STYLES.map(style => style.id).join(', ')})`
    );
}

if (command === 'validate') {
  const target = parsed.positional[0] ? path.resolve(parsed.positional[0]) : null;
  const ext = target ? path.extname(target).toLowerCase() : '';
  if (!target || !['.mdx', '.md'].includes(ext) || !(await exists(target))) {
    fail('Provide an existing .mdx or .md file to validate.');
  }
  const rawSource = await readFile(target, 'utf8');
  const source =
    ext === '.md'
      ? markdownToScrollMdx(rawSource, { fallbackTitle: path.parse(target).name, plain })
      : rawSource;
  const result = printDiagnostics(
    source,
    {
      filePath: target,
      strict,
      inlineAssets,
      assetExists: spec => existsSync(path.resolve(path.dirname(target), spec)),
      assetSize: spec => assetByteSize(path.resolve(path.dirname(target), spec))
    },
    { json }
  );
  process.exit(countBySeverity(result.diagnostics).error ? 1 : 0);
}

const positional =
  parsed.positional[0] && parsed.positional[0].toLowerCase() === 'render'
    ? parsed.positional.slice(1)
    : parsed.positional;
const inputs = positional.map(entry => path.resolve(entry));

if (!inputs.length) {
  console.error('Provide at least one existing .mdx or .md input file.');
  usage();
  process.exit(1);
}
for (const input of inputs) {
  if (!['.mdx', '.md'].includes(path.extname(input).toLowerCase()) || !(await exists(input))) {
    console.error(`Not an existing .mdx or .md input: ${input}`);
    process.exit(1);
  }
}
if (emitMdx && inputs.length > 1) {
  fail('--emit-mdx writes one generated MDX file; it takes a single input.');
}

const outputs = resolveOutputs(inputs, parsed.values.get('-o') || parsed.values.get('--output'));
const multi = inputs.length > 1;

const sources = await Promise.all(
  inputs.map(async input => {
    const raw = await readFile(input, 'utf8');
    return path.extname(input).toLowerCase() === '.md'
      ? markdownToScrollMdx(raw, { fallbackTitle: path.parse(input).name, plain })
      : raw;
  })
);
if (emitMdx) {
  const emitTarget = path.resolve(emitMdx);
  await mkdir(path.dirname(emitTarget), { recursive: true });
  await writeFile(emitTarget, sources[0], 'utf8');
  console.log(`Wrote generated MDX: ${emitTarget}`);
}

const validations = sources.map((source, index) => {
  const options = {
    filePath: inputs[index],
    strict,
    inlineAssets,
    assetExists: spec => existsSync(path.resolve(path.dirname(inputs[index]), spec)),
    assetSize: spec => assetByteSize(path.resolve(path.dirname(inputs[index]), spec))
  };
  const precomputed = analyzeMdxSource(source, options);
  return printDiagnostics(
    source,
    options,
    json
      ? { json: false, quiet: true, precomputed }
      : { json: false, label: multi ? inputs[index] : null, precomputed }
  );
});

if (json) {
  const payload = multi
    ? validations.map((result, index) => ({ file: inputs[index], ...result }))
    : validations[0];
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
}

const errorCount = validations.reduce(
  (sum, result) => sum + countBySeverity(result.diagnostics).error,
  0
);
if (errorCount && !skipValidate) {
  console.error('内容校验未通过，已停止构建。修复后重试，或用 --no-validate 强制构建。');
  process.exit(1);
}

const jobs = inputs.map((input, index) => {
  if (validations[index].carrier !== 'scroll') {
    console.error(
      `Could not detect the scroll shell for ${input}; add <ScrollDocument> (the atlas shell was removed in 5.0).`
    );
    process.exit(1);
  }
  if (
    !inlineAssets &&
    path.resolve(path.dirname(outputs[index])) !== path.resolve(path.dirname(input))
  ) {
    console.error(
      `警告：默认外链图片，但 ${outputs[index]} 不在 ${path.dirname(input)} 内，相对图片路径会失效；请用 --inline-assets，或把 assets/ 一并放到输出目录。`
    );
  }
  return {
    input,
    output: outputs[index],
    source: sources[index],
    analysis: validations[index],
    title: validations[index].title,
    features: validations[index].features,
    inlineAssets
  };
});

const limit = clampConcurrency(parsed.values.get('--concurrency'), jobs.length);
const started = Date.now();
const results = await runPool(
  jobs.map(job => () => buildOne(job)),
  limit
);

const failures = results.filter(result => !result.ok);
const saved = summarizeFeatures(jobs, results);
console.log(
  `Built ${results.length - failures.length}/${results.length} page(s) with concurrency ${limit} in ${((Date.now() - started) / 1000).toFixed(2)}s${saved ? ` (${saved})` : ''}.`
);
if (failures.length) {
  for (const failure of failures)
    console.error(`Build failed for ${failure.input}:`, failure.error);
  process.exit(1);
}

async function buildOne(job) {
  const { input, output, source, analysis, title, features, inlineAssets: inline } = job;
  try {
    await buildStandalonePage({
      source,
      baseDir: path.dirname(input),
      output,
      title,
      analysis,
      plain,
      inlineAssets: inline,
      skin: skinFlag,
      style: styleFlag,
      defaultMode: defaultModeFlag
    });
    console.log(
      `Built HTML: ${output}${title ? `  [tab: ${title}]` : ''}${describeFeatures(features)}${inline ? '  [figures inlined]' : '  [figures linked]'}`
    );
    return { ok: true, input, output };
  } catch (error) {
    return { ok: false, input, output, error };
  }
}

function describeFeatures(features) {
  const tags = [];
  if (features.pele) tags.push('Pele');
  if (features.math) tags.push('KaTeX');
  return tags.length ? `  [${tags.join(', ')}]` : '';
}

function summarizeFeatures(jobs, results) {
  const built = new Set(results.filter(result => result.ok).map(result => result.input));
  const pages = jobs.filter(job => built.has(job.input));
  if (!pages.length) return '';
  const droppedMath = pages.filter(job => !job.features.math).length;
  const droppedPele = pages.filter(job => !job.features.pele).length;
  const parts = [];
  if (droppedMath) parts.push(`KaTeX dropped on ${droppedMath}/${pages.length}`);
  if (droppedPele) parts.push(`Pele dropped on ${droppedPele}/${pages.length}`);
  return parts.join(', ');
}

function clampConcurrency(raw, count) {
  const parsedValue = Number.parseInt(raw ?? '', 10);
  const fallback = Math.min(2, count);
  if (!Number.isFinite(parsedValue)) return Math.max(1, fallback);
  return Math.max(1, Math.min(4, parsedValue));
}

async function runPool(tasks, limit) {
  const results = new Array(tasks.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, tasks.length) }, async () => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= tasks.length) return;
      results[index] = await tasks[index]();
    }
  });
  await Promise.all(workers);
  return results;
}
