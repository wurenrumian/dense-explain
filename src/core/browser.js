/**
 * Shared Chromium-family browser discovery used by CLI (`preview`/`serve` CDP
 * screenshots) and the Obsidian plugin (opening generated pages in Chrome).
 */

import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * Standard install locations for Chrome (and optionally Edge).
 *
 * @param {{platform?:string, includeEdge?:boolean, env?:Record<string,string|undefined>}} [options]
 * @returns {string[]}
 */
export function chromeCandidates({
  platform = process.platform,
  includeEdge = false,
  env = process.env
} = {}) {
  if (platform === 'win32') {
    const roots = [
      env.PROGRAMFILES || env.ProgramFiles,
      env['PROGRAMFILES(X86)'] || env['ProgramFiles(x86)'],
      env.LOCALAPPDATA
    ].filter(Boolean);
    const out = [];
    for (const root of roots) {
      out.push(`${root}\\Google\\Chrome\\Application\\chrome.exe`);
      if (includeEdge) out.push(`${root}\\Microsoft\\Edge\\Application\\msedge.exe`);
    }
    return out;
  }
  if (platform === 'darwin') {
    const out = [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium'
    ];
    if (includeEdge) out.push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
    return out;
  }
  const names = [
    'google-chrome',
    'google-chrome-stable',
    'chromium',
    'chromium-browser',
    ...(includeEdge ? ['microsoft-edge'] : [])
  ];
  const pathDirs = (env.PATH || '').split(path.delimiter).filter(Boolean);
  if (pathDirs.length) {
    const out = [];
    for (const dir of pathDirs) {
      for (const name of names) out.push(path.join(dir, name));
    }
    return out;
  }
  return names.map(name => `/usr/bin/${name}`);
}

/**
 * Finds an installed browser executable, checking an explicit override and
 * `CHROME_PATH` before standard platform install locations.
 *
 * @param {{explicit?:string|null, includeEdge?:boolean, checkEnv?:boolean, platform?:string, env?:Record<string,string|undefined>}} [options]
 * @returns {string|null}
 */
export function findBrowser({
  explicit = null,
  includeEdge = true,
  checkEnv = true,
  platform = process.platform,
  env = process.env
} = {}) {
  const candidates = [];
  if (explicit) candidates.push(path.resolve(explicit));
  if (checkEnv && env.CHROME_PATH) candidates.push(env.CHROME_PATH);
  candidates.push(...chromeCandidates({ platform, includeEdge, env }));
  return candidates.find(file => file && existsSync(file)) || null;
}
