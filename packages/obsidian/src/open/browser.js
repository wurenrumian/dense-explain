/**
 * Opens a generated page in a browser.
 *
 * The point of leaving Obsidian is Chrome's own side panel (Gemini reads the
 * page you are on), so the default is a real Chrome window, not the embedded
 * webview. `default` uses the OS handler; `custom` takes an executable path.
 */

import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export function chromeCandidates(platform = process.platform) {
  if (platform === 'win32') {
    const roots = [
      process.env.PROGRAMFILES,
      process.env['PROGRAMFILES(X86)'],
      process.env.LOCALAPPDATA
    ].filter(Boolean);
    return roots.map(root => `${root}\\Google\\Chrome\\Application\\chrome.exe`);
  }
  if (platform === 'darwin') {
    return [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium'
    ];
  }
  return ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
}

export function findChrome(settings) {
  if (settings.browserPath && fs.existsSync(settings.browserPath)) return settings.browserPath;
  return chromeCandidates().find(candidate => fs.existsSync(candidate)) || null;
}

/** Toggles the platform file manager at a folder (used by the ribbon menu). */
export function openFolder(folderPath) {
  try {
    const { shell } = require('electron');
    // openPath opens the OS file manager for a directory.
    const result = shell.openPath(folderPath);
    return { ok: true, result };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

/**
 * @param {string} filePath Absolute path of the generated HTML
 * @param {object} settings
 * @returns {{ok:boolean, error?:string, via:string}}
 */
export function openPage(filePath, settings) {
  const url = pathToFileURL(filePath).href;
  if (settings.browser === 'custom' || settings.browser === 'chrome') {
    const executable = findChrome(settings);
    if (executable) {
      spawn(executable, [url], { detached: true, stdio: 'ignore' }).unref();
      return { ok: true, via: executable };
    }
    if (settings.browser === 'custom') {
      return { ok: false, via: 'custom', error: `找不到浏览器：${settings.browserPath || '（未设置路径）'}` };
    }
  }
  // Fall back to the OS handler (Windows/macOS/Linux all support openExternal).
  try {
    const { shell } = require('electron');
    shell.openExternal(url);
    return { ok: true, via: 'system' };
  } catch (error) {
    return { ok: false, via: 'system', error: error.message };
  }
}
