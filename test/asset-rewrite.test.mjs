import test from 'node:test';
import assert from 'node:assert/strict';
import { rewriteAssetSources, rewriteAssetSourcesSync } from '../src/core/assets.js';

const SOURCE_MAP = { './a.png': '/asset/a', './c.png': '/asset/c' };
const resolve = src => SOURCE_MAP[src] ?? null;

test('sync and async asset rewrites share JSX and Markdown semantics outside code', async () => {
  const source = [
    '<Figure id="a" src="./a.png" alt="A" />',
    "<img src='./a.png' />",
    "<img src='./missing.png' />",
    '![alt](./c.png "标题")',
    '<Figure src={`./a.png`} />',
    '```mdx',
    '<Figure src="./a.png" />',
    '![x](./c.png)',
    '```',
    '`<Figure src="./a.png" />`'
  ].join('\n');

  const syncSeen = [];
  const sync = rewriteAssetSourcesSync(source, {
    resolveJsx: info => {
      syncSeen.push(info.src);
      return resolve(info.src);
    },
    resolveMarkdown: ({ src }) => resolve(src)
  });

  const asyncSeen = [];
  const asyncResult = await rewriteAssetSources(source, {
    resolveJsx: async info => {
      asyncSeen.push(info.src);
      return resolve(info.src);
    },
    resolveMarkdown: async ({ src }) => resolve(src)
  });

  assert.deepEqual(asyncResult, sync);
  assert.deepEqual(asyncSeen, syncSeen);
  assert.equal(sync.changed, true);
  assert.match(sync.code, /<Figure id="a" src="\/asset\/a" alt="A" \/>/);
  assert.match(sync.code, /<img src="\/asset\/a" \/>/);
  assert.match(sync.code, /<img src='\.\/missing\.png' \/>/);
  assert.match(sync.code, /!\[alt\]\(\/asset\/c "标题"\)/);
  // Template literals with interpolation/expressions, code fences and inline code stay untouched.
  assert.match(sync.code, /<Figure src=\{`\.\/a\.png`\} \/>/);
  assert.match(sync.code, /```mdx\n<Figure src="\.\/a\.png" \/>/);
  assert.match(sync.code, /`<Figure src="\.\/a\.png" \/>`/);
});

test('unchanged sources report changed=false and preserve normalized input', async () => {
  const source = '<Figure src="./remote.png" />\r\n';
  const expected = { code: '<Figure src="./remote.png" />\n', changed: false };
  assert.deepEqual(
    rewriteAssetSourcesSync(source, { resolveJsx: ({ src }) => resolve(src) }),
    expected
  );
  assert.deepEqual(
    await rewriteAssetSources(source, { resolveJsx: async ({ src }) => resolve(src) }),
    expected
  );
});
