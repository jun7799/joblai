/**
 * JobLai DSH UI 插件安装（幂等，DSH 升级后重跑一次即可）
 * 做三件事：
 *  1. 部署 apps/dsh-ui → ~/.dsh/profiles/web/node_modules/@joblai/dsh-ui（模块解析基准）
 *  2. patch npx 缓存里 dsh-web-app 的 cordis.patch.yml：浏览器插件 roster 注入 @joblai/dsh-ui（原文件备份 .bak）
 *  3. 提示重启 DSH web
 * 用法：node scripts/install-dsh-ui.mjs [--restore 还原 patch]
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'apps', 'dsh-ui');
const HOME = os.homedir();

// ── 1. 部署到 profile node_modules ──
const dest = path.join(HOME, '.dsh', 'profiles', 'web', 'node_modules', '@joblai', 'dsh-ui');
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.rmSync(dest, { recursive: true, force: true });
fs.cpSync(SRC, dest, { recursive: true });
console.log('[1/2] 已部署插件包 →', dest);

// ── 2. 定位 dsh-web-app 并 patch roster ──
function findDshWebApp() {
  // 优先 npm 缓存 _npx 下的 dsh 安装
  const cacheRoot = path.join(HOME, 'AppData', 'Local', 'npm-cache', '_npx');
  if (fs.existsSync(cacheRoot)) {
    for (const dir of fs.readdirSync(cacheRoot)) {
      const p = path.join(cacheRoot, dir, 'node_modules', '@deepseek-ai', 'dsh-web-app', 'cordis.patch.yml');
      if (fs.existsSync(p)) return p;
    }
  }
  // 兜底：全局 npm root
  try {
    const root = execSync('npm root -g', { encoding: 'utf-8' }).trim();
    const p = path.join(root, '@deepseek-ai', 'dsh-web-app', 'cordis.patch.yml');
    if (fs.existsSync(p)) return p;
  } catch {}
  return null;
}

const patch = findDshWebApp();
if (!patch) { console.error('[2/2] 未找到 dsh-web-app（先运行过 dsh web 再来安装）'); process.exit(1); }

if (process.argv.includes('--restore')) {
  const bak = patch + '.bak';
  if (fs.existsSync(bak)) { fs.copyFileSync(bak, patch); console.log('已还原', patch); }
  else console.log('无备份可还原');
  process.exit(0);
}

let s = fs.readFileSync(patch, 'utf-8');
if (s.includes('@joblai/dsh-ui')) {
  console.log('[2/2] roster 已含插件，无需重复注入');
} else {
  if (!fs.existsSync(patch + '.bak')) fs.copyFileSync(patch, patch + '.bak');
  const anchor = "      name: '@deepseek-ai/dsh-client-ui-skill'";
  if (!s.includes(anchor)) { console.error('锚点未找到——DSH 版本结构变化，请手动检查', patch); process.exit(1); }
  s = s.replace(anchor, anchor + "\n\n    # JobLai job-hunting companion UI (third-party)\n    - id: ui-joblai\n      name: '@joblai/dsh-ui'");
  fs.writeFileSync(patch, s, 'utf-8');
  console.log('[2/2] roster 已注入（备份:', patch + '.bak', '）');
}
console.log('\n完成。重启 DSH 生效：关掉现有 dsh web 进程后重新运行 dsh web。');
console.log('还原 patch：node scripts/install-dsh-ui.mjs --restore');
