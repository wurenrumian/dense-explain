import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import DenseExplainPlugin from '../src/main.js';
import { runDiagnostics } from '../src/diagnostics.js';
import { MdxFileView, MDX_VIEW_TYPE } from '../src/mdx/view.js';
import { MarkdownView, TFile } from 'obsidian';

// Use a Windows-style path only where that is a valid absolute path; on POSIX
// `path.resolve` would prefix it with the working directory.
const VAULT_ROOT = process.platform === 'win32' ? 'C:/vault' : '/vault';

/**
 * Glue-layer smoke test: `onload` is where Obsidian API mistakes cost the most
 * (a renamed method leaves the plugin half-loaded and the user sees nothing).
 * The pipeline is covered elsewhere; here we only assert what gets registered.
 */

function makeApp({ leaves = [], activeFile = null } = {}) {
  const events = [];
  const ready = [];
  const workspace = {
    on: (name, callback) => {
      events.push({ name, callback });
      return { name };
    },
    onLayoutReady: callback => {
      ready.push(callback);
    },
    // Obsidian runs every registered callback, so the harness does too.
    layoutReady: () => ready.forEach(callback => callback()),
    iterateAllLeaves: callback => leaves.forEach(callback),
    getActiveFile: () => activeFile
  };
  workspace.events = events;
  workspace.leaves = leaves;
  return {
    workspace,
    vault: {
      configDir: '.obsidian',
      adapter: { getFullPath: p => `${VAULT_ROOT}/${p}` },
      getName: () => 'test'
    }
  };
}

test('onload registers commands, menus, ribbon and settings', async () => {
  const app = makeApp();
  const plugin = new DenseExplainPlugin(app, {
    id: 'dense-explain',
    dir: '.obsidian/plugins/dense-explain',
    version: '0.1.0'
  });
  await plugin.onload();

  const ids = plugin.commands.map(command => command.id);
  for (const id of [
    'open-current',
    'open-file',
    'export-current',
    'export-bundle',
    'diagnose',
    'reconcile',
    'clean-output',
    'rebuild-current'
  ]) {
    assert.ok(ids.includes(id), `missing command ${id}`);
  }

  assert.equal(plugin.ribbonIcons.length, 1);
  assert.equal(plugin.settingTabs.length, 1);
  assert.deepEqual(plugin.registeredExtensions, [
    { extensions: ['mdx'], viewType: 'dense-explain-mdx' }
  ]);
  assert.ok(plugin.registeredViews.some(view => view.type === 'dense-explain-mdx'));
  assert.deepEqual(app.workspace.events.map(event => event.name).sort(), [
    'editor-menu',
    'file-menu',
    'layout-change'
  ]);
});

test('defaults are applied on top of stored data', async () => {
  const plugin = new DenseExplainPlugin(makeApp(), {
    id: 'dense-explain',
    dir: '.obsidian/plugins/dense-explain',
    version: '0.1.0'
  });
  plugin._data = { depth: 2 };
  await plugin.onload();

  assert.equal(plugin.settings.depth, 2);
  assert.equal(plugin.settings.math, true);
  assert.equal(plugin.settings.indexPage, true);
  assert.equal(plugin.settings.serveLocally, true);
  assert.equal(plugin.settings.browser, 'chrome');
  assert.equal(plugin.settings.onboarded, false);
});

test('pluginDir resolves through the manifest and the adapter', async () => {
  const app = makeApp();
  const plugin = new DenseExplainPlugin(app, {
    id: 'dense-explain',
    dir: '.obsidian/plugins/dense-explain',
    version: '0.1.0'
  });
  await plugin.onload();

  assert.equal(
    plugin.pluginDir().replace(/\\/g, '/'),
    `${VAULT_ROOT}/.obsidian/plugins/dense-explain`
  );
  assert.match(
    plugin.runtimeRoot().replace(/\\/g, '/'),
    /\.obsidian\/plugins\/dense-explain\/runtime$/
  );
  assert.equal(plugin.outputDir().replace(/\\/g, '/'), `${VAULT_ROOT}/.dense-explain`);
  plugin.settings.outputDir = 'out/pages';
  assert.equal(plugin.outputDir().replace(/\\/g, '/'), `${VAULT_ROOT}/out/pages`);
});

