import { PluginSettingTab, Setting } from 'obsidian';
import { BROWSER_OPTIONS, MODE_OPTIONS, SKIN_OPTIONS, STYLE_OPTIONS } from './settings.js';
import { resolveOutputDir } from './output-dir.js';

export class DenseExplainSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl('h2', { text: 'Dense Explain' });

    new Setting(containerEl)
      .setName('运行环境自检')
      .setDesc('检查运行时文件、输出目录、浏览器，以及当前笔记里的已知限制。')
      .addButton(button =>
        button.setButtonText('运行自检').onClick(() => {
          this.plugin.showOnboarding({ firstRun: false });
        })
      );

    const defaultDir = resolveOutputDir('', this.app);
    new Setting(containerEl)
      .setName('输出目录')
      .setDesc(
        `生成的 HTML 与 runtime 放在这里。留空 = 仓库根目录下的 .dense-explain（${defaultDir}）；也可填相对仓库的路径（如 dense-explain-out）或绝对路径。`
      )
      .addText(text =>
        text
          .setPlaceholder(`留空 = ${defaultDir}`)
          .setValue(this.plugin.settings.outputDir)
          .onChange(async value => {
            this.plugin.settings.outputDir = value.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('打开 HTML 的浏览器')
      .setDesc('生成后的页面默认用 Chrome 打开（自动查找；找不到时回退系统默认浏览器）；Chrome 才有 Gemini 侧栏。')
      .addDropdown(dropdown => {
        for (const option of BROWSER_OPTIONS) dropdown.addOption(option.id, option.label);
        dropdown.setValue(this.plugin.settings.browser).onChange(async value => {
          this.plugin.settings.browser = value;
          await this.plugin.saveSettings();
          this.display();
        });
      });

    if (this.plugin.settings.browser === 'custom') {
      new Setting(containerEl)
        .setName('浏览器路径')
        .setDesc('自定义浏览器可执行文件的绝对路径。')
        .addText(text =>
          text
            .setPlaceholder('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
            .setValue(this.plugin.settings.browserPath)
            .onChange(async value => {
              this.plugin.settings.browserPath = value.trim();
              await this.plugin.saveSettings();
            })
        );
    }

    new Setting(containerEl)
      .setName('通过本地服务打开')
      .setDesc(
        '在 127.0.0.1 启动只读静态服务再打开页面，让 Chrome 的 Gemini 侧栏能把页面当普通网页读取；关闭则直接用 file:// 打开。'
      )
      .addToggle(toggle =>
        toggle.setValue(this.plugin.settings.serveLocally !== false).onChange(async value => {
          this.plugin.settings.serveLocally = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('跟随双链深度')
      .setDesc('0 = 只转当前笔记；1 = 连同直接链接到的笔记一起生成；最多 3。超出深度的链接指回 Obsidian。')
      .addSlider(slider =>
        slider
          .setLimits(0, 3, 1)
          .setValue(this.plugin.settings.depth)
          .setDynamicTooltip()
          .onChange(async value => {
            this.plugin.settings.depth = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('配色')
      .addDropdown(dropdown => {
        for (const skin of SKIN_OPTIONS) dropdown.addOption(skin, skin);
        dropdown.setValue(this.plugin.settings.skin).onChange(async value => {
          this.plugin.settings.skin = value;
          await this.plugin.saveSettings();
        });
      });

    new Setting(containerEl)
      .setName('明暗')
      .addDropdown(dropdown => {
        for (const mode of MODE_OPTIONS) dropdown.addOption(mode, mode);
        dropdown.setValue(this.plugin.settings.mode).onChange(async value => {
          this.plugin.settings.mode = value;
          await this.plugin.saveSettings();
        });
      });

    new Setting(containerEl)
      .setName('组件风格')
      .addDropdown(dropdown => {
        for (const style of STYLE_OPTIONS) dropdown.addOption(style, style);
        dropdown.setValue(this.plugin.settings.style).onChange(async value => {
          this.plugin.settings.style = value;
          await this.plugin.saveSettings();
        });
      });

    new Setting(containerEl)
      .setName('渲染公式')
      .setDesc('把 $…$ 与 $$…$$ 转成公式组件（需要含 KaTeX 的 runtime，首次使用会多复制约 2 MB）。')
      .addToggle(toggle =>
        toggle.setValue(this.plugin.settings.math).onChange(async value => {
          this.plugin.settings.math = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('只保真排版')
      .setDesc('关闭表格/列表等结构升级，按原样排版。')
      .addToggle(toggle =>
        toggle.setValue(this.plugin.settings.plain).onChange(async value => {
          this.plugin.settings.plain = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('生成后自动打开')
      .addToggle(toggle =>
        toggle.setValue(this.plugin.settings.openAfterBuild).onChange(async value => {
          this.plugin.settings.openAfterBuild = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('保留上次生成的文件')
      .setDesc('关闭后每次先清空输出目录。')
      .addToggle(toggle =>
        toggle.setValue(this.plugin.settings.keepOutput).onChange(async value => {
          this.plugin.settings.keepOutput = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('跳过未变更的页面')
      .setDesc('输入和设置都没变时直接打开已有页面，不重编译、不重写文件。')
      .addToggle(toggle =>
        toggle.setValue(this.plugin.settings.skipUnchanged).onChange(async value => {
          this.plugin.settings.skipUnchanged = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('生成后自动对齐链接')
      .setDesc('如果输出目录里已经有被链接笔记的页面，重建那些还指着 Obsidian 的旧页面。')
      .addToggle(toggle =>
        toggle.setValue(this.plugin.settings.autoReconcile).onChange(async value => {
          this.plugin.settings.autoReconcile = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('生成目录页')
      .setDesc('在输出目录里维护一个 index.html，列出所有已生成的页面。')
      .addToggle(toggle =>
        toggle.setValue(this.plugin.settings.indexPage).onChange(async value => {
          this.plugin.settings.indexPage = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('清理输出目录')
      .setDesc('删除对应笔记已经不在 vault 里的页面。')
      .addButton(button =>
        button.setButtonText('清理').onClick(() => {
          this.plugin.cleanOutput();
        })
      );
  }
}
