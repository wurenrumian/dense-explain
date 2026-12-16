/**
 * Preflight checks for the onboarding screen and the "自检" command.
 *
 * Every check answers one question the first run can fail on: is this the
 * desktop build, are the prebuilt runtimes where the plugin expects them, can
 * we write the output directory, can we launch Chrome. Failures carry a hint,
 * because "something went wrong" is useless the first time you click a menu
 * item.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { Platform } from 'obsidian';
import { chromeCandidates, findChrome } from './open/browser.js';
import { compileNote, compileMdxNote, hasEsmModuleLines } from './render/pipeline.js';
import { explainCompileError } from './build/error-context.js';
import { isNote } from './vault/lookup.js';

const RUNTIME_FILES = ['lite', 'mermaid', 'math', 'full'].flatMap(flavour => [
  path.join(flavour, 'runtime.js'),
  path.join(flavour, 'runtime.css')
]);

async function exists(file) {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

/**
 * @returns {Promise<Array<{id:string,label:string,status:'ok'|'warn'|'fail',detail:string,fix?:string}>>}
 */
export async function runDiagnostics({ app, settings, pluginDir, runtimeRoot, outputDir }) {
  const checks = [];
  const add = (id, label, status, detail, fix) => checks.push({ id, label, status, detail, fix });

  add(
    'desktop',
    '桌面版 Obsidian',
    Platform.isDesktopApp ? 'ok' : 'fail',
    Platform.isDesktopApp ? '桌面环境，可以拉起外部浏览器' : '当前是移动端，插件无法调用 Chrome',
    '本插件只在桌面端可用。'
  );

  const missing = [];
  for (const relative of RUNTIME_FILES) {
    if (!(await exists(path.join(runtimeRoot, relative)))) missing.push(relative);
  }
  add(
    'runtime',
    '预构建渲染器',
    missing.length ? 'fail' : 'ok',
    missing.length
      ? `缺少 ${missing.join('、')}`
      : `lite / mermaid / math / full 四份都在 ${runtimeRoot}（插件目录 ${pluginDir}）`,
    '插件目录缺少 runtime/，重新安装插件（或运行 npm run build:plugin 后复制 dist）。'
  );

  let writable = false;
  let writeError = '';
  try {
    await fs.mkdir(outputDir, { recursive: true });
    const probe = path.join(outputDir, `.de-probe-${process.pid}`);
    await fs.writeFile(probe, 'ok');
    await fs.rm(probe, { force: true });
    writable = true;
  } catch (error) {
    writeError = error.message;
  }
  add(
    'output',
    '输出目录可写',
    writable ? 'ok' : 'fail',
    writable ? outputDir : writeError,
    '在设置里换一个目录：可填相对仓库的路径（如 dense-explain-out）或一个绝对路径。'
  );

  const chrome = findChrome(settings);
  if (settings.browser === 'default') {
    add('browser', '浏览器', 'ok', '使用系统默认浏览器打开', 'Chrome 才有 Gemini 侧栏，改设置里的「打开 HTML 的浏览器」为 Chrome。');
  } else if (chrome) {
    add('browser', '浏览器', 'ok', chrome);
  } else {
    add(
      'browser',
      '浏览器',
      'warn',
      `没有在常见位置找到 Chrome，候选路径：${chromeCandidates().join('、')}`,
      '设置里选「自定义可执行文件」并填 chrome.exe，或改成「系统默认浏览器」。'
    );
  }

  const active = app.workspace.getActiveFile();
  const noteFile = isNote(active);
  add(
    'note',
    '当前笔记',
    noteFile ? 'ok' : 'warn',
    noteFile ? active.path : '当前没有打开 Markdown / MDX 笔记',
    '打开一篇 .md 或 .mdx 笔记再试，或用命令面板搜索「Dense Explain」。'
  );

  if (noteFile) {
    try {
      const text = await app.vault.read(active);

      // Dry run: the environment checks above cannot see content-level parse
      // errors, and those are the ones that fail the first build.
      try {
        if (active.extension === 'mdx' && !hasEsmModuleLines(text)) await compileMdxNote(text);
        else await compileNote(text, { math: settings.math !== false });
        add('content', '内容可以编译', 'ok', '预览转换通过，点开不会因语法失败');
      } catch (error) {
        const explained = explainCompileError(error, text);
        add(
          'content',
          '内容可以编译',
          'fail',
          explained.noteLine
            ? `第 ${explained.noteLine} 行附近：${explained.noteText}`
            : explained.reason,
          '这一处无法转成页面，改掉这一行再试。'
        );
      }

      const hasMath = /\$\$[\s\S]+?\$\$|(?<!\$)\$[^$\n]+\$(?!\$)/.test(text);
      const hasMdxCitations = /<(?:Cite|References)\b[^>]*\/?>/.test(text);
      if (hasMath && settings.math === false) {
        add(
          'math',
          '公式语法',
          'warn',
          '这篇笔记里有公式，但设置里关闭了公式渲染',
          '打开设置里的「渲染公式」。'
        );
      }
      if (hasMdxCitations) {
        const isMdx = active.extension === 'mdx';
        add(
          'citations',
          '文献引用组件',
          'warn',
          isMdx
            ? '检测到 <Cite> / <References>：Obsidian 阅读视图只做 Markdown 简化显示；点右上角按钮在 Chrome 打开完整页面可看到组件渲染'
            : '检测到 <Cite> / <References>：.md 按普通 Markdown 直转，不编译 JSX 组件，原始 MDX 组件会被当作 HTML 剥除',
          isMdx
            ? '需要完整组件效果时在 Chrome 页面查看；阅读视图里会以简化文本显示。'
            : '改用 GFM 脚注 [^1]；需要完整 MDX 组件渲染时改用 .mdx（Chrome 页面）或 CLI。'
        );
      }
    } catch {
      // Reading the active note is best-effort; a failure here is reported by
      // the build itself with a better message.
    }
  }

  return checks;
}

/** Short summary for notifications: counts of failures and warnings. */
export function summarize(checks) {
  const failed = checks.filter(check => check.status === 'fail').length;
  const warned = checks.filter(check => check.status === 'warn').length;
  if (failed) return `${failed} 项未通过`;
  if (warned) return `${warned} 项提示`;
  return '全部通过';
}
