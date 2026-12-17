import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  userCacheOutputDir,
  defaultOutputDir,
  resolveOutputDir,
  migrateLegacyOutput
} from '../src/output-dir.js';

test('userCacheOutputDir keeps the platform cache paths for migration', () => {
  assert.equal(
    userCacheOutputDir({
      platform: 'win32',
      env: { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' },
      homedir: 'C:\\Users\\me'
    }),
    path.join('C:\\Users\\me\\AppData\\Local', 'dense-explain')
  );
  assert.equal(
    userCacheOutputDir({ platform: 'darwin', env: {}, homedir: '/Users/me' }),
    path.join('/Users/me', 'Library', 'Caches', 'dense-explain')
  );
  assert.equal(
    userCacheOutputDir({
      platform: 'linux',
      env: { XDG_CACHE_HOME: '/cache' },
      homedir: '/home/me'
    }),
    path.join('/cache', 'dense-explain')
  );
  assert.equal(
    userCacheOutputDir({ platform: 'linux', env: {}, homedir: '/home/me' }),
    path.join('/home/me', '.cache', 'dense-explain')
  );
});

test('output setting defaults to <vault>/.dense-explain and resolves relative or absolute paths', () => {
  const root = path.resolve('vault-root');
  const app = { vault: { adapter: { getBasePath: () => root } } };
  assert.equal(defaultOutputDir(app), path.join(root, '.dense-explain'));
  assert.equal(resolveOutputDir('', app), path.join(root, '.dense-explain'));
  assert.equal(resolveOutputDir('   ', app), path.join(root, '.dense-explain'));
  assert.equal(resolveOutputDir('out/pages', app), path.resolve(root, 'out/pages'));
  assert.equal(resolveOutputDir('~/pages', app), path.join(os.homedir(), 'pages'));
  const absolute = path.resolve('somewhere/else');
  assert.equal(resolveOutputDir(absolute, app), absolute);
});

test('legacy output migrates into the vault default once', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'de-output-dir-'));
  const legacy = path.join(root, 'legacy-cache');
  const target = path.join(root, 'vault', '.dense-explain');
  await fs.mkdir(legacy, { recursive: true });
  await fs.writeFile(path.join(legacy, 'A.html'), 'page a', 'utf8');
  await fs.mkdir(path.join(legacy, 'runtime'), { recursive: true });
  await fs.writeFile(path.join(legacy, 'runtime', 'runtime.js'), 'js', 'utf8');

  const result = await migrateLegacyOutput({
    settings: { outputDir: '' },
    target,
    legacy: [legacy]
  });
  assert.equal(result.moved, true);
  assert.equal(await fs.readFile(path.join(target, 'A.html'), 'utf8'), 'page a');
  assert.equal(await fs.readFile(path.join(target, 'runtime', 'runtime.js'), 'utf8'), 'js');
  await assert.rejects(fs.stat(legacy));
});

test('custom output keeps legacy directories untouched', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'de-output-dir-'));
  const legacy = path.join(root, 'legacy-cache');
  const target = path.join(root, 'cache');
  await fs.mkdir(legacy, { recursive: true });
  await fs.writeFile(path.join(legacy, 'A.html'), 'keep', 'utf8');

  const result = await migrateLegacyOutput({
    settings: { outputDir: path.join(root, 'custom') },
    target,
    legacy: [legacy]
  });
  assert.equal(result.moved, false);
  assert.equal(await fs.readFile(path.join(legacy, 'A.html'), 'utf8'), 'keep');
});

test('an existing non-empty vault output lets duplicate legacy copies go', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'de-output-dir-'));
  const legacy = path.join(root, 'legacy-cache');
  const target = path.join(root, '.dense-explain');
  await fs.mkdir(legacy, { recursive: true });
  await fs.writeFile(path.join(legacy, 'old.html'), 'old', 'utf8');
  await fs.mkdir(target, { recursive: true });
  await fs.writeFile(path.join(target, 'new.html'), 'new', 'utf8');

  const result = await migrateLegacyOutput({
    settings: { outputDir: '' },
    target,
    legacy: [legacy]
  });
  assert.equal(result.moved, true);
  assert.equal(await fs.readFile(path.join(target, 'new.html'), 'utf8'), 'new');
  await assert.rejects(fs.stat(legacy));
});
