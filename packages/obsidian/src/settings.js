/**
 * Plugin settings.
 *
 * Everything the page needs at generation time lives here: where pages go, who
 * opens them, how far wikilinks are followed, and the baked-in appearance
 * defaults. Nothing is stored inside the vault except the notes themselves.
 */
export const DEFAULT_SETTINGS = {
  /** Absolute, vault-relative or `~/...`; empty means `<vault>/.dense-explain`. */
  outputDir: '',
  /** 'chrome' probes known install paths, 'default' uses the OS handler. */
  browser: 'chrome',
  /** Used when browser is 'custom'. */
  browserPath: '',
  /** Link hops to convert along with the note (0 = only the note itself). */
  depth: 1,
  /** Baked into the page as the initial appearance (readers can still change it). */
  skin: 'aurora',
  mode: 'system',
  style: 'manuscript',
  /** Turn structure upgrades (tables -> DataTable, short lists -> Flow) off. */
  plain: false,
  /** Convert Obsidian `$…$` / `$$…$$` into rendered formulas. */
  math: true,
  /** Open the browser right after building. */
  openAfterBuild: true,
  /** Serve generated pages from 127.0.0.1 instead of file:// (Gemini side panel). */
  serveLocally: true,
  /** Keep generated pages between runs; off = clear the output dir first. */
  keepOutput: true,
  /** Skip rewriting a page when its inputs are unchanged (fingerprint match). */
  skipUnchanged: true,
  /** After a build, refresh pages whose Obsidian fallback links now have a page. */
  autoReconcile: true,
  /** Set once onboarding has been shown (or the first page built). */
  onboarded: false,
  /** Regenerate `index.html` in the output directory after each build. */
  indexPage: true
};

export const SKIN_OPTIONS = ['aurora', 'ember', 'verdant', 'sakura', 'noir'];
export const MODE_OPTIONS = ['system', 'light', 'dark'];
export const STYLE_OPTIONS = ['manuscript', 'classic', 'shadcn', 'elastic'];
export const BROWSER_OPTIONS = [
  { id: 'chrome', label: 'Chrome（自动查找，默认）' },
  { id: 'default', label: '系统默认浏览器' },
  { id: 'custom', label: '自定义可执行文件' }
];
