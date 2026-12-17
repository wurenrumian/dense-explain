import { register } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';

// Lets this test render the real component tree (JSX + CSS imports) so
// callouts and math are checked at the DOM level, not just as compiled JS.
register('../../../test/support/jsx-css-hook.mjs', import.meta.url);

import { compileNote, compileMdxNote, neutralizeMdxModuleLines } from '../src/render/pipeline.js';
import { stripObsidianComments } from '../src/render/obsidian-syntax.js';

const React = await import('react');
const { renderToStaticMarkup } = await import('react-dom/server');
const jsxRuntime = await import('react/jsx-runtime');
const Components = await import('../../../src/components/index.js');

const Body = Object.getPrototypeOf(async function () {}).constructor;

async function renderCompiled(compiled) {
  const module = await new Body(compiled.code)(jsxRuntime);
  return renderToStaticMarkup(React.createElement(module.default, { components: Components }));
}

async function renderMarkdown(markdown, options) {
  return renderCompiled(await compileNote(markdown, options));
}

test('MDX tables compile as DataTable children with inline formatting intact', async () => {
  const html = await renderCompiled(
    await compileMdxNote(
      [
        '<ScrollDocument>',
        '<ScrollSection title="分型">',
        '',
        '| 类型 | API | 例子 |',
        '|---|---|---|',
        '| Host Native | Host | `cudaMemcpy` 等 |',
        '',
        '</ScrollSection>',
        '</ScrollDocument>'
      ].join('\n')
    )
  );
  assert.match(html, /semantic-data-table/);
  assert.match(html, /continuous-section-wide/);
  assert.match(html, /data-table-rich/);
  assert.match(html, /<table>/);
  assert.match(html, /<code>cudaMemcpy<\/code> 等/);
});

test('formatted Markdown tables also become DataTable, except under --plain', async () => {
  const markdown = [
    '## 链接表',
    '',
    '| 名 | 站点 |',
    '| --- | --- |',
    '| 甲 | [官网](https://example.com) |',
    ''
  ].join('\n');
  const upgraded = await renderMarkdown(markdown);
  assert.match(upgraded, /semantic-data-table/);
  assert.match(upgraded, /continuous-section-wide/);
  assert.match(upgraded, /data-table-rich/);
  assert.match(upgraded, /<a href="https:\/\/example\.com">官网<\/a>/);
  const plain = await renderMarkdown(markdown, { plain: true });
  assert.doesNotMatch(plain, /semantic-data-table/);
  assert.match(plain, /<table>/);
});

test('callouts render as Callout and quote callouts render as Quote', async () => {
  const html = await renderMarkdown(
    [
      '> [!warning] 注意',
      '> 内容 **重点**',
      '> - 条目一',
      '> - 条目二',
      '',
      '> [!quote] 作者',
      '> 引用文字'
    ].join('\n')
  );
  assert.match(html, /semantic-callout callout-warn/);
  assert.match(html, /callout-title">注意</);
  assert.match(html, /<strong>重点<\/strong>/);
  assert.match(html, /<li>条目一<\/li>/);
  assert.match(html, /semantic-quote/);
  assert.match(html, /quote-attribution/);
  assert.match(html, /<cite>作者<\/cite>/);
  assert.doesNotMatch(html, /\[!warning\]/);
  assert.doesNotMatch(html, /\[!quote\]/);
});

test('math in headings, tables, blockquotes and callouts renders', async () => {
  const html = await renderMarkdown(
    [
      '# 总览 $x^2$',
      '',
      '## 公式 $x^2$ 标题',
      '',
      '| 公式 | 说明 |',
      '| --- | --- |',
      '| $\\frac{a}{b}$ | 分式 |',
      '',
      '> 引用',
      '> $$y^2$$',
      '',
      '> [!note] 推导',
      '> $$z^2$$'
    ].join('\n')
  );
  assert.match(html, /<h1>总览 x\^2<\/h1>/);
  assert.match(html, /<h2>公式 x\^2 标题<\/h2>/);
  assert.doesNotMatch(html, /de-math-/);
  assert.match(html, /<table>[\s\S]*class="semantic-math"[\s\S]*<\/table>/);
  assert.match(
    html,
    /<blockquote class="semantic-quote">[\s\S]*semantic-math-block[\s\S]*<\/blockquote>/
  );
  assert.match(html, /semantic-callout callout-info[\s\S]*semantic-math-block/);
});

test('mdx import/export lines render as ordinary Markdown text', async () => {
  const html = await renderMarkdown(
    [
      "import { Chart } from './Chart'",
      '',
      "export const meta = { title: 'demo' }",
      '',
      '# 标题',
      '',
      '正文 **重点**。'
    ].join('\n')
  );
  assert.match(html, /import \{ Chart \} from/);
  assert.match(html, /export const meta = \{ title:/);
  assert.match(html, /<strong>重点<\/strong>/);
  assert.doesNotMatch(html, /&#105;mport|&#101;xport/);
});

test('mdx module neutralizer leaves fenced and inline code untouched', () => {
  const markdown = "```js\nimport x from 'y'\nexport const a = 1\n```\n\n`export const b = 2`\n";
  assert.equal(neutralizeMdxModuleLines(markdown), markdown);
});

test('stripObsidianComments removes prose comments but leaves code untouched', () => {
  const markdown = [
    '正文 %%隐藏%% 保留。',
    '',
    '```',
    '%% 代码保留 %%',
    '```',
    '',
    '行内 `%% 也保留 %%` 结束。'
  ].join('\n');
  const output = stripObsidianComments(markdown);
  assert.doesNotMatch(output, /隐藏/);
  assert.equal((output.match(/%% (代码|也)保留 %%/g) || []).length, 2);
});
