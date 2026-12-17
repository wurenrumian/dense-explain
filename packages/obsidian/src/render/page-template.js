/**
 * Obsidian-specific page shell wrapper over `src/core/page-shell.js`.
 *
 * Obsidian pages use their own `localStorage` appearance key (so CLI `file://`
 * choices never override plugin pages), enable the three-state mode menu, and
 * keep wide sections inside the 880 px reading column.
 */

import {
  renderPageHtml,
  PAGE_SHELL_VERSION,
  OBSIDIAN_APPEARANCE_KEY
} from '../../../../src/core/page-shell.js';

export const PAGE_TEMPLATE_VERSION = PAGE_SHELL_VERSION;

const PAGE_CSS = `<style>
.continuous-section.continuous-section-wide {
  width: auto;
  margin-left: 0;
}
</style>`;

export function renderPage({
  code,
  title,
  features = {},
  defaults = {},
  runtimeHref = 'runtime',
  inlineRuntime = null,
  source = '',
  fingerprint = ''
}) {
  return renderPageHtml({
    code,
    title,
    features,
    defaults,
    runtimeHref,
    inlineRuntime,
    appearanceStorageKey: OBSIDIAN_APPEARANCE_KEY,
    showModeOptions: true,
    extraCss: PAGE_CSS,
    source,
    fingerprint
  });
}