test('open notes get a header button next to the view toggle', async () => {
  const file = new TFile('笔记/A.md');
  const view = new MarkdownView(file);
  const app = makeApp({ leaves: [{ view }] });
  const plugin = new DenseExplainPlugin(app, {
    id: 'dense-explain',
    dir: '.obsidian/plugins/dense-explain',
    version: '0.1.0'
  });
  plugin._data = { onboarded: true };
  await plugin.onload();

  assert.equal(view.actions.length, 0, 'nothing before the layout is ready');
  app.workspace.layoutReady();
  assert.equal(view.actions.length, 1);
  assert.equal(view.actions[0].icon, 'file-code');

  // A second layout change must not stack a duplicate.
  app.workspace.events.find(event => event.name === 'layout-change').callback();
  assert.equal(view.actions.length, 1);

  const opened = [];
  plugin.openNote = async target => opened.push(target.path);
  view.actions[0].callback();
  assert.deepEqual(opened, ['笔记/A.md']);

  // Non-markdown views are left alone, and unload takes the button back.
  const canvas = { file: new TFile('画布/canvas.canvas'), actions: [] };
  plugin.attachNoteAction(canvas);
  assert.equal(canvas.actions.length, 0);

  for (const cleanup of plugin.cleanups) cleanup();
  assert.equal(view.actions.length, 0);
});

test('mdx notes get the header button, commands and file menu action', async () => {
  const file = new TFile('笔记/A.mdx');
  const app = makeApp({ activeFile: file });
  const plugin = new DenseExplainPlugin(app, {
    id: 'dense-explain',
    dir: '.obsidian/plugins/dense-explain',
    version: '0.1.0'
  });
  plugin._data = { onboarded: true };
  await plugin.onload();
  const view = new MdxFileView({ app, file }, plugin);
  app.workspace.leaves.push({ view });

  const opened = [];
  plugin.openNote = async target => opened.push(target.path);
  app.workspace.layoutReady();
  assert.equal(view.getViewType(), MDX_VIEW_TYPE);
  assert.equal(view.actions.length, 1);
  view.actions[0].callback();
  assert.deepEqual(opened, ['笔记/A.mdx']);

  for (const id of ['open-file', 'export-current', 'export-bundle', 'rebuild-current']) {
    const command = plugin.commands.find(item => item.id === id);
    assert.equal(command.checkCallback(true), true, `${id} should accept .mdx`);
  }
  plugin.commands.find(item => item.id === 'open-current').editorCallback();
  assert.deepEqual(opened, ['笔记/A.mdx', '笔记/A.mdx']);

  const items = [];
  const menu = {
    addItem(callback) {
      const item = {
        title: '',
        setTitle(value) {
          this.title = value;
          return this;
        },
        setIcon() {
          return this;
        },
        onClick(handler) {
          this.handler = handler;
          return this;
        }
      };
      items.push(item);
      callback(item);
    }
  };
  app.workspace.events.find(event => event.name === 'file-menu').callback(menu, file);
  assert.equal(items.length, 1);
  items[0].handler();
  assert.deepEqual(opened, ['笔记/A.mdx', '笔记/A.mdx', '笔记/A.mdx']);
});

test('diagnostics accept mdx notes and compile import/export lines as Markdown', async () => {
  const file = new TFile('Note.mdx');
  const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), 'de-diag-mdx-'));
  const app = {
    workspace: { getActiveFile: () => file },
    vault: {
      getName: () => 'test',
      read: async () =>
        "import { Chart } from './Chart'\n\nexport const meta = { title: 'demo' }\n\n# 标题\n\n正文。\n"
    }
  };
  const checks = await runDiagnostics({
    app,
    settings: { browser: 'chrome', math: true },
    pluginDir: path.resolve(import.meta.dirname, '..'),
    runtimeRoot: path.resolve(import.meta.dirname, '../../runtime/dist'),
    outputDir
  });
  const note = checks.find(check => check.id === 'note');
  assert.equal(note?.status, 'ok');
  assert.equal(note?.detail, 'Note.mdx');
  const content = checks.find(check => check.id === 'content');
  assert.equal(content?.status, 'ok');
});

test('diagnostics accept callouts but warn about MDX citation components in markdown', async () => {
  const file = new TFile('Note.md');
  const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), 'de-diag-'));
  const app = {
    workspace: { getActiveFile: () => file },
    vault: {
      getName: () => 'test',
      read: async () => '> [!note] 标题\n> 内容\n\n论点<Cite id="a" />\n'
    }
  };
  const checks = await runDiagnostics({
    app,
    settings: { browser: 'default', math: true },
    pluginDir: path.resolve(import.meta.dirname, '..'),
    runtimeRoot: path.resolve(import.meta.dirname, '../../runtime/dist'),
    outputDir
  });
  assert.ok(!checks.some(check => check.id === 'callout'), 'callouts are supported now');
  const citation = checks.find(check => check.id === 'citations');
  assert.equal(citation?.status, 'warn');
  assert.match(citation.detail, /<Cite>/);
});
