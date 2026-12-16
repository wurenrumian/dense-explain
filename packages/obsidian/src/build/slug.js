/**
 * One vault-relative path -> one flat file name in the output directory.
 *
 * The output directory is flat on purpose: relative links between pages stay
 * plain (`笔记B.html`), and the whole directory can be moved or served without
 * rewriting anything. Vault folders are folded into the name with `--` so two
 * notes with the same basename cannot collide.
 */
export function slugForVaultPath(vaultPath) {
  return String(vaultPath)
    .replace(/\.mdx?$/i, '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\//g, '--')
    .replace(/[<>:"|?*\u0000-\u001f]/g, '-')
    .replace(/[. ]+$/, '')
    .slice(0, 180);
}

/** Vault-relative path with forward slashes, matching Obsidian's own form. */
export function toVaultPath(file) {
  return String(file.path || file).replace(/\\/g, '/');
}
