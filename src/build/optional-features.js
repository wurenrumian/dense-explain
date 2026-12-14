/**
 * Swaps optional renderers for stubs when the document never uses them.
 *
 * KaTeX is the dependency whose transform cost and payload dominate a build:
 * ~60 woff2 files that vite-plugin-singlefile base64-inlines into every page
 * (~1.4 MB). Pele — the Mermaid-syntax renderer behind <Mermaid> — ships inline
 * by default, but a page with no diagram should still not carry it. A page with
 * no <Mermaid> or <Math> pays for neither.
 *
 * The CLI computes `detectFeatures(source)` and passes the result as the
 * `__ATLAS_FEATURES__` define; without it (e.g. the repository's own build) every
 * feature stays enabled and behaviour is unchanged.
 *
 * The Obsidian runtime (packages/runtime) builds the same renderer once for many
 * documents, so it pins a fixed feature set instead of detecting per page.
 */
const OPTIONAL_FEATURES = {
  pele: { feature: 'pele', stub: 'pele' },
  katex: { feature: 'math', stub: 'katex' },
  'katex/dist/katex.min.css': { feature: 'math', stub: 'katex-css' }
};

const FEATURE_STUBS = {
  pele: `function render() {
  throw new Error('Pele is not bundled in this build: the document has no <Mermaid>.');
}
export { render };
export default { render };
`,
  katex: `const katex = {
  renderToString() {
    throw new Error('KaTeX is not bundled in this build: the document has no <Math>.');
  },
};
export default katex;
`,
  // The stylesheet stub is intentionally empty: dropping it is what removes the
  // base64-inlined KaTeX woff2 payload from the page.
  'katex-css': ''
};

export function optionalFeatures() {
  let enabled = { math: true, pele: true };
  return {
    name: 'concept-atlas-optional-features',
    enforce: 'pre',
    configResolved(config) {
      // Reset per resolution: one process may run several builds (the CLI's
      // batch mode) and each must not inherit the previous build's flags.
      enabled = { math: true, pele: true };
      const raw = (config.define || {}).__ATLAS_FEATURES__;
      if (typeof raw === 'string') {
        try {
          enabled = { math: true, pele: true, ...JSON.parse(raw) };
        } catch {
          enabled = { math: true, pele: true };
        }
      }
    },
    resolveId(source) {
      const entry = OPTIONAL_FEATURES[source];
      if (!entry || enabled[entry.feature] !== false) return null;
      return `\0atlas-stub:${entry.stub}`;
    },
    load(id) {
      if (!id.startsWith('\0atlas-stub:')) return null;
      const stub = id.slice('\0atlas-stub:'.length);
      return Object.hasOwn(FEATURE_STUBS, stub) ? FEATURE_STUBS[stub] : null;
    }
  };
}
