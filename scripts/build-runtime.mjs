import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Two flavours, one renderer: `lite` for ordinary notes, `mermaid` for notes
// whose ```mermaid fences became <Mermaid>. Building both once means a page
// never pays for a renderer it does not use.
for (const flavour of ['lite', 'mermaid', 'math', 'full']) {
  const result = spawnSync(
    process.execPath,
    [path.join(repoRoot, 'node_modules/vite/bin/vite.js'), 'build', '--config', 'packages/runtime/vite.config.js'],
    {
      cwd: repoRoot,
      stdio: 'inherit',
      env: { ...process.env, DE_RUNTIME_FLAVOUR: flavour }
    }
  );
  if (result.status !== 0) process.exit(result.status ?? 1);
}
