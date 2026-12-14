/**
 * Page identity and fingerprints.
 *
 * A generated page records the fingerprint of the inputs that produced it. On
 * the next open the fingerprint is recomputed: a match means the file is
 * already current, so the build is skipped entirely (no compile, no write, no
 * attachment copying). Anything that changes the rendered output must be part
 * of the fingerprint, and nothing else should be — a timestamp or build id
 * would make every page look stale forever.
 */

import { createHash } from 'node:crypto';
import { PAGE_TEMPLATE_VERSION } from '../render/page-template.js';

const META = name => new RegExp(`<meta name="${name}" content="([^"]*)">`);

/** Reads one `<meta name="...">` value from a page, or ''. */
export function readMeta(html, name) {
  const match = String(html).match(META(name));
  return match ? match[1] : '';
}

export function readSource(html) {
  return readMeta(html, 'dense-explain-source');
}

export function readFingerprint(html) {
  return readMeta(html, 'dense-explain-hash');
}

/**
 * Hash of everything that decides the page's bytes.
 *
 * `depth` is included because it changes which links become page links; the
 * runtime version because a plugin upgrade can change CSS or components; and
 * the page template version because a shell change must rebuild old pages.
 * The note's own text covers links and attachments it mentions.
 *
 * @param {{markdown:string, settings:object, depth:number, runtimeVersion:string}} input
 * @returns {string} 32 hex characters
 */
export function pageFingerprint({ markdown, settings, depth, runtimeVersion }) {
  const relevant = {
    plain: Boolean(settings.plain),
    skin: settings.skin,
    mode: settings.mode,
    style: settings.style,
    depth,
    runtimeVersion,
    template: PAGE_TEMPLATE_VERSION
  };
  return createHash('sha256')
    .update(String(markdown))
    .update('\u0000')
    .update(JSON.stringify(relevant))
    .digest('hex')
    .slice(0, 32);
}
