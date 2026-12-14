import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { createHash } from 'node:crypto';

const packageRoot = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(packageRoot, '../..');
const outDir = path.join(packageRoot, 'dist');
const watch = process.argv.includes('--watch');

/**
 * The plugin bundle.
 *
 * Everything the page pipeline needs (MDX compiler, remark, the converter) is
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
  // The MDX compiler is large but parsed once at plugin load; keep it readable
  // in the bundle size log.
  metafile: true,
  external: ['obsidian', 'electron', 'node:*']
};

/** Copies the prebuilt renderer next to main.js, plus the manifest. */
function copyRuntime() {
  const target = path.join(outDir, 'runtime');
  fs.mkdirSync(target, { recursive: true });
  for (const flavour of ['lite', 'mermaid', 'math', 'full']) {
    const from = path.join(repoRoot, 'packages/runtime/dist', flavour);
    const to = path.join(target, flavour);
    if (!fs.existsSync(from)) {
      throw new Error(`runtime/${flavour} 未构建：先运行 npm run build:runtime`);
    }
    fs.mkdirSync(to, { recursive: true });
    for (const name of fs.readdirSync(from)) {
      fs.copyFileSync(path.join(from, name), path.join(to, name));
    }
    // The plugin compares this stamp with the copy in the output directory, so
    // a rebuilt renderer is picked up without bumping the plugin version.
    const stamp = createHash('sha256');
    for (const name of ['runtime.js', 'runtime.css']) {
      stamp.update(fs.readFileSync(path.join(from, name)));
    }
    fs.writeFileSync(path.join(to, '.fingerprint'), `${flavour}-${stamp.digest('hex').slice(0, 16)}`);
  }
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
