import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { TFile } from 'obsidian';
import { mdxToMarkdown } from '../src/mdx/reading.js';
import { MdxFileView, MDX_VIEW_TYPE } from '../src/mdx/view.js';

const tick = () => new Promise(resolve => setImmediate(resolve));

test('mdxToMarkdown maps dense explain components to ordinary Markdown elements', () => {
  const source = [
    '{/* 来源注释 */}',
    '<ScrollDocument>',
    '  <ScrollHeader title="完整标题">简介段落</ScrollHeader>',
    '  <ScrollSection title="第一节">',
    '    <ScrollProse>正文里有 <Math formula="x^2" /> 和引用<Cite id="ref1" />。</ScrollProse>',
    '    <Callout type="warn" title="注意">第一条',
    '第二条</Callout>',
    '    <Quote author="作者">引用内容</Quote>',
    '    <Details summary="展开我">隐藏内容</Details>',
    '    <MathBlock title="公式" formula="a + b" variables={[{symbol: \'a\', description: \'第一项\'}]} />',
    '    <Mermaid title="流程" chart={`flowchart LR',
    '  A --> B`} />',
    '    <CodeBlock language="js" title="示例">{`const a = 1;`}</CodeBlock>',
    '    <Figure src="./assets/pic.png" alt="示意图" caption="图注" />',
    "    <DataTable title=\"数据\" headers={['名称', '值']} rows={[['甲', 1], ['乙', 2]]} />",
    "    <Checklist title=\"检查\" items={[{text:'通过',status:'pass'},{text:'失败',status:'fail',note:'原因'}]} />",
    "    <References title=\"引用\" items={[{id:'ref1', authors:'作者', year:'2026', title:'标题'}]} />",
    '    <Mystery title="未知组件">保留内容</Mystery>',
    '  </ScrollSection>',
    '</ScrollDocument>',
    '',
    '```mdx',
    '<Callout type="danger">代码里的标签不动</Callout>',
    '```',
    ''
  ].join('\n');

  const markdown = mdxToMarkdown(source);
  assert.match(markdown, /^# 完整标题/m);
  assert.match(markdown, /^## 第一节/m);
  assert.match(markdown, /简介段落/);
  assert.match(markdown, /\$x\^2\$/);
  assert.match(markdown, /> \[!warning\] 注意\n> 第一条\n> 第二条/);
  assert.match(markdown, /引用内容/);
  assert.match(markdown, /> \[!note\]- 展开我\n> 隐藏内容/);
  assert.match(markdown, /\$\$\na \+ b\n\$\$/);
  assert.match(markdown, /```mermaid\nflowchart LR\n\s{2}A --> B\n```/);
  assert.match(markdown, /```js\nconst a = 1;\n```/);
  assert.match(markdown, /!\[示意图\]\(\.\/assets\/pic\.png\)/);
  assert.match(markdown, /\| 名称 \| 值 \|\n\| --- \| --- \|\n\| 甲 \| 1 \|/);
  assert.match(markdown, /- \[x\] 通过/);
  assert.match(markdown, /- \[ \] ❌ 失败（原因）/);
  assert.match(markdown, /\[1\]/);
  assert.match(markdown, /\*\*引用\*\*/);
  assert.match(markdown, /\*\*未知组件\*\*\n\n保留内容/);
  const proseWithoutFences = markdown.replace(/```[\s\S]*?```/g, '');
  assert.doesNotMatch(
    proseWithoutFences,
    /<(?:ScrollDocument|ScrollHeader|ScrollSection|Callout|Quote|Details|Math|MathBlock|Mermaid|CodeBlock|Figure|DataTable|Checklist|References|Mystery)\b/
  );
  assert.match(markdown, /<Callout type="danger">代码里的标签不动<\/Callout>/);
});

test('mdxToMarkdown cleans the real guide and compile-runtime examples', async () => {
  for (const relative of ['content/scroll-guide.mdx', 'content/compile-runtime.mdx']) {
    const source = await fs.readFile(
      path.resolve(import.meta.dirname, '../../..', relative),
      'utf8'
    );
    const markdown = mdxToMarkdown(source);
    assert.match(markdown, /^# /);
    assert.match(markdown, /^## /m);
    assert.match(markdown, /> \[!/);
    const withoutCode = markdown.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
    assert.doesNotMatch(
      withoutCode,
      /<\/?(?:Scroll|Callout|Mermaid|Math|DataTable|References|Quote|Details|Figure|Checklist)\b/
    );
  }
});

test('MdxFileView defaults to reading, strips tags, and switches to editable source', async () => {
  const app = {};
  const file = new TFile('笔记/示例.mdx');
  const plugin = {};
  const view = new MdxFileView({ app, file }, plugin);
  await view.onOpen();

  const source =
    '<ScrollDocument>\n<ScrollHeader title="示例">简介</ScrollHeader>\n<ScrollSection title="第一节"><Callout type="info" title="提示">正文内容</Callout></ScrollSection>\n</ScrollDocument>\n';
  view.setViewData(source, true);
  await tick();

  assert.equal(view.getViewType(), MDX_VIEW_TYPE);
  assert.equal(view.mode, 'reading');
  assert.equal(view.readingEl.classList.contains('is-hidden'), false);
  assert.equal(view.sourceEl.classList.contains('is-hidden'), true);
  assert.equal(view.readingEl.rendered.includes('<ScrollDocument'), false);
  assert.match(view.readingEl.rendered, /# 示例/);
  assert.match(view.readingEl.rendered, /> \[!info\] 提示/);
  assert.equal(view.sourceEl.value, source);
  assert.equal(view.readingEl.sourcePath, file.path);

  // One header toggle button (not page content) switches to the other mode.
  assert.equal(view.actions.length, 1);
  assert.equal(view.actions[0].icon, 'code');
  assert.equal(view.actions[0].attrs['aria-label'], '源码');
  assert.equal(view.contentEl.children.length, 1);
  assert.equal(view.contentEl.children[0].classList.contains('de-mdx-body'), true);
  assert.equal(
    view.contentEl.children.some(el => el.classList.contains('de-mdx-toolbar')),
    false
  );

  view.actions[0].callback();
  assert.equal(view.mode, 'source');
  assert.equal(view.actions[0].icon, 'book-open');
  assert.equal(view.actions[0].attrs['aria-label'], '阅读');
  assert.equal(view.readingEl.classList.contains('is-hidden'), true);
  assert.equal(view.sourceEl.classList.contains('is-hidden'), false);

  const changed = '<ScrollDocument><ScrollHeader title="新标题" /></ScrollDocument>';
  view.sourceEl.value = changed;
  view.sourceEl.trigger('input');
  assert.equal(view.getViewData(), changed);
  assert.equal(view.saved, 1);

  view.actions[0].callback();
  await tick();
  assert.equal(view.mode, 'reading');
  assert.equal(view.actions[0].icon, 'code');
  assert.equal(view.actions[0].attrs['aria-label'], '源码');
  assert.equal(view.readingEl.classList.contains('is-hidden'), false);
  assert.match(view.readingEl.rendered, /# 新标题/);
  assert.equal(view.readingEl.rendered.includes('<ScrollDocument'), false);
});
