/**
 * Minimal Chrome DevTools Protocol client over Node's built-in WebSocket
 * (Node 22+), used by `preview --png` and `serve`'s `POST /shot`.
 */

import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

class CdpConnection {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 0;
    this.pending = new Map();
    this.waiters = [];
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message));
        else pending.resolve(message.result);
        return;
      }
      if (!message.method) return;
      for (const waiter of [...this.waiters]) {
        if (waiter.method !== message.method) continue;
        if (waiter.sessionId && waiter.sessionId !== message.sessionId) continue;
        this.waiters.splice(this.waiters.indexOf(waiter), 1);
        waiter.resolve(message.params);
      }
    });
    socket.addEventListener('close', () => {
      for (const pending of this.pending.values()) {
        pending.reject(new Error('CDP connection closed'));
      }
      this.pending.clear();
    });
  }

  static async connect(url, timeoutMs = 10000) {
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP connection timed out')), timeoutMs);
      socket.addEventListener(
        'open',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true }
      );
      socket.addEventListener(
        'error',
        () => {
          clearTimeout(timer);
          reject(new Error('CDP connection failed'));
        },
        { once: true }
      );
    });
    return new CdpConnection(socket);
  }

  send(method, params = {}, sessionId) {
    const id = (this.nextId += 1);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, 30000);
      this.pending.set(id, {
        resolve: value => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: error => {
          clearTimeout(timer);
          reject(error);
        }
      });
      const payload = { id, method, params };
      if (sessionId) payload.sessionId = sessionId;
      this.socket.send(JSON.stringify(payload));
    });
  }

  waitFor(method, sessionId, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      const waiter = { method, sessionId, resolve };
      this.waiters.push(waiter);
      setTimeout(() => {
        const index = this.waiters.indexOf(waiter);
        if (index >= 0) {
          this.waiters.splice(index, 1);
          reject(new Error(`Timed out waiting for ${method}`));
        }
      }, timeoutMs);
    });
  }

  close() {
    this.socket.close();
  }
}

async function waitForDevTools(profile, child, getDetails = () => '', timeoutMs = 30000) {
  const portFile = path.join(profile, 'DevToolsActivePort');
  const deadline = Date.now() + timeoutMs;
  const suffix = () => {
    const details = getDetails();
    return details ? `: ${details}` : '';
  };
  while (Date.now() < deadline) {
    if (child.exitCode !== null)
      throw new Error(`Chrome exited before exposing its debugging port${suffix()}`);
    try {
      const lines = (await readFile(portFile, 'utf8')).trim().split('\n');
      if (lines[0] && lines[1]) return { port: Number(lines[0]), wsPath: lines[1] };
    } catch {
      // Not written yet.
    }
    await delay(50);
  }
  throw new Error(`Chrome did not expose its debugging port within ${timeoutMs}ms${suffix()}`);
}

async function evaluate(cdp, sessionId, expression, awaitPromise = false) {
  const { result, exceptionDetails } = await cdp.send(
    'Runtime.evaluate',
    { expression, awaitPromise, returnByValue: true },
    sessionId
  );
  if (exceptionDetails) throw new Error(exceptionDetails.text || 'Page evaluation failed');
  return result.value;
}

function targetExpression(section, selector) {
  if (section) {
    const wanted = JSON.stringify(section);
    return `(() => {
      const sections = Array.from(document.querySelectorAll('.continuous-section'));
      const heading = node => node.querySelector('h2');
      return sections.find(node => heading(node) && heading(node).textContent.trim() === ${wanted})
        || sections.find(node => heading(node) && heading(node).textContent.trim().includes(${wanted}))
        || null;
    })()`;
  }
  if (selector) return `document.querySelector(${JSON.stringify(selector)})`;
  return 'document.documentElement';
}

async function waitForRender(cdp, sessionId, waitMs, section, selector) {
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    if (await evaluate(cdp, sessionId, "Boolean(document.querySelector('.continuous-document'))")) {
      break;
    }
    await delay(100);
  }
  const mounted = await evaluate(
    cdp,
    sessionId,
    "Boolean(document.querySelector('.continuous-document'))"
  );
  if (!mounted) throw new Error(`Page did not render within ${waitMs}ms`);

  await Promise.race([
    evaluate(cdp, sessionId, 'document.fonts.ready.then(() => true)', true).catch(() => {}),
    delay(Math.min(waitMs, 2500))
  ]);

  if (section || selector) {
    const target = targetExpression(section, selector);
    const targetDeadline = Date.now() + waitMs;
    while (Date.now() < targetDeadline) {
      if (await evaluate(cdp, sessionId, `Boolean(${target})`)) break;
      await delay(100);
    }
  }

  await evaluate(
    cdp,
    sessionId,
    'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))',
    true
  );
}

