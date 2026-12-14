/**
 * Just enough of Obsidian's API for the plugin's build pipeline to run under
 * `node --test`: the modules that decide link behaviour must be testable
 * without launching the app.
 */

export class TAbstractFile {
  constructor(pathValue) {
    this.path = pathValue;
    this.name = pathValue.split('/').pop();
    this.parent = null;
  }

  get basename() {
    return this.name.replace(/\.[^.]+$/, '');
  }

  get extension() {
    const match = this.name.match(/\.([^.]+)$/);
    return match ? match[1] : '';
  }
}

export class TFile extends TAbstractFile {}

export class TFolder extends TAbstractFile {}

export class Notice {
  constructor(message) {
    this.message = message;
  }

  hide() {}
}

/** Records everything a plugin registers, for the glue-layer smoke test. */
export class Plugin {
  constructor(app, manifest) {
    this.app = app;
    this.manifest = manifest;
    this.commands = [];
    this.ribbonIcons = [];
    this.settingTabs = [];
    this.events = [];
    this._data = null;
  }

  addCommand(command) {
    this.commands.push(command);
    return command;
  }

  addRibbonIcon(icon, title, callback) {
    this.ribbonIcons.push({ icon, title, callback });
    return {};
  }

  addSettingTab(tab) {
    this.settingTabs.push(tab);
  }

  registerEvent(event) {
    this.events.push(event);
  }

  registerDomEvent() {}

  async loadData() {
    return this._data;
  }

  async saveData(data) {
    this._data = data;
  }
}

export class PluginSettingTab {
  constructor(app, plugin) {
    this.app = app;
    this.plugin = plugin;
    this.containerEl = { empty() {}, createEl: () => ({}) };
  }
}

class Chain {
  constructor() {
    return new Proxy(this, {
      get: (target, key) => (key in target ? target[key] : () => new Chain())
    });
  }
}

export class Setting extends Chain {}
export class Modal extends Chain {
  constructor(app) {
    super();
    this.app = app;
    this.contentEl = { empty() {}, createEl: () => ({ createEl: () => ({}), setText() {} }), addClass() {} };
  }

  open() {
    this.onOpen?.();
  }

  close() {
    this.onClose?.();
  }
}

export const Platform = {
  isDesktopApp: true,
  isMobile: false,
  isWin: process.platform === 'win32',
  isMac: process.platform === 'darwin',
  isLinux: process.platform === 'linux'
};
