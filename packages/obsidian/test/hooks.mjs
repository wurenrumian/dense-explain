/**
 * Maps the bare `obsidian` import to a stub so the pipeline can be tested with
 * plain `node --test`, and resolves the `@de/` shared-source alias (mirroring
 * the esbuild alias in `esbuild.config.mjs`). Node exposes hooks through
 * `module.register`.
 */
const srcRoot = new URL('../../../src/', import.meta.url);

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'obsidian') {
    return nextResolve(new URL('../test/obsidian-stub.mjs', import.meta.url).href, context);
  }
  if (specifier.startsWith('@de/')) {
    return nextResolve(new URL(specifier.slice('@de/'.length), srcRoot).href, context);
  }
  return nextResolve(specifier, context);
}
