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

class FakeClassList {
  constructor() {
    this.set = new Set();
  }

  add(...names) {
    for (const name of names) this.set.add(name);
  }

  remove(...names) {
    for (const name of names) this.set.delete(name);
  }

  toggle(name, force) {
    const next = force === undefined ? !this.set.has(name) : Boolean(force);
    if (next) this.set.add(name);
    else this.set.delete(name);
    return next;
  }

  contains(name) {
    return this.set.has(name);
  }
}

/** Tiny DOM element fake for testing custom views without Electron. */
export class FakeElement {
  constructor(tag = 'div') {
    this.tagName = tag;
    this.children = [];
    this.attrs = {};
    this.listeners = {};
    this.classList = new FakeClassList();
    this.textContent = '';
    this.value = '';
    this.rendered = null;
    this.sourcePath = '';
  }

  empty() {
    this.children = [];
  }

  addClass(...names) {
    this.classList.add(...names);
  }

  setAttr(name, value) {
    this.attrs[name] = value;
  }

  _create(tag, options = {}) {
    if (typeof options === 'string') options = { cls: options };
    const el = new FakeElement(tag);
    if (options.cls) el.classList.add(...String(options.cls).split(/\s+/).filter(Boolean));
    if (options.text != null) el.textContent = String(options.text);
    if (options.attr) Object.assign(el.attrs, options.attr);
    if (options.value !== undefined) el.value = options.value;
    this.children.push(el);
    return el;
  }

  createDiv(options) {
    return this._create('div', options);
  }

  createSpan(options) {
    return this._create('span', options);
  }

  createEl(tag, options) {
    return this._create(tag, options);
  }

  addEventListener(type, callback) {
    (this.listeners[type] ||= []).push(callback);
  }

  trigger(type, event = {}) {
    for (const callback of this.listeners[type] || []) callback(event);
  }

  click() {
    this.trigger('click');
  }
}

/** View base with the pieces MdxFileView and its header action use. */
export class TextFileView {
  constructor(leaf) {
    this.leaf = leaf;
    this.app = leaf?.app ?? null;
    this.file = leaf?.file ?? null;
    this.data = '';
    this.contentEl = new FakeElement('div');
    this.actions = [];
    this.removed = [];
    this.saved = 0;
  }

  getViewType() {
    return 'text-file-view';
  }

  getDisplayText() {
    return this.file?.basename ?? '';
  }

  getIcon() {
    return 'file';
  }

  addAction(icon, title, callback) {
    // Real Obsidian returns the header button element itself.
    const action = {
      icon,
      title,
      callback,
      attrs: {},
      classList: new FakeClassList(),
      setAttribute(name, value) {
        this.attrs[name] = value;
      }
    };
    action.remove = () => {
      this.removed.push(action);
      this.actions = this.actions.filter(item => item !== action);
    };
    this.actions.push(action);
    return action;
  }

  requestSave() {
    this.saved += 1;
  }

  getViewData() {
    return this.data;
  }

  setViewData() {}

  clear() {}
}

/** Header action buttons update their icon through Obsidian's setIcon helper. */
export function setIcon(el, icon) {
  el.icon = icon;
}

export class MarkdownRenderer {
  static async render(app, markdown, el, sourcePath, _component) {
    el.rendered = markdown;
    el.sourcePath = sourcePath;
  }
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
    this.registeredExtensions = [];
    this.registeredViews = [];
    this._data = null;
  }

  registerExtensions(extensions, viewType) {
    this.registeredExtensions.push({ extensions, viewType });
  }

  registerView(type, creator) {
    this.registeredViews.push({ type, creator });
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
    this.contentEl = {
      empty() {},
      createEl: () => ({ createEl: () => ({}), setText() {} }),
      addClass() {}
    };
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
