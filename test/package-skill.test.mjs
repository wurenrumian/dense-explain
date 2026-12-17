import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageRoot = path.join(repoRoot, 'packages', 'dense-explain');

test('the npm tarball contains the portable skill, shared core lib and modular runtime', () => {
  const output = execSync('npm pack --dry-run 2>&1', {
    cwd: packageRoot,
    encoding: 'utf8'
  });

  for (const required of [
    'lib/core/compile.js',
    'lib/core/page-shell.js',
    'lib/core/assets.js',
    'lib/model/convert-markdown.js',
    'runtime/core.js',
    'runtime/core.css',
    'runtime/math.js',
    'runtime/math.css',
    'runtime/pele.js',
    'references/scroll-guide.mdx',
    'references/assets/sample-diagram.svg',
    'packaged-skill/SKILL.md',
    'packaged-skill/references/authoring.md',
    'packaged-skill/references/cli.md',
    'packaged-skill/references/components.md',
    'packaged-skill/references/diagnostics.md',
    'packaged-skill/references/scroll-guide.mdx',
    'packaged-skill/references/assets/sample-diagram.svg'
  ]) {
    assert.ok(output.includes(required), `npm tarball is missing ${required}`);
  }

  assert.doesNotMatch(output, /template[\\/]/, 'npm tarball must not ship legacy template/ copies');
  assert.doesNotMatch(output, /node_modules/, 'npm tarball must not ship node_modules');
});
