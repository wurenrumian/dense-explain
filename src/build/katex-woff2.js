/**
 * Strips the woff/ttf fallbacks from KaTeX's @font-face src lists, keeping
 * woff2. Every modern browser supports woff2, so the other two copies (~900 KB
 * as base64) are dead weight in every math page.
 */
export function katexWoff2Only() {
  return {
    name: 'dense-explain-katex-woff2',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('katex.min.css')) return null;
      const stripped = code.replace(/,url\([^)]*?\.(?:woff|ttf)\)\s*format\([^)]*\)/g, '');
      return stripped === code ? null : { code: stripped, map: null };
    }
  };
}
