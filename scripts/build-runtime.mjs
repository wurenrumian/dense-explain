import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = process.env.DE_RUNTIME_OUT || path.join(repoRoot, 'packages/runtime/dist');
const stageDir = path.join(path.dirname(outDir), `.runtime-stage-${process.pid}-${Date.now()}`);

const PARTS = ['core', 'math', 'pele'];
const EXPECTED_FILES = ['core.js', 'core.css', 'math.js', 'math.css', 'pele.js'];

fs.rmSync(stageDir, { recursive: true, force: true });
fs.mkdirSync(stageDir, { recursive: true });

try {
  for (const part of PARTS) {
    const result = spawnSync(
      process.execPath,
      [
        path.join(repoRoot, 'node_modules/vite/bin/vite.js'),
        'build',
        '--config',
        'packages/runtime/vite.config.js'
      ],
      {
        cwd: repoRoot,
        stdio: 'inherit',
        env: { ...process.env, DE_RUNTIME_PART: part, DE_RUNTIME_OUT: stageDir }
      }
    );
    if (result.status !== 0) process.exit(result.status ?? 1);
  }

  const hash = createHash('sha256');
  let totalBytes = 0;
  for (const name of EXPECTED_FILES) {
    const file = path.join(stageDir, name);
    const content = fs.readFileSync(file);
    hash.update(name);
    hash.update(content);
    totalBytes += content.length;
  }
  const fingerprint = hash.digest('hex').slice(0, 32);
  fs.writeFileSync(path.join(stageDir, '.fingerprint'), fingerprint);

  const mathCss = fs.readFileSync(path.join(stageDir, 'math.css'), 'utf8');
  if (/url\((?!['"]?data:)/.test(mathCss)) {
    console.error('math.css still contains non-inlined url() font references.');
    process.exit(1);
  }

  // Publish staged files into `outDir` without wiping existing files up front,
  // so concurrent readers (e.g. parallel verification tests) never see a gap.
  fs.mkdirSync(outDir, { recursive: true });
  for (const name of [...EXPECTED_FILES, '.fingerprint']) {
    fs.copyFileSync(path.join(stageDir, name), path.join(outDir, name));
  }
  for (const entry of fs.readdirSync(outDir)) {
    if (!EXPECTED_FILES.includes(entry) && entry !== '.fingerprint') {
      fs.rmSync(path.join(outDir, entry), { recursive: true, force: true });
    }
  }

  console.log(
    `Built modular runtime (${EXPECTED_FILES.length} files, ${(totalBytes / 1024).toFixed(1)} kB total, fingerprint ${fingerprint.slice(0, 12)}).`
  );
} finally {
  fs.rmSync(stageDir, { recursive: true, force: true });
}
