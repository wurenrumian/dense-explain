/**
 * Onboarding and failure screens.
 *
 * Both are plain modals on purpose: plugin messages that vanish after a few
 * seconds are the wrong format for "the first click failed, here is why".
 */

import { Modal, Setting } from 'obsidian';
import { summarize } from './diagnostics.js';

const ICON = { ok: '✓', warn: '!', fail: '✗' };
const CLASS = { ok: 'de-check-ok', warn: 'de-check-warn', fail: 'de-check-fail' };

function renderChecks(container, checks) {
  const list = container.createEl('div', { cls: 'de-checks' });
  for (const check of checks) {
    const row = list.createEl('div', { cls: `de-check ${CLASS[check.status]}` });
    row.createEl('span', { cls: 'de-check-icon', text: ICON[check.status] });
    const body = row.createEl('div', { cls: 'de-check-body' });
    body.createEl('div', { cls: 'de-check-label', text: check.label });
    body.createEl('div', { cls: 'de-check-detail', text: check.detail });
    if (check.status !== 'ok' && check.fix) {
      body.createEl('div', { cls: 'de-check-fix', text: check.fix });
    }
  }
}

export class OnboardingModal extends Modal {
  /**
   * @param {import('obsidian').App} app
   * @param {object} options
   * @param {() => Promise<Array>} options.runChecks
   * @param {() => void} [options.onTryNote]
   * @param {() => void} [options.onClose]
   * @param {boolean} [options.firstRun]
   */
  constructor(app, options) {
    super(app);
    this.options = options;
  }

  async onOpen() {
    await this.render();
  }

  async render() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass('de-onboarding');
    contentEl.createEl('h2', {
      text: this.options.firstRun ? 'Dense Explain 已就绪' : 'Dense Explain 自检'
    });
    contentEl.createEl('p', {
      cls: 'de-intro',
      text: '插件把当前笔记转成 Dense Explain 页面，并在 Chrome 里打开——这样浏览器的 AI 侧栏就能读到你正在看的内容。下面是这台机器上的环境检查。'
    });

    const loading = contentEl.createEl('p', { text: '检查中…' });
    const checks = await this.options.runChecks();
    loading.remove();
    renderChecks(contentEl, checks);

    const summary = contentEl.createEl('p', { cls: 'de-summary' });
    summary.setText(summarize(checks));

    new Setting(contentEl)
      .addButton(button =>
        button.setButtonText('重新检查').onClick(async () => {
          await this.render();
        })
      )
      .addButton(button =>
        button
          .setButtonText('试试当前笔记')
          .setCta()
          .setDisabled(!this.options.onTryNote)
          .onClick(() => {
            this.close();
            this.options.onTryNote?.();
          })
      );
  }

  onClose() {
    this.contentEl.empty();
    this.options.onClose?.();
  }
}

export class CleanupModal extends Modal {
  /**
   * @param {import('obsidian').App} app
   * @param {{orphans:Array<{name:string,source:string}>, unknown:string[], onConfirm:()=>Promise<void>}} options
   */
  constructor(app, options) {
    super(app);
    this.options = options;
  }

  onOpen() {
    const { contentEl } = this;
    const { orphans, unknown } = this.options;
    contentEl.empty();
    contentEl.addClass('de-failure');
    contentEl.createEl('h2', { text: '清理输出目录' });

    if (!orphans.length) {
      contentEl.createEl('p', {
        text: '没有孤儿页面：输出目录里每个页面都还能找到对应的笔记。'
      });
    } else {
      contentEl.createEl('p', {
        text: `下面 ${orphans.length} 个页面对应的笔记已经不在 vault 里（删除、改名或移出）：`
      });
      const list = contentEl.createEl('div', { cls: 'de-checks' });
      for (const item of orphans) {
        const row = list.createEl('div', { cls: 'de-check de-check-warn' });
        row.createEl('span', { cls: 'de-check-icon', text: '✗' });
        const body = row.createEl('div', { cls: 'de-check-body' });
        body.createEl('div', { cls: 'de-check-label', text: item.name });
        body.createEl('div', { cls: 'de-check-detail', text: item.source });
      }
    }

    if (unknown.length) {
      contentEl.createEl('p', {
        cls: 'de-check-detail',
        text: `${unknown.length} 个页面没有来源标记（旧版本生成的），不会被自动删除。`
      });
    }

    new Setting(contentEl)
      .addButton(button => button.setButtonText('关闭').onClick(() => this.close()))
      .addButton(button =>
        button
          .setButtonText(`删除 ${orphans.length} 个孤儿页`)
          .setWarning()
          .setDisabled(!orphans.length)
          .onClick(async () => {
            await this.options.onConfirm();
            this.close();
          })
      );
  }

  onClose() {
    this.contentEl.empty();
  }
}

export class FailureModal extends Modal {
  constructor(app, { title, message, details }) {
    super(app);
    this.title = title;
    this.message = message;
    this.details = details;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass('de-failure');
    contentEl.createEl('h2', { text: this.title });
    contentEl.createEl('p', { text: this.message });
    if (this.details) {
      const details = contentEl.createEl('details');
      details.createEl('summary', { text: '详细信息' });
      details.createEl('pre', { cls: 'de-details', text: String(this.details) });
    }
    new Setting(contentEl).addButton(button =>
      button
        .setButtonText('关闭')
        .setCta()
        .onClick(() => this.close())
    );
  }

  onClose() {
    this.contentEl.empty();
  }
}
