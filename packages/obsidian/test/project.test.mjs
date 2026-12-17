import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { TFile } from './obsidian-stub.mjs';
import { buildProject } from '../src/build/project.js';
import { reconcileOutput, scanOutput } from '../src/build/reconcile.js';
import { compileNote } from '../src/render/pipeline.js';
import { explainCompileError } from '../src/build/error-context.js';
import { exportBundle } from '../src/build/export.js';

const RUNTIME_ROOT = path.join(import.meta.dirname, '../../runtime/dist');
const SETTINGS = {
  depth: 1,
  plain: false,
  skin: 'aurora',
  mode: 'system',
  style: 'manuscript',
  keepOutput: true
};

/** Minimal vault: files on disk, link resolution by basename (Obsidian's default). */
async function makeVault(files, options = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'de-vault-'));
  // A Folder Bridge cloud mount has no local path: the adapter hands back a
  // path that does not exist, and only `readBinary` can reach the file.
  const mountedElsewhere = options.brokenFullPath ?? false;
  const entries = [];
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    await fs.mkdir(path.dirname(full), { recursive: true });
    if (typeof content === 'string') await fs.writeFile(full, content, 'utf8');
    else await fs.writeFile(full, content);
    entries.push({ path: rel, full });
  }
  const abstract = new Map(entries.map(entry => [entry.path, new TFile(entry.path)]));
  const app = {
    vault: {
      getName: () => 'test-vault',
      getFiles: () => [...abstract.values()],
      getAbstractFileByPath: p => abstract.get(p) ?? null,
      read: async file => fs.readFile(path.join(root, file.path), 'utf8'),
      readBinary: async file => new Uint8Array(await fs.readFile(path.join(root, file.path))),
      adapter: {
        getFullPath: p =>
          mountedElsewhere ? path.join(root, '__mounted-elsewhere__', p) : path.join(root, p)
      }
    },
    metadataCache: {
      getFirstLinkpathDest: (linkpath, sourcePath) => {
        const wanted = linkpath.toLowerCase();
        const keys = [...abstract.keys()];
        const exact = keys.find(
          p => p.replace(/\.mdx?$/i, '').toLowerCase() === wanted || p.toLowerCase() === wanted
        );
        if (exact) return abstract.get(exact);
        const sourceDir = path.posix.dirname(sourcePath);
        const relative = keys.find(p => p.toLowerCase() === `${sourceDir}/${wanted}`.toLowerCase());
        if (relative) return abstract.get(relative);
        const byName = keys.find(
          p =>
            p
              .replace(/\.mdx?$/i, '')
              .split('/')
              .pop()
              .toLowerCase() === wanted
        );
        return byName ? abstract.get(byName) : null;
      }
    }
  };
  return { root, app, files: abstract };
}

/** The compiled MDX module a page carries — assertions read emitted links here. */
function codeOf(html) {
  const match = html.match(
    /<script type="application\/json" id="de-doc-code">([\s\S]*?)<\/script>/
  );
  // Markdown link destinations are percent-encoded by the compiler (Chinese
  // section ids, note names), so assertions read the decoded form.
  return match ? decodeURIComponent(JSON.parse(match[1])) : '';
}

async function build(files, options = {}) {
  const vault = options.vault ?? (await makeVault(files, options));
  const outDir = options.outDir ?? (await fs.mkdtemp(path.join(os.tmpdir(), 'de-out-')));
  const result = await buildProject({
    app: vault.app,
    settings: { ...SETTINGS, ...options.settings },
    entryFile: new TFile(options.entry ?? 'A.md'),
    outDir,
    runtimeRoot: RUNTIME_ROOT
  });
  const read = name => fs.readFile(path.join(outDir, name), 'utf8');
  return { vault, outDir, result, read, code: async name => codeOf(await read(name)) };
}

test('mdx notes convert as Markdown and link to other mdx notes', async () => {
  const { result, code, read, outDir } = await build(
    {
      'A.mdx':
        "# A\n\nimport { Chart } from './Chart'\n\nexport const meta = { title: 'demo' }\n\n正文 **重点**。\n\n[[B]] 和 [C](C.mdx)\n",
      'B.mdx': '# B\n',
      'C.mdx': '# C\n'
    },
    { entry: 'A.mdx' }
  );
  assert.equal(path.basename(result.entryPath), 'A.html');
  const html = await read('A.html');
  assert.match(html, /<meta name="dense-explain-source" content="A\.mdx">/);
  const compiled = await code('A.html');
  assert.match(compiled, /href: "B\.html"/);
  assert.match(compiled, /href: "C\.html"/);
  assert.match(compiled, /重点/);
  await fs.stat(path.join(outDir, 'B.html'));
  await fs.stat(path.join(outDir, 'C.html'));
});

