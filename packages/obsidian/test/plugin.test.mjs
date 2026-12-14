import test from 'node:test';
import assert from 'node:assert/strict';
import DenseExplainPlugin from '../src/main.js';
import { MarkdownView, TFile } from 'obsidian';

/**
 * Glue-layer smoke test: `onload` is where Obsidian API mistakes cost the most
 * (a renamed method leaves the plugin half-loaded and the user sees nothing).
 * The pipeline is covered elsewhere; here we only assert what gets registered.
 */

function makeApp({ leaves = [] } = {}) {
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
    getActiveFile: () => null
  };
  workspace.events = events;
  workspace.leaves = leaves;
  return {
    workspace,
    vault: {
      configDir: '.obsidian',
      adapter: { getFullPath: p => `C:/vault/${p}` },
      getName: () => 'test'
    }
  };
}

test('onload registers commands, menus, ribbon and settings', async () => {
  const app = makeApp();
  const plugin = new DenseExplainPlugin(app, { id: 'dense-explain', dir: '.obsidian/plugins/dense-explain', version: '0.1.0' });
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
  assert.deepEqual(
    app.workspace.events.map(event => event.name).sort(),
    ['editor-menu', 'file-menu', 'layout-change']
  );
});

test('defaults are applied on top of stored data', async () => {
  const plugin = new DenseExplainPlugin(makeApp(), { id: 'dense-explain', dir: '.obsidian/plugins/dense-explain', version: '0.1.0' });
  plugin._data = { depth: 2 };
  await plugin.onload();

  assert.equal(plugin.settings.depth, 2);
  assert.equal(plugin.settings.math, true);
  assert.equal(plugin.settings.indexPage, true);
  assert.equal(plugin.settings.onboarded, false);
});

test('pluginDir resolves through the manifest and the adapter', async () => {
  const app = makeApp();
  const plugin = new DenseExplainPlugin(app, { id: 'dense-explain', dir: '.obsidian/plugins/dense-explain', version: '0.1.0' });
  await plugin.onload();

  assert.equal(plugin.pluginDir().replace(/\\/g, '/'), 'C:/vault/.obsidian/plugins/dense-explain');
  assert.match(plugin.runtimeRoot().replace(/\\/g, '/'), /\.obsidian\/plugins\/dense-explain\/runtime$/);
});

test('open notes get a header button next to the view toggle', async () => {
  const file = new TFile('笔记/A.md');
  const view = new MarkdownView(file);
  const app = makeApp({ leaves: [{ view }] });
  const plugin = new DenseExplainPlugin(app, { id: 'dense-explain', dir: '.obsidian/plugins/dense-explain', version: '0.1.0' });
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