async function readMetrics(cdp, sessionId, { section, selector, pad }) {
  return evaluate(
    cdp,
    sessionId,
    `(() => {
      const target = ${targetExpression(section, selector)};
      if (!target) return { missing: true };
      const rect = target.getBoundingClientRect();
      const wholePage = target === document.documentElement;
      const viewportWidth = window.innerWidth;
      const pageHeight = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
      let naturalHeight = pageHeight;
      const documentNode = document.querySelector('.continuous-document');
      const pageNode = document.querySelector('.continuous-page');
      if (documentNode && pageNode) {
        const paddingBottom = Number.parseFloat(getComputedStyle(pageNode).paddingBottom) || 0;
        const bottom =
          documentNode.getBoundingClientRect().bottom + window.scrollY + paddingBottom;
        naturalHeight = Math.min(pageHeight, Math.max(1, Math.ceil(bottom)));
      }
      return {
        x: wholePage ? 0 : Math.max(0, Math.floor(rect.left + window.scrollX) - ${pad}),
        y: wholePage ? 0 : Math.max(0, Math.floor(rect.top + window.scrollY) - ${pad}),
        width: wholePage ? viewportWidth : Math.ceil(rect.width) + ${pad} * 2,
        height: wholePage ? naturalHeight : Math.ceil(rect.height) + ${pad} * 2
      };
    })()`
  );
}

/**
 * Screenshots a built HTML file or live preview URL with headless Chrome/Edge.
 */
export async function captureScreenshot({
  browser,
  html,
  png,
  width,
  height,
  waitMs,
  selector,
  section,
  pad
}) {
  const target = /^https?:/i.test(html) ? html : pathToFileURL(html).href;
  if (typeof WebSocket !== 'function') {
    throw new Error(
      `Screenshots need Node 22+ (global WebSocket); this process is Node ${process.versions.node}.`
    );
  }
  const profile = await mkdtemp(path.join(os.tmpdir(), 'dense-explain-preview-'));
  let chromeErrors = '';
  const child = spawn(
    browser,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      'about:blank'
    ],
    { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true }
  );
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', chunk => {
    if (chromeErrors.length < 4000) chromeErrors += chunk;
  });

  let cdp = null;
  try {
    const { port, wsPath } = await waitForDevTools(profile, child, () => {
      const details = chromeErrors.replace(/\s+/g, ' ').trim();
      return details ? details.slice(-500) : '';
    });
    cdp = await CdpConnection.connect(`ws://127.0.0.1:${port}${wsPath}`);

    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: false },
      sessionId
    );

    const navigated = cdp.waitFor('Page.frameNavigated', sessionId, 20000);
    await cdp.send('Page.navigate', { url: target }, sessionId);
    await navigated.catch(() => {});
    await waitForRender(cdp, sessionId, waitMs, section, selector);
    const metrics = await readMetrics(cdp, sessionId, { section, selector, pad });
    if (metrics.missing) {
      if (section) {
        const titles = await evaluate(
          cdp,
          sessionId,
          "Array.from(document.querySelectorAll('.continuous-section h2')).map(node => node.textContent.trim())"
        );
        throw new Error(
          `No section titled "${section}". Sections: ${
            titles.length ? titles.join(' / ') : '(none; use --png-selector "#preview")'
          }`
        );
      }
      throw new Error(`No element matches selector "${selector}"`);
    }
    if (metrics.height > 16000) {
      throw new Error(
        `Screenshot would be ${metrics.height}px tall (limit 16000); use --png-section or --png-selector to capture a range`
      );
    }

    const { data } = await cdp.send(
      'Page.captureScreenshot',
      {
        format: 'png',
        captureBeyondViewport: true,
        clip: { x: metrics.x, y: metrics.y, width: metrics.width, height: metrics.height, scale: 1 }
      },
      sessionId
    );
    await mkdir(path.dirname(png), { recursive: true });
    await writeFile(png, Buffer.from(data, 'base64'));
    return statSync(png).size;
  } finally {
    try {
      if (cdp) await cdp.send('Browser.close');
    } catch {
      // Chrome may already be gone.
    }
    if (cdp) cdp.close();
    child.kill();
    await delay(100);
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}
