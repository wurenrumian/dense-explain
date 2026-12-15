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

/** A note view: just enough to accept a header action and report its file. */
export class MarkdownView {
  constructor(file, leaf = null) {
    this.file = file;
    this.leaf = leaf;
    this.actions = [];
    this.removed = [];
  }

  addAction(icon, title, callback) {
    const action = { icon, title, callback };
    // Real Obsidian returns the header button element; detaching it is the
    // only cleanup path because View has no public removeAction method.
    action.remove = () => {
      this.removed.push(action);
      this.actions = this.actions.filter(item => item !== action);
    };
    this.actions.push(action);
    return action;
  }
}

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
    this.cleanups = [];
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

  /** Records teardown callbacks, the way a real plugin would run them. */
  register(callback) {
    this.cleanups.push(callback);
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
