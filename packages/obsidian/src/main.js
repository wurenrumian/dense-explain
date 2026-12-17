import path from 'node:path';
import fs from 'node:fs/promises';
import { MarkdownView, Notice, Plugin } from 'obsidian';
import { DEFAULT_SETTINGS } from './settings.js';
import { DenseExplainSettingTab } from './settings-tab.js';
import { buildProject } from './build/project.js';
import { openPage, openFolder, closeOutputServers } from './open/browser.js';
import { inlinePage, exportBundle } from './build/export.js';
import { runDiagnostics } from './diagnostics.js';
import { explainCompileError } from './build/error-context.js';
import { OnboardingModal, FailureModal, CleanupModal } from './ui.js';
import { reconcileOutput, scanOutput, removeOutputFiles, pruneAssets } from './build/reconcile.js';
import { resolveOutputDir, migrateLegacyOutput } from './output-dir.js';
import { isNote } from './vault/lookup.js';
import { MDX_VIEW_TYPE, MdxFileView } from './mdx/view.js';

/**
 * Obsidian front end for dense-explain.
 *
 * The heavy lifting lives outside this file on purpose: `build/project.js`
 * converts notes, `render/*` is platform-free, and this plugin only maps vault
 * objects, menus and settings onto them.
 */
export default class DenseExplainPlugin extends Plugin {
  settings = { ...DEFAULT_SETTINGS };
  #busy = false;
  /** Views that already carry the header button. */
  #decorated = new WeakSet();

