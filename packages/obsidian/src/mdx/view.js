/**
 * Custom Obsidian view for `.mdx` files.
 *
 * Reading mode (the default) renders an MDX-friendly Markdown projection, so
 * component tags do not show up as raw JSX. Source mode shows the real file in
 * an editable textarea. A single toggle button in the view header (top-right)
 * switches modes, like Obsidian's own Markdown reading/edit button; it sits
 * next to the Dense Explain action that builds the full page in Chrome.
 */

import { MarkdownRenderer, TextFileView, setIcon } from 'obsidian';
import { mdxToMarkdown } from './reading.js';

export const MDX_VIEW_TYPE = 'dense-explain-mdx';

export class MdxFileView extends TextFileView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.mode = 'reading';
    this.data = '';
    this.renderSeq = 0;
  }

  getViewType() {
    return MDX_VIEW_TYPE;
  }

  getDisplayText() {
    return this.file?.basename || 'MDX';
  }

  getIcon() {
    return 'file-code';
  }

  async onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass('de-mdx-view');

    const body = contentEl.createDiv({ cls: 'de-mdx-body' });
    this.readingEl = body.createDiv({
      cls: 'de-mdx-pane de-mdx-reading markdown-preview-view markdown-rendered'
    });
    this.sourceEl = body.createEl('textarea', {
      cls: 'de-mdx-pane de-mdx-source',
      attr: { spellcheck: 'false', wrap: 'off', 'aria-label': 'MDX 源码' }
    });
    this.sourceEl.addEventListener('input', () => {
      this.data = this.sourceEl.value;
      this.requestSave();
    });

    // One header button (top-right) toggles reading/source, mirroring
    // Obsidian's own note mode toggle instead of taking a row above the page.
    this.modeAction = this.addAction('book-open', '阅读', () => {
      this.setMode(this.mode === 'reading' ? 'source' : 'reading');
    });

    this.applyMode();
    this.updateContent();
  }

  async onClose() {
    this.readingEl?.empty?.();
    this.contentEl.empty();
  }

  getViewData() {
    return this.data ?? '';
  }

  setViewData(data, clear) {
    if (clear) {
      this.data = '';
      this.mode = 'reading';
      this.readingEl?.empty?.();
    }
    this.data = String(data ?? '');
    this.updateContent();
  }

  clear() {
    this.data = '';
    if (this.sourceEl) this.sourceEl.value = '';
    this.readingEl?.empty?.();
  }

  updateContent() {
    if (this.sourceEl && this.sourceEl.value !== this.data) {
      this.sourceEl.value = this.data;
    }
    if (this.mode === 'reading' && this.readingEl) void this.renderReading();
  }

  async renderReading() {
    const el = this.readingEl;
    if (!el) return;
    const seq = (this.renderSeq += 1);
    const markdown = mdxToMarkdown(this.data ?? '');
    el.empty();
    try {
      await MarkdownRenderer.render(this.app, markdown, el, this.file?.path || '', this);
    } catch (error) {
      if (seq !== this.renderSeq) return;
      el.empty();
      el.createEl('p', {
        cls: 'de-mdx-error',
        text: `MDX 阅读视图渲染失败：${error?.message || String(error)}`
      });
    }
  }

  setMode(mode) {
    if (mode !== 'reading' && mode !== 'source') return;
    if (this.mode === mode) return;
    this.mode = mode;
    this.applyMode();
    if (mode === 'reading') {
      void this.renderReading();
    } else if (this.sourceEl) {
      this.sourceEl.value = this.data ?? '';
    }
  }

  applyMode() {
    if (this.readingEl) {
      this.readingEl.classList.toggle('is-hidden', this.mode !== 'reading');
      this.readingEl.setAttr?.('aria-hidden', this.mode !== 'reading' ? 'true' : 'false');
    }
    if (this.sourceEl) {
      this.sourceEl.classList.toggle('is-hidden', this.mode !== 'source');
      this.sourceEl.setAttr?.('aria-hidden', this.mode !== 'source' ? 'true' : 'false');
    }
    this.updateModeAction();
  }

  updateModeAction() {
    const action = this.modeAction;
    if (!action) return;
    // Show the mode the button switches *to*, as native Obsidian does.
    const target = this.mode === 'reading' ? 'source' : 'reading';
    const icon = target === 'reading' ? 'book-open' : 'code';
    const label = target === 'reading' ? '阅读' : '源码';
    setIcon(action, icon);
    action.setAttribute?.('aria-label', label);
    action.title = label;
  }
}
