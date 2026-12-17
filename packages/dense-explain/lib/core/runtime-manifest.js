/**
 * Prebuilt runtime manifest and feature selection.
 *
 * Kept dependency-free so shells, bundler configs and the preview server can
 * ask which runtime files a document needs without importing the MDX compiler.
 */

export const RUNTIME_ALL_FILES = ['core.js', 'core.css', 'math.js', 'math.css', 'pele.js'];

/** Logical flavour label for metadata (`data-flavour`). */
export function runtimeFlavour(features = {}) {
  const math = Boolean(features.math);
  const pele = Boolean(features.pele);
  if (math && pele) return 'full';
  if (math) return 'math';
  if (pele) return 'mermaid';
  return 'lite';
}

/**
 * Ordered list of modular runtime assets needed for a document's features.
 * Addon scripts (`math.js`, `pele.js`) always load before `core.js` so
 * `globalThis.__DE_ADDONS__` is ready before `DenseExplain.mount()` runs.
 */
export function runtimeFilesForFeatures(features = {}) {
  const math = Boolean(features.math);
  const pele = Boolean(features.pele);
  return {
    css: ['core.css', ...(math ? ['math.css'] : [])],
    js: [...(math ? ['math.js'] : []), ...(pele ? ['pele.js'] : []), 'core.js']
  };
}
