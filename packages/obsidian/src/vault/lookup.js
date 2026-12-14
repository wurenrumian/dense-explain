/**
 * Vault lookups behind the dialect rewrite.
 *
 * Everything here needs Obsidian's link index (`metadataCache`): the same
 * `[[Note]]` can mean different files depending on the source note, and
 * Obsidian resolves "shortest path" links by name. The pieces are plain
 * functions so the orchestrator stays testable and the rewrite module never
 * imports `obsidian`.
 */

import { TFile } from 'obsidian';

/** Resolves a wikilink target to a file, honoring Obsidian's link resolution. */
export function resolveFile(app, linkpath, sourcePath) {
  if (!linkpath) {
    // `[[#Heading]]` points inside the current note.
    return app.vault.getAbstractFileByPath(sourcePath) ?? null;
  }
  const direct = app.metadataCache.getFirstLinkpathDest(linkpath, sourcePath);
  if (direct) return direct;
  // Fall back to a case-insensitive suffix match, which also covers attachment
  // paths written relative to the vault root.
  const wanted = linkpath.toLowerCase();
  return (
    app.vault.getFiles().find(file => {
      const path = file.path.toLowerCase();
      return path === wanted || path.endsWith('/' + wanted) || file.basename.toLowerCase() === wanted;
    }) ?? null
  );
}

/** True when a file is a note the renderer can convert. */
export function isNote(file) {
  return file instanceof TFile && file.extension === 'md';
}

/** Obsidian URI, used for links the page cannot follow itself. */
export function obsidianUri(app, file) {
  const vault = app.vault.getName();
  const params = new URLSearchParams({ vault, file: file.path });
  return `obsidian://open?${params.toString()}`;
}

/** Absolute filesystem path for a vault file, or null for non-file adapters. */
export function fullPathFor(app, file) {
  const adapter = app.vault.adapter;
  if (typeof adapter.getFullPath === 'function') return adapter.getFullPath(file.path);
  if (adapter.basePath) return `${adapter.basePath}/${file.path}`;
  return null;
}
