/**
 * Maps the bare `obsidian` import to a stub so the pipeline can be tested with
 * plain `node --test`. Node exposes hooks through `module.register`.
 */
export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'obsidian') {
    return nextResolve(new URL('../test/obsidian-stub.mjs', import.meta.url).href, context);
  }
  return nextResolve(specifier, context);
}
