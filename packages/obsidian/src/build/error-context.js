/**
 * Turns an MDX compile error into something pointing at the note.
 *
 * The error's line numbers refer to the generated MDX, which is not the file
 * the writer is looking at. The generated line still contains the offending
 * text though, so the longest word/Chinese run from that line is looked up in
 * the note. That is enough to say "第 42 行：端口利用率 <80%…" instead of a
 * parser message with an offset into a file that does not exist on disk.
 */

const TOKEN = /[^\s<>{}"'`=()[\]]{3,}/g;

/**
 * @param {Error & {line?:number, mdx?:string}} error
 * @param {string} markdown Source note text
 */
export function explainCompileError(error, markdown) {
  const reason = error?.reason || error?.message || String(error);
  const mdxLine = error?.mdx && error?.line ? error.mdx.split('\n')[error.line - 1] : '';
  if (!mdxLine || !markdown) return { reason, noteLine: null, noteText: '' };

  const candidates = (mdxLine.match(TOKEN) || [])
    .sort((a, b) => b.length - a.length)
    .slice(0, 4);
  const lines = String(markdown).split('\n');
  for (const candidate of candidates) {
    const index = lines.findIndex(line => line.includes(candidate));
    if (index !== -1) {
      return {
        reason,
        noteLine: index + 1,
        noteText: lines[index].trim().slice(0, 160)
      };
    }
  }
  return { reason, noteLine: null, noteText: '' };
}
