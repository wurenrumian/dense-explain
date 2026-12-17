/**
 * Live-reload plumbing: the client script and per-file SSE watchers.
 */

import fs from 'node:fs';

export function liveReloadScript(watchedFile) {
  if (!watchedFile) return '';
  const url = `/events?file=${encodeURIComponent(watchedFile)}`;
  return `<script>
(function () {
  if (typeof EventSource !== 'function') return;
  try {
    var es = new EventSource(${JSON.stringify(url)});
    es.addEventListener('reload', function () { location.reload(); });
  } catch (e) {}
})();
</script>`;
}

export function createReloadHub() {
  const watchers = new Map();

  function watchForReload(file, res) {
    let entry = watchers.get(file);
    if (!entry) {
      const subscribers = new Set();
      let debounce = null;
      let watcher = null;
      try {
        watcher = fs.watch(file, () => {
          clearTimeout(debounce);
          debounce = setTimeout(() => {
            for (const client of subscribers) {
              try {
                client.write('event: reload\ndata: 1\n\n');
              } catch {
                // Handled by close event.
              }
            }
          }, 80);
        });
        watcher.on('error', () => {});
      } catch {
        // File might not be watchable; keep SSE open for keepalive anyway.
      }
      entry = { watcher, subscribers };
      watchers.set(file, entry);
    }
    entry.subscribers.add(res);
    return () => {
      entry.subscribers.delete(res);
      if (entry.subscribers.size === 0) {
        try {
          entry.watcher?.close();
        } catch {
          // Ignore.
        }
        watchers.delete(file);
      }
    };
  }

  function closeAll() {
    for (const entry of watchers.values()) {
      try {
        entry.watcher?.close();
      } catch {
        // Ignore already-closed watchers.
      }
    }
    watchers.clear();
  }

  return { watchForReload, closeAll };
}