  async onload() {
    await this.loadSettings();
    // Open `.mdx` in our source/reading view: reading hides component tags and
    // renders Markdown-friendly forms; source keeps the real file editable.
    this.registerView(MDX_VIEW_TYPE, leaf => new MdxFileView(leaf, this));
    this.registerExtensions(['mdx'], MDX_VIEW_TYPE);
    // Stop any loopback static servers when the plugin is disabled/reloaded.
    this.register(() => closeOutputServers());
    // One-time move of the old temp/cache default output when the user has not
    // configured an explicit output directory.
    if (typeof this.app.vault?.adapter?.exists === 'function') {
      const migrated = await migrateLegacyOutput({ settings: this.settings, app: this.app }).catch(
        () => null
      );
      if (migrated?.moved) {
        console.log(`dense-explain: 输出目录已从 ${migrated.from} 迁移到 ${migrated.to}`);
      }
    }

    this.addRibbonIcon('file-code', 'Dense Explain：在浏览器打开当前笔记', () => {
      this.openActiveNote();
    });

    // A button in the note header, next to Obsidian's own read/edit toggle:
    // the page belongs to the note being read, so that is where it is wanted.
    this.app.workspace.onLayoutReady(() => this.attachNoteActions());
    this.registerEvent(this.app.workspace.on('layout-change', () => this.attachNoteActions()));

    this.addCommand({
      id: 'open-current',
      name: '在浏览器打开当前笔记',
      editorCallback: () => this.openActiveNote()
    });

    this.addCommand({
      id: 'open-file',
      name: '在浏览器打开此笔记',
      checkCallback: checking => {
        const file = this.app.workspace.getActiveFile();
        if (!isNote(file)) return false;
        if (!checking) this.openNote(file);
        return true;
      }
    });

    this.addCommand({
      id: 'export-current',
      name: '导出单文件 HTML（可分发）',
      checkCallback: checking => {
        const file = this.app.workspace.getActiveFile();
        if (!isNote(file)) return false;
        if (!checking) this.exportNote(file);
        return true;
      }
    });

    this.addCommand({
      id: 'export-bundle',
      name: '打包导出（入口页 + 跟随页 + 附件）',
      checkCallback: checking => {
        const file = this.app.workspace.getActiveFile();
        if (!isNote(file)) return false;
        if (!checking) this.exportBundle(file);
        return true;
      }
    });

    this.addCommand({
      id: 'open-output',
      name: '打开输出目录',
      callback: () => {
        const opened = openFolder(this.outputDir());
        if (!opened.ok) new Notice(`Dense Explain：打不开目录（${opened.error}）`, 6000);
      }
    });

    this.addCommand({
      id: 'diagnose',
      name: '运行环境自检',
      callback: () => this.showOnboarding({ firstRun: false })
    });

    this.addCommand({
      id: 'rebuild-current',
      name: '强制重建当前笔记（忽略缓存）',
      checkCallback: checking => {
        const file = this.app.workspace.getActiveFile();
        if (!isNote(file)) return false;
        if (!checking) this.openNote(file, { force: true });
        return true;
      }
    });

    this.addCommand({
      id: 'reconcile',
      name: '对齐输出目录里的链接',
      callback: () => this.reconcile({ silent: false })
    });

    this.addCommand({
      id: 'clean-output',
      name: '清理输出目录',
      callback: () => this.cleanOutput()
    });

    // File explorer, tab header and other file menus all arrive here.
    this.registerEvent(
      this.app.workspace.on('file-menu', (menu, file) => {
        if (!isNote(file)) return;
        menu.addItem(item =>
          item
            .setTitle('Dense Explain：在浏览器打开')
            .setIcon('file-code')
            .onClick(() => this.openNote(file))
        );
      })
    );

    this.registerEvent(
      this.app.workspace.on('editor-menu', (menu, _editor, view) => {
        const file = view?.file;
        if (!isNote(file)) return;
        menu.addItem(item =>
          item
            .setTitle('Dense Explain：在浏览器打开')
            .setIcon('file-code')
            .onClick(() => this.openNote(file))
        );
      })
    );

    this.addSettingTab(new DenseExplainSettingTab(this.app, this));

    // First run: show the checklist instead of waiting for a click that may
    // fail silently. Layout must be ready for `getActiveFile()` to mean
    // something.
    this.app.workspace.onLayoutReady(() => {
      if (!this.settings.onboarded) this.showOnboarding({ firstRun: true });
    });
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  /**
   * Puts the button on every open note. Obsidian creates views whenever it
   * likes (new tab, split, restored layout), so this also runs on layout
   * changes; the WeakSet stops a view from collecting duplicates.
   */
  attachNoteActions() {
    this.app.workspace.iterateAllLeaves(leaf => this.attachNoteAction(leaf.view));
  }

  attachNoteAction(view) {
    if (this.#decorated.has(view)) return;
    const isMdxView =
      typeof view?.getViewType === 'function' && view.getViewType() === MDX_VIEW_TYPE;
    if (!(view instanceof MarkdownView) && !isMdxView) return;
    if (typeof view.addAction !== 'function') return;
    this.#decorated.add(view);
    const button = view.addAction('file-code', 'Dense Explain：在浏览器打开', () => {
      const file = view.file;
      if (isNote(file)) this.openNote(file);
      else this.openActiveNote();
    });
    // addAction returns the button element and Obsidian has no public
    // View.removeAction API, so detach the element on unload ourselves.
    this.register(() => {
      try {
        if (button && typeof button.remove === 'function') button.remove();
        else if (button && typeof button.detach === 'function') button.detach();
        else if (button && typeof view.removeAction === 'function') view.removeAction(button);
      } catch {
        // The view was already torn down; its header went with it.
      }
    });
  }

  /** Output directory: resolved from the setting against the vault root. */
  outputDir() {
    return resolveOutputDir(this.settings.outputDir, this.app);
  }

  /**
   * Absolute path of the plugin directory.
   *
   * `__dirname` does not exist in Obsidian's plugin host, so the folder comes
   * from the manifest and the vault adapter (which knows about mounts).
   */
  pluginDir() {
    const dir = this.manifest.dir || `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
    const adapter = this.app.vault.adapter;
    if (typeof adapter.getFullPath === 'function') return adapter.getFullPath(dir);
    if (adapter.basePath) return path.join(adapter.basePath, dir);
    return null;
  }

  runtimeRoot() {
    const dir = this.pluginDir();
    return dir ? path.join(dir, 'runtime') : null;
  }

  showOnboarding({ firstRun }) {
    const active = this.app.workspace.getActiveFile();
    const canTry = isNote(active);
    new OnboardingModal(this.app, {
      firstRun,
      runChecks: () =>
        runDiagnostics({
          app: this.app,
          settings: this.settings,
          pluginDir: this.pluginDir(),
          runtimeRoot: this.runtimeRoot(),
          outputDir: this.outputDir()
        }),
      onTryNote: canTry ? () => this.openNote(active) : null,
      onClose: async () => {
        if (!this.settings.onboarded) {
          this.settings.onboarded = true;
          await this.saveSettings();
        }
      }
    }).open();
  }

  openActiveNote() {
    const file = this.app.workspace.getActiveFile();
    if (!isNote(file)) {
      new Notice('Dense Explain：当前不是 Markdown / MDX 笔记');
      return;
    }
    this.openNote(file);
  }

  async openNote(file, options = {}) {
    const result = await this.build(file, options);
    if (!result) return;
    if (!this.settings.openAfterBuild) {
      new Notice(`Dense Explain：已生成 ${result.pages.length} 个页面`);
      return;
    }
    const opened = await openPage(result.entryPath, this.settings);
    if (!opened.ok) {
      new FailureModal(this.app, {
        title: '打不开浏览器',
        message: opened.error,
        details: `候选路径：${this.settings.browserPath || '未设置'}`
      }).open();
    }
  }

  /** Refreshes pages whose `obsidian://` gaps can now point at a page. */
  async reconcile({ silent = true, runtimeRoot = null } = {}) {
    try {
      const root = runtimeRoot || this.runtimeRoot();
      if (!root) return;
      const result = await reconcileOutput({
        app: this.app,
        settings: this.settings,
        outDir: this.outputDir(),
        runtimeRoot: root,
        runtimeVersion: this.manifest.version
      });
      if (!silent || result.rebuilt.length) {
        const pending = result.pending ? `，${result.pending} 个留待下次` : '';
        new Notice(`Dense Explain：对齐了 ${result.rebuilt.length} 个页面${pending}`);
      }
    } catch (error) {
      console.error('dense-explain reconcile failed', error);
      if (!silent) new Notice(`Dense Explain 对齐失败：${error.message}`, 8000);
    }
  }

  async cleanOutput() {
    try {
      const scan = await scanOutput({ app: this.app, outDir: this.outputDir() });
      new CleanupModal(this.app, {
        orphans: scan.orphans,
        unknown: scan.unknown,
        onConfirm: async () => {
          const removed = await removeOutputFiles(
            this.outputDir(),
            scan.orphans.map(item => item.name)
          );
          const assets = await pruneAssets(this.outputDir());
          new Notice(`Dense Explain：删除了 ${removed} 个孤儿页、${assets} 个无用附件`);
        }
      }).open();
    } catch (error) {
      new Notice(`Dense Explain 清理失败：${error.message}`, 8000);
    }
  }

  async exportNote(file) {
    const result = await this.build(file);
    if (!result) return;
    const html = await inlinePage({ outDir: this.outputDir(), file: result.entryPath });
    const standalonePath = result.entryPath.replace(/\.html$/, '.standalone.html');
    await fs.writeFile(standalonePath, html);
    new Notice(
      `Dense Explain：已导出 ${path.basename(standalonePath)}（仅入口页，跨页链接不可用）`,
      6000
    );
  }

  /** Entry page plus every page this build generated, as one zip. */
  async exportBundle(file) {
    const result = await this.build(file);
    if (!result) return;
    const name = path.basename(result.entryPath, '.html');
    const bundle = await exportBundle({
      outDir: this.outputDir(),
      slugs: result.pages.map(page => page.slug),
      name
    });
    new Notice(
      `Dense Explain：已打包 ${bundle.files} 个文件（${Math.round(bundle.bytes / 1024)} KB）到 ${path.basename(bundle.path)}`,
      8000
    );
  }

  /**
   * Converts a note and reports what happened. Returns null when another build
   * is already running (a second click while the first is still working).
   */
  async build(file, { force = false } = {}) {
    if (this.#busy) {
      new Notice('Dense Explain：正在生成，请稍候');
      return null;
    }
    this.#busy = true;
    const progress = new Notice('Dense Explain：正在生成页面…', 0);
    try {
      const runtimeRoot = this.runtimeRoot();
      if (!runtimeRoot) throw new Error('无法定位插件目录（manifest.dir 缺失）');
      const result = await buildProject({
        app: this.app,
        settings: this.settings,
        entryFile: file,
        outDir: this.outputDir(),
        runtimeRoot,
        runtimeVersion: this.manifest.version,
        force: force || !this.settings.skipUnchanged
      });
      if (!this.settings.onboarded) {
        this.settings.onboarded = true;
        await this.saveSettings();
      }
      if (result.warnings.length) {
        new Notice(`Dense Explain：${result.warnings[0]}`, 8000);
      } else if (result.pages.every(page => page.skipped)) {
        new Notice('Dense Explain：页面已是最新', 2500);
      }
      if (this.settings.autoReconcile) {
        // Runs after the page is written and before it is opened: the entry
        // page keeps its links, and neighbours whose gaps can now be filled are
        // refreshed once. Bounded, so opening a note never becomes a vault scan.
        await this.reconcile({ silent: true, runtimeRoot });
      }
      return result;
    } catch (error) {
      console.error('dense-explain build failed', error);
      const explained = explainCompileError(error, error.markdown || '');
      const where = explained.noteLine
        ? `第 ${explained.noteLine} 行附近：${explained.noteText}`
        : error.message;
      new FailureModal(this.app, {
        title: '生成失败',
        message: where,
        details: [explained.reason, error.stack].filter(Boolean).join('\n\n')
      }).open();
      return null;
    } finally {
      progress.hide();
      this.#busy = false;
    }
  }
}
