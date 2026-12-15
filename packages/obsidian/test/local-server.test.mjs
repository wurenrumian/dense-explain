import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { ensureOutputServer, closeOutputServers } from '../src/open/browser.js';

test('the local page server serves an output directory read-only on loopback', async () => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'de-local-server-'));
  const outDir = path.join(parent, 'out');
  await fs.mkdir(path.join(outDir, 'runtime', 'lite'), { recursive: true });
  await fs.writeFile(path.join(outDir, 'index.html'), '<h1>目录</h1>', 'utf8');
  await fs.writeFile(path.join(outDir, '我的 笔记.html'), '<p>page</p>', 'utf8');
  await fs.writeFile(path.join(outDir, 'runtime', 'lite', 'runtime.js'), 'console.log(1)', 'utf8');
  await fs.writeFile(path.join(parent, 'secret.txt'), 'secret', 'utf8');
  try {
    const server = await ensureOutputServer(outDir);
    assert.match(server.url, /^http:\/\/127\.0\.0\.1:\d+$/);
    assert.equal(server.url.includes('0.0.0.0'), false);

    const same = await ensureOutputServer(outDir);
    assert.equal(same.url, server.url);

    const index = await fetch(`${server.url}/`);
    assert.equal(index.status, 200);
    assert.match(index.headers.get('content-type'), /text\/html/);
    assert.equal(await index.text(), '<h1>目录</h1>');

    const named = await fetch(`${server.url}/${encodeURIComponent('我的 笔记.html')}`);
    assert.equal(named.status, 200);
    assert.equal(await named.text(), '<p>page</p>');

    const js = await fetch(`${server.url}/runtime/lite/runtime.js`);
    assert.equal(js.status, 200);
    assert.match(js.headers.get('content-type'), /javascript/);

    const post = await fetch(`${server.url}/`, { method: 'POST' });
    assert.equal(post.status, 405);

    const missing = await fetch(`${server.url}/missing.html`);
    assert.equal(missing.status, 404);

    const traversal = await new Promise((resolve, reject) => {
      const target = new URL(server.url);
      const req = http.request(
        {
          host: target.hostname,
          port: target.port,
          path: '/..%2fsecret.txt',
          method: 'GET'
        },
        res => {
          res.resume();
          resolve(res.statusCode);
        }
      );
      req.on('error', reject);
      req.end();
    });
    assert.ok(traversal === 403 || traversal === 404, `traversal returned ${traversal}`);
  } finally {
    closeOutputServers();
    await fs.rm(parent, { recursive: true, force: true });
  }
});
