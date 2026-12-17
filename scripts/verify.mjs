import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Runs the repository verification suite (core, CLI and Obsidian plugin).
 *
 * When not `--quick` (or when the prebuilt modular runtime has not been built
 * yet), `build:runtime` runs first so downstream tests and the Obsidian bundle
 * read a fresh runtime. Independent checks then run concurrently.
 */
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const quick = process.argv.includes('--quick');
const needsRuntime = !quick || !existsSync(path.join(repoRoot, 'packages/runtime/dist/core.js'));

function runTask(name) {
  return new Promise(resolve => {
    const started = Date.now();
    const child = spawn(`npm run ${name}`, { shell: true, env: process.env });
    let output = '';
    child.stdout.on('data', chunk => (output += chunk));
    child.stderr.on('data', chunk => (output += chunk));
    child.on('error', error => {
      output += String(error);
      resolve({ name, code: 1, output, seconds: (Date.now() - started) / 1000 });
    });
    child.on('close', code => {
      resolve({ name, code: code ?? 1, output, seconds: (Date.now() - started) / 1000 });
    });
  });
}

const started = Date.now();
const results = [];

if (needsRuntime) {
  const runtimeResult = await runTask('build:runtime');
  results.push(runtimeResult);
  if (runtimeResult.code !== 0) {
    console.log(`\n== ${runtimeResult.name} (${runtimeResult.seconds.toFixed(1)}s) FAIL ==`);
    process.stdout.write(runtimeResult.output);
    process.exit(1);
  }
}

const tasks = [
  'test',
  'test:obsidian',
  'lint',
  'format:check',
  'check:sync',
  ...(quick ? [] : ['build', 'build:obsidian'])
];

results.push(...(await Promise.all(tasks.map(runTask))));

let failed = 0;
for (const result of results) {
  const status = result.code === 0 ? 'OK' : 'FAIL';
  if (result.code !== 0) failed += 1;
  console.log(`\n== ${result.name} (${result.seconds.toFixed(1)}s) ${status} ==`);
  process.stdout.write(result.output.endsWith('\n') ? result.output : `${result.output}\n`);
}
console.log(
  `\nverify${quick ? ':quick' : ''}: ${results.length - failed}/${results.length} passed in ${((Date.now() - started) / 1000).toFixed(1)}s` +
    (failed ? ` — ${failed} FAILED` : '')
);
process.exit(failed ? 1 : 0);
