import { register } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '@mdx-js/mdx';
import remarkGfm from 'remark-gfm';
import { remarkDataTables } from '../src/model/remark-data-tables.js';

// Register before importing the renderer: MDXComponents.jsx imports JSX and CSS.
register('./support/jsx-css-hook.mjs', import.meta.url);

const Body = Object.getPrototypeOf(async function () {}).constructor;

async function renderMdx(source, remarkPlugins = [remarkGfm, remarkDataTables]) {
  const code = String(
    await compile(source, {
      outputFormat: 'function-body',
      providerImportSource: null,
      remarkPlugins
    })
  );
  const React = await import('react');
  const jsxRuntime = await import('react/jsx-runtime');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const Components = await import('../src/components/index.js');
  const module = await new Body(code)(jsxRuntime);
  return renderToStaticMarkup(React.createElement(module.default, { components: Components }));
}

test('GFM tables in MDX become DataTable children and keep inline formatting', async () => {
  const html = await renderMdx(
    [
      '<ScrollDocument>',
      '<ScrollSection title="跨节点">',
      '',
      '| 类型 | API | 例子 |',
      '|---|---|---|',
      '| Host Native | Host | `cudaMemcpy` 等 |',
      '| Device | Device | **直达** |',
      '',
      '</ScrollSection>',
      '</ScrollDocument>'
    ].join('\n')
  );
  assert.match(html, /semantic-data-table/);
  assert.match(html, /continuous-section-wide/);
  assert.match(html, /data-table-rich/);
  assert.match(html, /<table>/);
  assert.match(html, /<th>类型<\/th>/);
  assert.match(html, /<code>cudaMemcpy<\/code> 等/);
  assert.match(html, /<strong>直达<\/strong>/);
});

test('tables already inside table components are not wrapped again', async () => {
  const code = String(
    await compile(
      [
        '<ScrollDocument>',
        '<ScrollSection title="对比">',
        "  <DataTable headers={['名', '值']} rows={[['甲', '1']]} />",
        '  <Compare items={[{ name: "甲", values: ["a"] }]} />',
        '</ScrollSection>',
        '</ScrollDocument>'
      ].join('\n'),
      {
        outputFormat: 'function-body',
        providerImportSource: null,
        remarkPlugins: [remarkGfm, remarkDataTables]
      }
    )
  );
  assert.equal((code.match(/_jsx\(DataTable/g) || []).length, 1);
  assert.equal((code.match(/_jsx\(Compare/g) || []).length, 1);
});

test('disabled table upgrade leaves the GFM table native', async () => {
  const html = await renderMdx(
    [
      '<ScrollDocument>',
      '<ScrollSection title="原表">',
      '',
      '| a | b |',
      '|---|---|',
      '| 1 | 2 |',
      '',
      '</ScrollSection>',
      '</ScrollDocument>'
    ].join('\n'),
    [remarkGfm, [remarkDataTables, { enabled: () => false }]]
  );
  assert.doesNotMatch(html, /semantic-data-table/);
  assert.match(html, /<table>/);
  assert.match(html, /<th>a<\/th>/);
});
