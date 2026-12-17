/**
 * Document preparation, session storage and live-page rendering for `serve`.
 */

import { mkdir, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { analyzeMdxSource, countBySeverity } from '../../lib/model/validate-content.js';
import { normalizeSkin, normalizeStyle } from '../../lib/model/skins.js';
import { rewriteAssetSourcesSync } from '../../lib/core/assets.js';
import { compileMdxSource, markdownToScrollMdx } from '../../lib/core/compile.js';
import {
  CLI_APPEARANCE_KEY,
  CLI_LEGACY_APPEARANCE_KEY,
  renderPageHtml
} from '../../lib/core/page-shell.js';
import { isMermaidInput, mermaidPreviewSource, wrapFixtureSource } from '../preview.mjs';
import { assertDocument, reject, sessionName } from './http.mjs';
import { liveReloadScript } from './reload.mjs';

export function createDocuments({ baseDir, root, stateDir, sessionDir, options, served }) {
  const created = new Set();
  const sessionOrigins = new Map();

  function resolveDoc(input) {
    const absolute = path.resolve(baseDir, input);
    if (!root) return absolute;
    const relative = path.relative(root, absolute);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      reject(403, `Path is outside --root: ${input}`);
    }
    return absolute;
  }

  async function materialize(source, { session = 'default', origin = null } = {}) {
    const safeSession = sessionName(session);
    await mkdir(sessionDir, { recursive: true });
    const file = path.join(sessionDir, `${safeSession}.mdx`);
    await writeFile(file, source, 'utf8');
    created.add(file);
    if (origin) sessionOrigins.set(safeSession, origin);
    else sessionOrigins.delete(safeSession);
    return file;
  }

  async function prepareDocument(input, { fallbackTitle, plain = false } = {}) {
    const ext = assertDocument(input);
    const raw = await readFile(input, 'utf8');
    if (isMermaidInput(input)) {
      const wrapped = mermaidPreviewSource(raw, {
        fallbackTitle: fallbackTitle || path.basename(input, ext)
      });
      return {
        source: wrapped.source,
        fragment: true,
        original: input,
        ext,
        plain: false,
        analysis: analyzeMdxSource(wrapped.source, { filePath: input })
      };
    }
    if (ext === '.md') {
      const source = markdownToScrollMdx(raw, {
        fallbackTitle: fallbackTitle || path.basename(input, ext),
        plain: Boolean(plain)
      });
      return {
        source,
        fragment: false,
        original: input,
        ext,
        plain: Boolean(plain),
        analysis: analyzeMdxSource(source, { filePath: input })
      };
    }
    const wrapped = wrapFixtureSource(raw, {
      fallbackTitle: fallbackTitle || path.basename(input, ext)
    });
    return {
      source: wrapped.source,
      fragment: wrapped.fragment,
      original: input,
      ext,
      plain: Boolean(plain),
      analysis: analyzeMdxSource(wrapped.source, { filePath: input })
    };
  }

  function resolveAppearance(input = {}) {
    const skin = input.skin ? normalizeSkin(input.skin) : null;
    if (input.skin && !skin) reject(400, `Unknown skin: ${input.skin}`);
    const style = input.style ? normalizeStyle(input.style) : null;
    if (input.style && !style) reject(400, `Unknown component style: ${input.style}`);
    const mode = input.defaultMode || input.mode || null;
    if (mode && !['dark', 'light', 'system'].includes(mode)) {
      reject(400, `Invalid defaultMode: ${mode} (use dark, light or system)`);
    }
    return {
      skin: skin || (options.skin ? normalizeSkin(options.skin) : null),
      style: style || (options.style ? normalizeStyle(options.style) : null),
      defaultMode: mode || options.defaultMode || null
    };
  }

  async function renderLivePage({ source, analysis, originFile, watchFile, plain, appearance }) {
    const rewritten = originFile
      ? rewriteAssetSourcesSync(source, {
          resolveJsx: ({ src }) =>
            !src || /^(https?:|data:|\/|#)/i.test(src)
              ? null
              : `/asset?doc=${encodeURIComponent(originFile)}&src=${encodeURIComponent(src)}`,
          resolveMarkdown: ({ src }) =>
            !src || /^(https?:|data:|\/|#)/i.test(src)
              ? null
              : `/asset?doc=${encodeURIComponent(originFile)}&src=${encodeURIComponent(src)}`
        }).code
      : source;

    const compiled = await compileMdxSource(rewritten, {
      plain: Boolean(plain),
      analysis,
      fallbackTitle: originFile ? path.parse(originFile).name : 'Dense Explain'
    });
    const errors = countBySeverity(compiled.diagnostics).error;
    const headComments = errors ? [`${errors} validation error(s)`] : [];

    return renderPageHtml({
      code: compiled.code,
      title: compiled.title,
      features: compiled.features,
      defaults: {
        skin: appearance.skin || 'aurora',
        mode: appearance.defaultMode || 'system',
        style: appearance.style || 'manuscript'
      },
      runtimeHref: '/runtime',
      appearanceStorageKey: CLI_APPEARANCE_KEY,
      legacyAppearanceKey: CLI_LEGACY_APPEARANCE_KEY,
      headComments,
      extraBodyScripts: liveReloadScript(watchFile)
    });
  }

  async function fileForRequest(payload) {
    if (payload.doc) {
      const file = resolveDoc(payload.doc);
      const label = path.relative(baseDir, file);
      const docLabel = label.startsWith('..') ? file : label.split(path.sep).join('/');
      const prepared = await prepareDocument(file, {
        fallbackTitle: payload.title,
        plain: Boolean(payload.plain)
      });
      served.add(file);
      if (prepared.ext === '.mdx' && !prepared.fragment) {
        return { file, doc: docLabel, origin: file, prepared };
      }
      const materialized = await materialize(prepared.source, {
        session: payload.session,
        origin: file
      });
      return { file: materialized, doc: docLabel, origin: file, prepared };
    }
    if (typeof payload.source === 'string') {
      const wrapped = wrapFixtureSource(payload.source, {
        fallbackTitle: payload.title || 'Preview'
      });
      const materialized = await materialize(wrapped.source, { session: payload.session });
      const analysis = analyzeMdxSource(wrapped.source, { filePath: materialized });
      return {
        file: materialized,
        doc: null,
        origin: null,
        prepared: { source: wrapped.source, fragment: wrapped.fragment, plain: false, analysis }
      };
    }
    reject(400, 'Provide either "doc" (a path) or "source" (MDX text).');
  }

  function previewUrlFor(file, session, appearance = {}, plain = false, port) {
    const underState = file.startsWith(`${stateDir}${path.sep}`);
    const params = new URLSearchParams();
    if (underState) params.set('state', sessionName(session));
    else params.set('doc', file);
    if (appearance.skin) params.set('skin', appearance.skin);
    if (appearance.style) params.set('style', appearance.style);
    if (appearance.defaultMode) params.set('mode', appearance.defaultMode);
    if (plain) params.set('plain', '1');
    return `http://127.0.0.1:${port}/?${params.toString()}`;
  }

  function originForSession(session) {
    return sessionOrigins.get(sessionName(session)) || null;
  }

  async function cleanupSessions() {
    for (const file of created) await rm(file, { force: true }).catch(() => {});
    await rmdir(sessionDir).catch(() => {});
  }

  return {
    resolveDoc,
    prepareDocument,
    resolveAppearance,
    renderLivePage,
    fileForRequest,
    previewUrlFor,
    originForSession,
    cleanupSessions
  };
}
