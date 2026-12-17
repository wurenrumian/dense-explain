/**
 * Installs the built plugin into a vault: `<vault>/.obsidian/plugins/dense-explain`.
 *
 * Usage: node scripts/install-plugin.mjs <vaultDir>
 * Build first: npm run build:plugin
 */
import fs from 'node:fs';
import path from 'node:path';

const vault = process.argv[2];
if (!vault) {
  console.error('Usage: node scripts/install-plugin.mjs <vaultDir>');
  process.exit(1);
}
const dist = path.resolve('packages/obsidian/dist');
const target = path.join(path.resolve(vault), '.obsidian', 'plugins', 'dense-explain');

if (!fs.existsSync(path.join(dist, 'main.js'))) {
  console.error('缺少 packages/obsidian/dist/main.js，先运行 npm run build:plugin');
  process.exit(1);
}

fs.mkdirSync(target, { recursive: true });
// Replace runtime/ cleanly so retired layouts do not linger alongside current
// files; user settings (`data.json`) live at `target/data.json` and stay intact.
fs.rmSync(path.join(target, 'runtime'), { recursive: true, force: true });
fs.cpSync(dist, target, { recursive: true });
console.log(`已安装到 ${target}`);
console.log('在 Obsidian 里：设置 → 第三方插件 → 关闭安全模式 → 启用 Dense Explain');