test('mdx documents compile as MDX so components survive the generated Chrome page', async () => {
  const source = [
    '<ScrollDocument>',
    '  <ScrollHeader title="完整 MDX 页面">简介文字</ScrollHeader>',
    '  <ScrollSection title="第一节">',
    '    <Callout type="info" title="提示">保留这段内容</Callout>',
    '    <ScrollProse>正文 **加粗**。</ScrollProse>',
    '  </ScrollSection>',
    '</ScrollDocument>'
  ].join('\n');
  const { result, code, read } = await build({ 'Doc.mdx': source }, { entry: 'Doc.mdx' });
  const compiled = await code('Doc.html');
  assert.match(compiled, /ScrollDocument/);
  assert.match(compiled, /ScrollHeader/);
  assert.match(compiled, /Callout/);
  assert.match(compiled, /保留这段内容/);
  assert.equal(result.pages[0].title, '完整 MDX 页面');
  assert.equal(result.pages[0].skipped, undefined);
  assert.match(await read('Doc.html'), /<meta name="dense-explain-source" content="Doc\.mdx">/);
});

test('mdx pages with import/export lines fall back to plain Markdown', async () => {
  const { result, code } = await build(
    { 'Plain.mdx': "# 标题\n\nimport { Chart } from './Chart'\n\n正文 **重点**。\n" },
    { entry: 'Plain.mdx' }
  );
  const compiled = await code('Plain.html');
  assert.match(compiled, /重点/);
  assert.match(compiled, /import/);
  assert.equal(result.pages[0].title, '标题');
});

test('shallow mdx builds still fall back to obsidian links for other mdx notes', async () => {
  const { code } = await build(
    { 'A.mdx': '# A\n\n[[B.mdx]]\n', 'B.mdx': '# B\n' },
    { entry: 'A.mdx', settings: { depth: 0 } }
  );
  assert.match(await code('A.html'), /obsidian:\/\/open\?vault=test-vault&file=B\.mdx/);
});

test('wikilinks become page links and follow one hop by default', async () => {
  const { result, code, outDir } = await build({
    'A.md': '# A\n\n链接 [[B]] 和 [[B|别名]]、[[B#核心机制]]。\n',
    'B.md': '# B\n\n## 核心机制\n\n内容。\n'
  });
  const compiled = await code('A.html');
  assert.match(compiled, /href: "B\.html"/);
  assert.match(compiled, /children: "别名"/);
  assert.match(compiled, /href: "B\.html#核心机制"/);
  assert.equal(result.pages.length, 2);
  assert.ok(await fs.stat(path.join(outDir, 'runtime/core.js')));
  assert.ok(await fs.stat(path.join(outDir, 'runtime/core.css')));
});

test('depth 0 links out to Obsidian instead of a page that is never built', async () => {
  const { code } = await build(
    { 'A.md': '# A\n\n链接 [[B]]。\n', 'B.md': '# B\n' },
    { settings: { depth: 0 } }
  );
  const compiled = await code('A.html');
  assert.match(compiled, /obsidian:\/\/open\?vault=test-vault&file=B\.md/);
  assert.doesNotMatch(compiled, /href: "B\.html"/);
});

test('note embeds degrade to links, image embeds are copied next to the page', async () => {
  const { code, outDir } = await build({
    'A.md': '# A\n\n![[B]]\n\n![[pic.png]]\n',
    'B.md': '# B\n',
    'pic.png': Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'
    )
  });
  const compiled = await code('A.html');
  assert.match(compiled, /（嵌入）/);
  assert.match(compiled, /href: "B\.html"/);
  assert.match(compiled, /src: "_assets\/[0-9a-f]{16}\.png"/);
  assert.equal((await fs.readdir(path.join(outDir, '_assets'))).length, 1);
});

