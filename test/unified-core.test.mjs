import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(repoRoot, 'packages', 'dense-explain', 'bin', 'cli.mjs');

test('CLI .md build supports math formulas and callouts via shared core, disabled by --plain', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dense-explain-core-md-'));
  try {
    const md = path.join(dir, 'note.md');
    const htmlOut = path.join(dir, 'note.html');
    const plainOut = path.join(dir, 'plain.html');
    await writeFile(
      md,
      [
        '# 统一测试',
        '',
        '## 公式与提示',
        '',
        '行内公式 $E = mc^2$，金额 $5 不转。',
        '',
        '$$',
        '\\frac{a}{b}',
        '$$',
        '',
        '> [!warning] 注意事项',
        '> 这里是提示正文。',
        ''
      ].join('\n'),
      'utf8'
    );

    await execFileAsync(process.execPath, [cli, md, '-o', htmlOut], { cwd: repoRoot });
    const html = await readFile(htmlOut, 'utf8');
    assert.match(html, /data-flavour="math"/);
    assert.match(html, /data-de-runtime="core\.css"/);
    assert.match(html, /data-de-runtime="math\.css"/);
    assert.match(html, /data-de-runtime="math\.js"/);
    assert.match(html, /data-de-runtime="core\.js"/);
    assert.doesNotMatch(html, /data-de-runtime="pele\.js"/);
    assert.doesNotMatch(html, /format\(["']?(?:truetype|woff)["']?\)/i);
    assert.match(html, /E = mc\^2/);
    assert.match(html, /\\\\frac\{a\}\{b\}/);
    assert.match(html, /callout|Callout/);
    assert.match(html, /注意事项/);
    assert.match(html, /<meta name="generator" content="dense-explain">/);

    await execFileAsync(process.execPath, [cli, md, '--plain', '-o', plainOut], { cwd: repoRoot });
    const plainHtml = await readFile(plainOut, 'utf8');
    assert.match(plainHtml, /data-flavour="lite"/);
    assert.doesNotMatch(plainHtml, /data-de-runtime="math\.js"/);
    assert.doesNotMatch(plainHtml, /data-de-runtime="math\.css"/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('CLI .mdx build inlines JSX brace src and loads Pele only when Mermaid is used', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dense-explain-core-mdx-'));
  try {
    await mkdir(path.join(dir, 'assets'), { recursive: true });
    await writeFile(
      path.join(dir, 'assets', 'dot.png'),
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64'
      )
    );
    const mdx = path.join(dir, 'page.mdx');
    const out = path.join(dir, 'page.html');
    await writeFile(
      mdx,
      [
        '<ScrollDocument>',
        '  <ScrollHeader title="测试页" />',
        '  <ScrollSection title="图示">',
        '    <Figure src={"./assets/dot.png"} alt="点" />',
        '    <Mermaid chart={`flowchart LR\n  A --> B`} />',
        '  </ScrollSection>',
        '</ScrollDocument>',
        ''
      ].join('\n'),
      'utf8'
    );

    await execFileAsync(process.execPath, [cli, mdx, '--inline-assets', '-o', out], {
      cwd: repoRoot
    });
    const html = await readFile(out, 'utf8');
    assert.match(html, /data-flavour="mermaid"/);
    assert.match(html, /data-de-runtime="pele\.js"/);
    assert.doesNotMatch(html, /data-de-runtime="math\.js"/);
    assert.match(html, /data:image\/png;base64,/);
    assert.doesNotMatch(html, /\.\/assets\/dot\.png/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
