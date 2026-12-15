import test from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '@mdx-js/mdx';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { evaluateDocument } from '../packages/runtime/src/document.js';

/**
 * The runtime used to pass only `{ jsx, jsxs }` to a compiled MDX module. MDX
 * also destructures `Fragment` from that first argument, so every page failed
 * with React's "element type is invalid" and stayed blank. Render a compiled
 * module here so the missing runtime surface fails a test instead of shipping.
 */
test('compiled MDX receives the complete jsx runtime', async () => {
  const code = String(
    await compile('# Hello', {
      outputFormat: 'function-body',
      providerImportSource: null
    })
  );
  const { default: Document } = await evaluateDocument(code);
  const html = renderToStaticMarkup(createElement(Document, { components: {} }));
  assert.match(html, /<h1>Hello<\/h1>/);
});
