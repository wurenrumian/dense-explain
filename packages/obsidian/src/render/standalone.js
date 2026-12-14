/**
 * Turns a generated page into a single portable file.
 *
 * The normal page loads `runtime/runtime.css` and `runtime/runtime.js` from its
 * directory, which keeps pages tiny but means the HTML alone is not portable.
 * This inlines both, so the result can be mailed or dragged anywhere.
 */
export function inlineRuntime(html, runtime) {
  const css = html.replace(/<link rel="stylesheet" href="[^"]*runtime\.css">/, `<style>${runtime.css}</style>`);
  return css.replace(/<script src="[^"]*runtime\.js"><\/script>/, () => `<script>${runtime.js}</script>`);
}
