/**
 * JobLai 每日定时任务 — 采集 + 补全（不经 HTTP，直调模块；供 Windows 计划任务用）
 * 用法：node --experimental-sqlite scripts/daily.mjs
 * 前提：Chrome 已开远程调试并登录 Boss；CDP proxy 可用（本脚本会先用内置 proxy 保活逻辑不可用时报错退出）
 * 日志：追加写 data/daily.log（吸取 auto-daily 静默失败 6 天的教训——任何失败都留痕）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { openStore } from '../apps/job-server/src/store.js';
import { runCollect, probeCdp } from '../apps/job-server/src/jobs/collect.mjs';
import { runEnrich } from '../apps/job-server/src/jobs/enrich.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const LOG = path.join(ROOT, 'data', 'daily.log');
const stamp = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
const log = (type, msg) => {
  const line = `[${stamp()}][${type}] ${msg}`;
  console.log(line);
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  fs.appendFileSync(LOG, line + '\n', 'utf-8');
};

const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf-8'));
const store = openStore(config);
const onLog = (step, msg) => log(step, msg);

// CDP proxy 保活：不可用则拉起内置版（随本进程退出）
const base = config.cdp?.base || 'http://127.0.0.1:3456';
if (!(await probeCdp(base)).ok) {
  log('info', 'CDP proxy 未运行，拉起内置 proxy');
  const child = spawn(process.execPath, [path.join(ROOT, 'apps/job-server/src/cdp-proxy.mjs')], {
    env: { ...process.env, CDP_PROXY_PORT: new URL(base).port || '3456' }, stdio: 'ignore' });
  child.unref();
  for (let i = 0; i < 10 && !(await probeCdp(base)).ok; i++) await new Promise(r => setTimeout(r, 500));
  if (!(await probeCdp(base)).ok) { log('error', 'CDP proxy 启动失败——检查 Chrome 远程调试是否开启'); process.exit(1); }
}

log('info', `=== 每日任务开始（库内 ${store.total()} 条）===`);
try {
  // 1. 随机延迟 0-10 分钟（错开整点，降低风控特征）
  const delayMin = Math.random() * 10;
  log('info', `随机延迟 ${delayMin.toFixed(1)} 分钟后开始采集`);
  await new Promise(r => setTimeout(r, delayMin * 60_000));

  // 2. 采集
  const r1 = await runCollect({ config, store, onLog });
  log('info', `采集完成：新增 ${r1.new} / 更新 ${r1.updated}`);

  // 3. 有新岗位则补全详情（真实薪资 + JD）
  if (r1.new > 0) {
    const r2 = await runEnrich({ config, store, limit: Math.min(r1.new, 20), onLog });
    log('info', `补全完成：检查 ${r2.checked} / 修复 ${r2.fixed}`);
  } else {
    log('info', '无新岗位，跳过补全');
  }
  log('info', '=== 每日任务成功 ===');
} catch (e) {
  log('error', '每日任务失败: ' + e.message);
  process.exit(1);
}
store.close();
