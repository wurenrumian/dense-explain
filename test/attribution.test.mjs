import { register } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { MDX_ATTRIBUTION_COMMENT, PROJECT_URL } from '../src/model/attribution.js';
import { convertMarkdownToScroll } from '../src/model/convert-markdown.js';

// Register before importing the renderer: MDXComponents.jsx imports JSX and CSS.
register('./support/jsx-css-hook.mjs', import.meta.url);

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(repoRoot, 'packages', 'dense-explain', 'bin', 'cli.mjs');

async function render(element) {
  const { renderToStaticMarkup } = await import('react-dom/server');
  return renderToStaticMarkup(element);
}

test('ScrollDocument renders the project credit footer', async () => {
  const React = await import('react');
  const { ScrollDocument } = await import('../src/components/index.js');
  const html = await render(
    React.createElement(ScrollDocument, null, React.createElement('p', null, '正文内容'))
  );
  assert.match(html, /<footer class="continuous-credit">/);
  assert.match(html, /本页由/);
  assert.match(html, /href="https:\/\/github\.com\/wurenrumian\/dense-explain"/);
  assert.match(html, /target="_blank"/);
  assert.match(html, /rel="noopener noreferrer"/);
  assert.match(html, />Dense Explain<\/a>/);
  assert.match(html, /正文内容/);
});

test('Markdown conversion starts with the source attribution comment', () => {
  const output = convertMarkdownToScroll('# 示例\n\n正文。\n');
  assert.ok(output.startsWith(`${MDX_ATTRIBUTION_COMMENT}\n<ScrollDocument>`));
  assert.ok(output.includes(PROJECT_URL));
});

test('shipped MDX example carries the source attribution comment', () => {
  const source = readFileSync(path.join(repoRoot, 'content', 'compile-runtime.mdx'), 'utf8');
  assert.ok(source.startsWith(`${MDX_ATTRIBUTION_COMMENT}\n`));
});

test('dense-explain create and guide write the source attribution comment', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dense-explain-credit-'));
  try {
    const createTarget = path.join(dir, 'article.mdx');
    await execFileAsync(process.execPath, [cli, 'create', createTarget], { cwd: repoRoot });
    const created = await readFile(createTarget, 'utf8');
    assert.ok(created.startsWith(`${MDX_ATTRIBUTION_COMMENT}\n`));

    const guideTarget = path.join(dir, 'guide.mdx');
    await execFileAsync(process.execPath, [cli, 'guide', '-o', guideTarget], { cwd: repoRoot });
    const guide = await readFile(guideTarget, 'utf8');
    assert.ok(guide.startsWith(`${MDX_ATTRIBUTION_COMMENT}\n`));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
