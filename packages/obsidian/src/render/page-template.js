/**
 * Page shell for generated notes.
 *
 * Same reading experience as a CLI build (same renderer, same anti-flash
 * appearance boot), but the document is not bundled into the page: the page
 * loads the shared `runtime.js` from its own directory and hands it the
 * pre-compiled MDX module as a string. Copying a page out of the output
 * directory therefore needs the runtime too — the plugin's "export single
 * file" command inlines it for that case.
 */

const FONTS =
  '<link rel="preconnect" href="https://fonts.googleapis.com">\n' +
  '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n' +
  '<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;700&family=Lora:ital,wght@0,500;0,600;0,700;1,400&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Noto+Serif+SC:wght@500;600;700;900&display=swap" rel="stylesheet">';

const SKINS = ['aurora', 'ember', 'verdant', 'sakura', 'noir'];
const STYLES = ['manuscript', 'classic', 'shadcn', 'elastic'];

/**
 * Plugin pages get their own appearance key. Every `file://` page shares one
 * origin, so reusing the CLI's key let a choice made on a CLI page force the
 * plugin's pages to light/dark instead of following the system.
 */
const APPEARANCE_KEY = 'dense_explain_obsidian_appearance';

/**
 * Bumped when the page shell or the page compilation pipeline changes in a way
 * that must invalidate pages that are otherwise unchanged. The fingerprint in
 * `build/page-meta.js` includes it.
 */
export const PAGE_TEMPLATE_VERSION = 5;

/**
 * Obsidian pages keep a single reading column. Tables that the Markdown
 * converter marks `wide` still scroll inside the column rather than letting
 * one table widen the whole section.
 */
const PAGE_CSS = `<style>
.continuous-section.continuous-section-wide {
  width: auto;
  margin-left: 0;
}
</style>`;

/**
 * Applies the stored appearance before first paint so the page never flashes
 * the wrong theme; falls back to the plugin's configured defaults.
 */
function appearanceBoot({ skin, mode, style }) {
  return `<script>
(function () {
  var doc = document.documentElement;
  var stored = null;
  try { stored = JSON.parse(localStorage.getItem(${JSON.stringify(APPEARANCE_KEY)}) || 'null'); } catch (e) {}
  var skin = ${JSON.stringify(skin)};
  var mode = ${JSON.stringify(mode)};
  var style = ${JSON.stringify(style)};
  var skins = ${JSON.stringify(SKINS)};
  var styles = ${JSON.stringify(STYLES)};
  var systemDark = false;
  try { systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches; } catch (e) {}
  if (!(mode === 'light' || mode === 'dark' || mode === 'system')) mode = 'system';
  if (stored && (stored.mode === 'light' || stored.mode === 'dark' || stored.mode === 'system')) mode = stored.mode;
  if (stored && skins.indexOf(stored.skin) >= 0) skin = stored.skin;
  if (stored && styles.indexOf(stored.style) >= 0) style = stored.style;
  doc.setAttribute('data-skin', skin);
  doc.setAttribute('data-theme', mode === 'system' ? (systemDark ? 'dark' : 'light') : mode);
  doc.setAttribute('data-style', style);
})();
</script>`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * JSON that is safe inside a <script> element: `<` and the two line separators
 * are escaped, so a document containing `</script>` or U+2028 cannot break out.
 */
function scriptSafeJson(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * @param {object} page
 * @param {string} page.code Compiled MDX function body
 * @param {string} page.title
 * @param {'lite'|'mermaid'} page.flavour Which prebuilt runtime to load
 * @param {{skin:string,mode:string,style:string}} page.defaults
 * @param {string} [page.runtimeHref] Relative URL of the runtime directory
 * @param {string} [page.inlineRuntime] When set, `{js, css}` are inlined (export mode)
 */
export function renderPage({
  code,
  title,
  flavour,
  defaults,
  runtimeHref = '.',
  inlineRuntime = null,
  source = '',
  fingerprint = ''
}) {
  const cssHref = `${runtimeHref}/runtime.css`;
  const jsHref = `${runtimeHref}/runtime.js`;
  const headAssets = inlineRuntime
    ? `<style>${inlineRuntime.css}</style>`
    : `<link rel="stylesheet" href="${escapeHtml(cssHref)}">`;
  const bodyAssets = inlineRuntime
    ? `<script>${inlineRuntime.js}</script>`
    : `<script src="${escapeHtml(jsHref)}"></script>`;

  return `<!doctype html>
<html lang="zh-CN" data-carrier="scroll" data-flavour="${flavour}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
${
  source
    ? `<meta name="dense-explain-source" content="${escapeHtml(source)}">\n<meta name="dense-explain-hash" content="${escapeHtml(fingerprint)}">\n`
    : ''
}<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Ctext y='.9em' font-size='90'%3E%F0%9F%93%83%3C/text%3E%3C/svg%3E">
<title>${escapeHtml(title)}</title>
${appearanceBoot(defaults)}
${FONTS}
${headAssets}
${PAGE_CSS}
</head>
<body>
<div id="root"></div>
${bodyAssets}
<script type="application/json" id="de-doc-code">${scriptSafeJson(String(code))}</script>
<script>
(function () {
  var node = document.getElementById('de-doc-code');
  DenseExplain.mount(JSON.parse(node.textContent), { defaultMode: ${JSON.stringify(defaults.mode)}, appearanceStorageKey: ${JSON.stringify(APPEARANCE_KEY)}, showModeOptions: true });
})();
</script>
</body>
</html>
`;
}
