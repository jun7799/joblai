/**
 * JobLai DSH UI 构建脚本 — src/*.js 按文件名顺序 concat，包进 ModuleLoader factory
 * 用法：node apps/dsh-ui/scripts/build.mjs   （产物 lib/client.js，同时部署到 DSH profile）
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(__dirname, '..', 'src');
const LIB = path.join(__dirname, '..', 'lib');

const files = fs.readdirSync(SRC).filter(f => f.endsWith('.js')).sort();
const body = files.map(f => `//#region src/${f}\n${fs.readFileSync(path.join(SRC, f), 'utf-8')}\n//#endregion\n`).join('\n');

const bundle = `/**
 * JobLai DSH UI 插件 — 由 scripts/build.mjs 生成（勿手改，改 src/）
 * 组成：${files.join(' + ')}
 */
window.__ModuleLoader__.load({
\tid: "@joblai/dsh-ui",
\tfactory: (require) => {
\t\tvar module = { exports: {} };
\t\tvar exports = module.exports;
${body.split('\n').map(l => '\t\t' + l).join('\n')}
\t\treturn module.exports;
\t}
});
`;

fs.mkdirSync(LIB, { recursive: true });

// 语法门禁：bundle 必须可解析，否则中止（不覆盖部署，保留上一个可用版本）
try {
  new Function(bundle.replace('window.__ModuleLoader__.load', 'var __gate ='));
} catch (e) {
  console.error('❌ 语法错误，构建中止（未写入产物）:', e.message);
  process.exit(1);
}

fs.writeFileSync(path.join(LIB, 'client.js'), bundle, 'utf-8');
console.log(`构建完成 lib/client.js（${files.length} 个源文件, ${bundle.length} 字符）`);

// 同步部署到 DSH profile（显式复制，Windows cpSync 目录不稳）
const dest = path.join(os.homedir(), '.dsh', 'profiles', 'web', 'node_modules', '@joblai', 'dsh-ui');
fs.rmSync(dest, { recursive: true, force: true });
fs.mkdirSync(path.join(dest, 'lib'), { recursive: true });
fs.copyFileSync(path.join(LIB, 'client.js'), path.join(dest, 'lib', 'client.js'));
fs.copyFileSync(path.join(__dirname, '..', 'lib', 'index.js'), path.join(dest, 'lib', 'index.js'));
fs.copyFileSync(path.join(__dirname, '..', 'package.json'), path.join(dest, 'package.json'));
console.log('已部署 →', dest);
