import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { createHash } from 'node:crypto';
import { RUNTIME_ALL_FILES } from '../../src/core/runtime-manifest.js';

const packageRoot = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(packageRoot, '../..');
const outDir = path.join(packageRoot, 'dist');
const watch = process.argv.includes('--watch');

/**
 * The plugin bundle.
 *
 * Everything the page pipeline needs (MDX compiler, remark, shared core) is
 * bundled into `main.js`: Obsidian cannot resolve npm imports at runtime. Node
 * built-ins and Obsidian's own API stay external — Obsidian provides both.
 */
const options = {
  entryPoints: [path.join(packageRoot, 'src/main.js')],
  outfile: path.join(outDir, 'main.js'),
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'es2020',
  sourcemap: watch ? 'inline' : false,
  logLevel: 'info',
  metafile: true,
  external: ['obsidian', 'electron', 'node:*'],
  // Shared sources live at the repository root; keep plugin imports alias-based
  // instead of five-level relative paths.
  alias: { '@de': path.join(repoRoot, 'src') }
};

/** Copies the flat modular runtime next to main.js, plus manifest and styles. */
function copyRuntime() {
  const from = path.join(repoRoot, 'packages/runtime/dist');
  const target = path.join(outDir, 'runtime');
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(target, { recursive: true });

  const stamp = createHash('sha256');
  for (const name of RUNTIME_ALL_FILES) {
    const source = path.join(from, name);
    if (!fs.existsSync(source)) {
      throw new Error(`runtime/${name} 未构建：先运行 npm run build:runtime`);
    }
    fs.copyFileSync(source, path.join(target, name));
    stamp.update(name);
    stamp.update(fs.readFileSync(source));
  }
  fs.writeFileSync(path.join(target, '.fingerprint'), stamp.digest('hex').slice(0, 32));
  fs.copyFileSync(path.join(packageRoot, 'manifest.json'), path.join(outDir, 'manifest.json'));
  const styles = path.join(packageRoot, 'styles.css');
  if (fs.existsSync(styles)) fs.copyFileSync(styles, path.join(outDir, 'styles.css'));
}

fs.mkdirSync(outDir, { recursive: true });

if (watch) {
  const context = await esbuild.context({
    ...options,
    plugins: [
      {
        name: 'copy-runtime',
        setup(build) {
          build.onEnd(result => {
            if (!result.errors.length) copyRuntime();
          });
        }
      }
    ]
  });
  await context.watch();
  console.log('watching…');
} else {
  await esbuild.build(options);
  copyRuntime();
  const bytes = fs.statSync(path.join(outDir, 'main.js')).size;
  console.log(`main.js ${(bytes / 1024).toFixed(1)} kB (bundle) + runtime/`);
}
