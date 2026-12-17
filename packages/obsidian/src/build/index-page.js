/**
 * A directory page for the output folder.
 *
 * Chrome's address bar is a poor way to find "that page I generated". This
 * gives the folder an entry point: every generated page, newest source path
 * first, with a link that works from `file://` and from a local server.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { readSource } from './page-meta.js';

const escape = value =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export async function writeIndexPage({ outDir }) {
  const names = (await fs.readdir(outDir)).filter(
    name => name.endsWith('.html') && name !== 'index.html' && !name.endsWith('.standalone.html')
  );

  const pages = [];
  for (const name of names) {
    const html = await fs.readFile(path.join(outDir, name), 'utf8').catch(() => '');
    if (!html) continue;
    const title = (html.match(/<title>([\s\S]*?)<\/title>/) || [null, name])[1];
    pages.push({ name, title, source: readSource(html) });
  }
  pages.sort((a, b) => (a.source || a.name).localeCompare(b.source || b.name, 'zh'));

  const rows = pages
    .map(
      page =>
        `      <li><a href="${encodeURI(page.name)}">${escape(page.title)}</a><span>${escape(page.source || '')}</span></li>`
    )
    .join('\n');

  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Dense Explain · 已生成 ${pages.length} 页</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; padding: 48px 24px 96px; font: 15px/1.6 system-ui, "Segoe UI", "PingFang SC", sans-serif; background: #f7f7f8; color: #1d1d1f; }
  @media (prefers-color-scheme: dark) { body { background: #131315; color: #e8e8ea; } }
  main { max-width: 880px; margin: 0 auto; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  p.hint { color: #6b6b70; margin: 0 0 24px; font-size: 13px; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  li { display: flex; flex-direction: column; gap: 2px; padding: 10px 14px; border: 1px solid rgba(128,128,128,0.25); border-radius: 8px; }
  li a { color: inherit; font-weight: 600; text-decoration: none; }
  li a:hover { text-decoration: underline; }
  li span { color: #6b6b70; font-size: 12px; font-family: ui-monospace, monospace; }
</style>
</head>
<body>
<main>
  <h1>Dense Explain</h1>
  <p class="hint">输出目录里的 ${pages.length} 个页面 · 由 Obsidian 插件生成</p>
  <ul>
${rows}
  </ul>
</main>
</body>
</html>
`;
  await fs.writeFile(path.join(outDir, 'index.html'), html);
  return pages.length;
}