test('unresolved links keep a live obsidian:// target', async () => {
  const { code } = await build({ 'A.md': '# A\n\n[[不存在的笔记]]\n' });
  const compiled = await code('A.html');
  assert.match(compiled, /obsidian:\/\/open\?vault=test-vault&file=不存在的笔记/);
  assert.doesNotMatch(compiled, /\[\[/);
});

test('plain markdown links into the vault are resolved too', async () => {
  const { code } = await build({
    'A.md': '# A\n\n[去 B](B.md)\n\n![](pic.png)\n',
    'B.md': '# B\n',
    'pic.png': Buffer.from('89504e470d0a1a0a', 'hex')
  });
  const compiled = await code('A.html');
  assert.match(compiled, /href: "B\.html"/);
  assert.match(compiled, /src: "_assets\/[0-9a-f]{16}\.png"/);
});

test('mermaid notes pick the Pele runtime and get their own copy', async () => {
  const { read, outDir } = await build({
    'A.md': '# A\n\n```mermaid\nflowchart LR\n  X --> Y\n```\n'
  });
  const html = await read('A.html');
  assert.match(html, /runtime\/pele\.js/);
  assert.match(html, /runtime\/core\.js/);
  assert.ok(await fs.stat(path.join(outDir, 'runtime/pele.js')));
  assert.ok(await fs.stat(path.join(outDir, 'runtime/core.js')));
});

test('pages keep their own appearance key and expose the mode menu', async () => {
  const { read } = await build({ 'A.md': '# A\n' });
  const html = await read('A.html');
  assert.match(html, /dense_explain_obsidian_appearance/);
  assert.doesNotMatch(html, /concept_atlas_appearance/);
  assert.match(html, /"showModeOptions":true/);
  assert.match(html, /"defaultMode":"system"/);
});

test('wide sections stay inside the reading column on Obsidian pages', async () => {
  const { read, code } = await build({
    'A.md': '# A\n\n## 数据\n\n| 名称 | 值 |\n| --- | --- |\n| 测试 | 1 |\n'
  });
  assert.match(await code('A.html'), /wide:\s*true/);
  const html = await read('A.html');
  assert.match(html, /\.continuous-section\.continuous-section-wide\s*\{[^}]*width:\s*auto;/);
  assert.match(html, /\.continuous-section\.continuous-section-wide\s*\{[^}]*margin-left:\s*0;/);
  // The page override must come after the renderer stylesheet that defines wide.
  assert.ok(
    html.indexOf('.continuous-section.continuous-section-wide') > html.indexOf('core.css'),
    'page width override should follow the runtime stylesheet'
  );
});

test('code fences are never rewritten', async () => {
  const { code } = await build({
    'A.md': '# A\n\n```md\n[[B]] ![[pic.png]]\n```\n',
    'B.md': '# B\n'
  });
  assert.match(await code('A.html'), /\[\[B\]\]/);
});

test('links to pages that already exist are kept even beyond the depth limit', async () => {
  const first = await build(
    { 'A.md': '# A\n\n[[B]] 和 [[C]]\n', 'B.md': '# B\n', 'C.md': '# C\n' },
    { settings: { depth: 0 } }
  );
  // Nothing generated yet, so both links point into Obsidian.
  assert.match(await first.code('A.html'), /obsidian:\/\/open/);

  // Generate C, then rebuild A: C's page exists now, so A links to it even
  // though the depth limit would refuse to generate it.
  await build(
    {},
    { vault: first.vault, outDir: first.outDir, entry: 'C.md', settings: { depth: 0 } }
  );
  await build(
    {},
    { vault: first.vault, outDir: first.outDir, entry: 'A.md', settings: { depth: 0 } }
  );

  const compiled = await first.code('A.html');
  assert.match(compiled, /href: "C\.html"/);
  assert.match(compiled, /obsidian:\/\/open[^"]*B\.md/);
});

test('reconciling rebuilds pages whose Obsidian fallbacks now have a page', async () => {
  const first = await build(
    { 'A.md': '# A\n\n[[B]] 和 [[C]]\n', 'B.md': '# B\n', 'C.md': '# C\n' },
    { settings: { depth: 0 } }
  );
  const before = await first.code('A.html');
  assert.match(before, /obsidian:\/\/open[^"]*C\.md/);

  await build(
    {},
    { vault: first.vault, outDir: first.outDir, entry: 'C.md', settings: { depth: 0 } }
  );
  const result = await reconcileOutput({
    app: first.vault.app,
    settings: { ...SETTINGS, depth: 0 },
    outDir: first.outDir,
    runtimeRoot: RUNTIME_ROOT
  });

  assert.deepEqual(result.rebuilt, ['A.html']);
  const after = await first.code('A.html');
  assert.match(after, /href: "C\.html"/);
  // B still has no page, so its link keeps pointing into Obsidian.
  assert.match(after, /obsidian:\/\/open[^"]*B\.md/);
});

test('an unchanged note is not rewritten on the next open', async () => {
  const first = await build({ 'A.md': '# A\n\n正文。\n' }, { settings: { depth: 0 } });
  const statBefore = await fs.stat(path.join(first.outDir, 'A.html'));
  const htmlBefore = await first.read('A.html');

  const second = await build(
    {},
    { vault: first.vault, outDir: first.outDir, entry: 'A.md', settings: { depth: 0 } }
  );
  assert.equal(second.result.pages[0].skipped, true);
  const statAfter = await fs.stat(path.join(first.outDir, 'A.html'));
  // Byte-identical and untouched: no rewrite, no mtime churn.
  assert.equal(await second.read('A.html'), htmlBefore);
  assert.equal(statAfter.mtimeMs, statBefore.mtimeMs);
});

test('editing the note invalidates the fingerprint', async () => {
  const first = await build({ 'A.md': '# A\n\n旧内容。\n' }, { settings: { depth: 0 } });
  await fs.writeFile(path.join(first.vault.root, 'A.md'), '# A\n\n新内容。\n', 'utf8');
  const second = await build(
    {},
    { vault: first.vault, outDir: first.outDir, entry: 'A.md', settings: { depth: 0 } }
  );
  assert.notEqual(second.result.pages[0].skipped, true);
  assert.match(await second.code('A.html'), /新内容/);
});

test('changing a setting that affects output invalidates the fingerprint', async () => {
  const first = await build({ 'A.md': '# A\n\n正文。\n' }, { settings: { depth: 0 } });
  const second = await build(
    {},
    {
      vault: first.vault,
      outDir: first.outDir,
      entry: 'A.md',
      settings: { depth: 0, skin: 'ember' }
    }
  );
  assert.notEqual(second.result.pages[0].skipped, true);
  assert.match(await second.read('A.html'), /var skin = 'ember'/);
});

test('formulas become Math / MathBlock components', async () => {
  const { code } = await build({
    'A.md': '# A\n\n行内 $O(\\log n)$ 与块级：\n\n$$\n\\frac{a}{b} = c\n$$\n'
  });
  const compiled = await code('A.html');
  assert.match(compiled, /Math/);
  assert.match(compiled, /O\(\\\\log n\)/);
  assert.match(compiled, /MathBlock/);
  assert.match(compiled, /\\\\frac\{a\}\{b\}/);
});

test('money and code spans are not turned into formulas', async () => {
  const { code } = await build({
    'A.md': '# A\n\n价格 $5 和 $10.99，还有 `$x$` 在代码里。\n'
  });
  const compiled = await code('A.html');
  assert.doesNotMatch(compiled, /formula:/);
  assert.match(compiled, /\$5/);
});

test('a note with formulas picks the KaTeX runtime', async () => {
  const { read, outDir } = await build({ 'A.md': '# A\n\n$$\nx^2\n$$\n' });
  const html = await read('A.html');
  assert.match(html, /runtime\/math\.css/);
  assert.match(html, /runtime\/math\.js/);
  assert.match(html, /runtime\/core\.js/);
  assert.ok(await fs.stat(path.join(outDir, 'runtime/math.js')));
  assert.ok(await fs.stat(path.join(outDir, 'runtime/math.css')));
});

test('formulas plus diagrams pick the combined runtime', async () => {
  const { read } = await build({
    'A.md': '# A\n\n$$\nx^2\n$$\n\n```mermaid\nflowchart LR\n  X --> Y\n```\n'
  });
  const html = await read('A.html');
  assert.match(html, /data-flavour="full"/);
  assert.match(html, /runtime\/math\.js/);
  assert.match(html, /runtime\/pele\.js/);
  assert.match(html, /runtime\/core\.js/);
});

test('math can be turned off', async () => {
  const { code } = await build(
    { 'A.md': '# A\n\n行内 $x^2$ 保留原样。\n' },
    { settings: { math: false } }
  );
  assert.doesNotMatch(await code('A.html'), /formula:/);
});

test('the same attachment used by two notes is stored once', async () => {
  const { code, outDir } = await build({
    'A.md': '# A\n\n![[pic.png]]\n',
    'B.md': '# B\n\n![[pic.png]]\n',
    'pic.png': Buffer.from('89504e470d0a1a0a', 'hex')
  });
  await build({}, { vault: { app: null }, outDir, entry: 'B.md' }).catch(() => {});
  const files = await fs.readdir(path.join(outDir, '_assets'));
  assert.equal(files.length, 1);
  assert.match(await code('A.html'), /_assets\/[0-9a-f]{16}\.png/);
});

test('compile errors are mapped back to the note line', async () => {
  const markdown = '# A\n\n正常段落。\n\n这里有一个未闭合的标签 <Foo\n\n结尾。\n';
  await assert.rejects(
    () => compileNote(markdown),
    error => {
      const explained = explainCompileError(error, markdown);
      assert.equal(explained.noteLine, 5);
      assert.match(explained.noteText, /<Foo/);
      return true;
    }
  );
});

test('mdx Figure and image sources copy vault attachments next to the page', async () => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  );
  const other = Buffer.from('89504e470d0a1a0a0000000d', 'hex');
  const { code, result, outDir } = await build(
    {
      'explainers/gpu/landscape.mdx': [
        '<ScrollDocument>',
        '  <ScrollHeader title="图集">简介</ScrollHeader>',
        '  <ScrollSection title="一节">',
        '    <Figure id="fig1" src="./assets/fig1.png" alt="图一" />',
        '    <Figure id="fig2" src="assets/fig1.png" alt="图二" />',
        '    <Figure id="fig3" src={"../shared/other.png"} alt="图三" />',
        '    <img src="./assets/fig1.png" alt="裸标签" />',
        '    ![正文里的图](./assets/fig1.png)',
        '    <Figure id="remote" src="https://example.com/x.png" alt="远端" />',
        '    <Figure id="missing" src="./assets/missing.png" alt="缺图" />',
        '    ```md',
        '    <Figure src="./assets/fig1.png" />',
        '    ```',
        '  </ScrollSection>',
        '</ScrollDocument>'
      ].join('\n'),
      'explainers/gpu/assets/fig1.png': png,
      'explainers/shared/other.png': other
    },
    { entry: 'explainers/gpu/landscape.mdx', settings: { depth: 0 } }
  );
  const compiled = await code('explainers--gpu--landscape.html');
  // Three Figures, the bare <img> and the Markdown image all point at copies.
  assert.equal((compiled.match(/src: "_assets\/[0-9a-f]{16}\.png"/g) || []).length, 5);
  assert.doesNotMatch(compiled, /src: "\.\.\/shared\/other\.png"/);
  assert.doesNotMatch(compiled, /src: "\.\/assets\/fig1\.png"/);
  // Remote and missing sources stay as written; the code sample is untouched.
  assert.match(compiled, /src: "https:\/\/example\.com\/x\.png"/);
  assert.match(compiled, /src: "\.\/assets\/missing\.png"/);
  assert.match(compiled, /children: "<Figure src=\\?"\.\/assets\/fig1\.png/);
  assert.equal(result.warnings.length, 0);
  assert.equal((await fs.readdir(path.join(outDir, '_assets'))).length, 2);
});

test('export produces a zip with pages, assets and the runtime', async () => {
  const { outDir } = await build({
    'A.md': '# A\n\n![[pic.png]]\n\n[[B]]\n',
    'B.md': '# B\n',
    'pic.png': Buffer.from('89504e470d0a1a0a', 'hex')
  });
  const bundle = await exportBundle({ outDir, slugs: ['A', 'B'], name: 'A' });
  assert.ok(bundle.bytes > 0);
  const archive = await fs.readFile(bundle.path);
  assert.equal(archive.subarray(0, 2).toString('latin1'), 'PK');
  const text = archive.toString('latin1');
  for (const name of ['A.html', 'B.html', 'runtime/core.js', 'runtime/core.css']) {
    assert.ok(text.includes(name), `zip missing ${name}`);
  }
});

test('the output directory gets an index page', async () => {
  const { outDir } = await build({ 'A.md': '# 标题甲\n' }, { settings: { depth: 0 } });
  const html = await fs.readFile(path.join(outDir, 'index.html'), 'utf8');
  assert.match(html, /标题甲/);
  assert.match(html, /A\.html/);
});

test('cleanup reports pages whose note no longer exists', async () => {
  const first = await build({ 'A.md': '# A\n', 'B.md': '# B\n' }, { settings: { depth: 0 } });
  await build(
    {},
    { vault: first.vault, outDir: first.outDir, entry: 'B.md', settings: { depth: 0 } }
  );
  const scan = await scanOutput({ app: first.vault.app, outDir: first.outDir });
  assert.equal(scan.total, 2);
  // The note disappears from the vault (deleted or renamed).
  first.vault.files.delete('B.md');
  const after = await scanOutput({ app: first.vault.app, outDir: first.outDir });
  assert.deepEqual(after.orphans, [{ name: 'B.html', source: 'B.md' }]);
});

test('attachments from mounts without a local path are read through the vault API', async () => {
  // Folder Bridge cloud mounts (WebDAV/S3/SFTP) answer getFullPath with a path
  // that does not exist; copying must fall back to readBinary instead of
  // dropping the image.
  const { code, outDir } = await build(
    {
      'mounted/A.md': '# A\n\n![[pic.png]]\n',
      'mounted/pic.png': Buffer.from('89504e470d0a1a0a', 'hex')
    },
    { brokenFullPath: true, entry: 'mounted/A.md' }
  );
  assert.match(await code('mounted--A.html'), /src: "_assets\/[0-9a-f]{16}\.png"/);
  assert.equal((await fs.readdir(path.join(outDir, '_assets'))).length, 1);
});

test('escaped-pipe wikilinks and embeds inside tables resolve', async () => {
  const { code } = await build({
    'A.md': [
      '# A',
      '',
      '| 名称 | 说明 |',
      '| --- | --- |',
      '| [[B\\|别名]] | 链接 |',
      '| ![[pic.png\\|200]] | 图片 |'
    ].join('\n'),
    'B.md': '# B\n\n内容。\n',
    'pic.png': Buffer.from('89504e470d0a1a0a', 'hex')
  });
  const compiled = await code('A.html');
  assert.match(compiled, /href: "B\.html"/);
  assert.match(compiled, /children: "别名"/);
  assert.doesNotMatch(compiled, /\\\|别名/);
  assert.match(compiled, /src: "_assets\/[0-9a-f]{16}\.png"/);
});

test('block references map to their containing section; same-note links stay local', async () => {
  const { code, read } = await build({
    'A.md': [
      '# A',
      '',
      '- [[#目标节]]',
      '- [[#^a1]]',
      '- [[B#^blk1]]',
      '- [[B#目标节#^blk1]]',
      '',
      '## 目标节',
      '',
      '本段 ^a1'
    ].join('\n'),
    'B.md': '# B\n\n## 目标节\n\n正文 ^blk1\n'
  });
  const compiled = await code('A.html');
  assert.equal((compiled.match(/href: "#目标节"/g) || []).length, 2);
  assert.equal((compiled.match(/href: "B\.html#目标节"/g) || []).length, 2);
  assert.doesNotMatch(compiled, /B\.html#目标节blk1/);
  assert.doesNotMatch(compiled, /obsidian:\/\/open/);
  // Block identifiers are Obsidian-only syntax and stay out of the page.
  assert.doesNotMatch(compiled, /\^a1/);
  assert.doesNotMatch(await read('B.html'), /\^blk1/);
});

test('footnote definitions keep working and their wikilinks are rewritten', async () => {
  const { code } = await build({
    'A.md': '# A\n\n正文有脚注[^1]。\n\n[^1]: 详见 [[B]]。\n',
    'B.md': '# B\n\n内容。\n'
  });
  const compiled = await code('A.html');
  assert.match(compiled, /href: "B\.html"/);
  assert.match(compiled, /data-footnote-ref/);
});

test('reference definitions resolve notes and attachments, and follow depth', async () => {
  const shallow = await build(
    {
      'A.md': '# A\n\n看 [引用][n]。\n\n[n]: B.md\n',
      'B.md': '# B\n'
    },
    { settings: { depth: 0 } }
  );
  const shallowCode = await shallow.code('A.html');
  assert.match(shallowCode, /obsidian:\/\/open\?vault=test-vault&file=B\.md/);
  assert.doesNotMatch(shallowCode, /href: "B\.html"/);

  const deep = await build({
    'A.md': '# A\n\n看 [引用][n]。\n\n[n]: [[B#目标节]]\n',
    'B.md': '# B\n\n## 目标节\n\n内容。\n'
  });
  const deepCode = await deep.code('A.html');
  assert.match(deepCode, /href: "B\.html#目标节"/);
  assert.equal(deep.result.pages.length, 2);

  const image = await build({
    'A.md': '# A\n\n![图][pic]\n\n[pic]: pic.png\n',
    'pic.png': Buffer.from('89504e470d0a1a0a', 'hex')
  });
  assert.match(await image.code('A.html'), /src: "_assets\/[0-9a-f]{16}\.png"/);
});

test('markdown links with anchors, spaces and angle destinations resolve through the vault', async () => {
  const { code, result } = await build({
    'A.md':
      '# A\n\n[去B](B.md#目标节) [去C](<B C.md>) [去C2](B%20C.md) [去B2][b]\n\n[b]: B.md#目标节\n',
    'B.md': '# B\n\n## 目标节\n\n内容。\n',
    'B C.md': '# BC\n'
  });
  const compiled = await code('A.html');
  assert.match(compiled, /href: "B\.html#目标节"/);
  assert.equal((compiled.match(/href: "B C\.html"/g) || []).length, 2);
  assert.equal(result.pages.length, 3);
});

test('comments inside code stay intact while prose comments disappear', async () => {
  const { read } = await build({
    'A.md': [
      '# A',
      '',
      '正文 %%隐藏%% 保留。',
      '',
      '```',
      '%% 代码保留 %%',
      'const a = 1;',
      '```',
      '',
      '行内 `%% 也保留 %%` 示例。',
      '',
      '```md',
      '[[B]]',
      '```'
    ].join('\n'),
    'B.md': '# B\n'
  });
  const html = await read('A.html');
  const match = html.match(
    /<script type="application\/json" id="de-doc-code">([\s\S]*?)<\/script>/
  );
  const compiled = JSON.parse(match[1]);
  assert.doesNotMatch(compiled, /隐藏/);
  assert.match(compiled, /代码保留/);
  assert.match(compiled, /也保留/);
  // Wikilinks inside code samples are untouched by the comment mask too.
  assert.match(compiled, /\[\[B\]\]/);
});

test('Obsidian callouts become Callout and quote callouts become Quote', async () => {
  const { code } = await build({
    'A.md': [
      '# A',
      '',
      '> [!warning] 注意',
      '> 内容 **重点**',
      '',
      '> [!quote] 作者',
      '> 引用文字',
      '',
      '> [!tip]- 折叠标题',
      '> 提示正文'
    ].join('\n')
  });
  const compiled = await code('A.html');
  assert.match(compiled, /type: "warn"/);
  assert.match(compiled, /title: "注意"/);
  assert.match(compiled, /type: "success"/);
  assert.match(compiled, /title: "折叠标题"/);
  assert.match(compiled, /author: "作者"/);
  assert.doesNotMatch(compiled, /\[!warning\]/);
  assert.doesNotMatch(compiled, /\[!quote\]/);
  assert.doesNotMatch(compiled, /\[!tip\]/);
});

test('math in headings, tables and blockquotes compiles without leaked tokens', async () => {
  const { code, read } = await build({
    'A.md': [
      '# 总览 $x^2$',
      '',
      '## 公式 $x^2$ 标题',
      '',
      '| 公式 | 说明 |',
      '| --- | --- |',
      '| $x^2$ | 平方 |',
      '',
      '> 引用',
      '> $$y^2$$'
    ].join('\n')
  });
  const compiled = await code('A.html');
  assert.match(compiled, /title: "总览 x\^2"/);
  assert.match(compiled, /title: "公式 x\^2 标题"/);
  assert.doesNotMatch(compiled, /de-math-/);
  assert.match(compiled, /formula: "x\^2"/);
  assert.match(compiled, /formula: "y\^2"/);
  assert.match(await read('A.html'), /runtime\/math\.js/);
});
