/**
 * JobLai job-server 入口 — 零依赖（Node 22+，需 --experimental-sqlite）
 * 职责：加载 config → 打开 SQLite → 确保 CDP proxy 存活（无则 spawn 内置版）
 *      → 起 HTTP（REST API + job-web 静态托管）
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { openStore } from './store.js';
import { createApi } from './api.js';
import { probeCdp } from './jobs/collect.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../../..');
const PORT = Number(process.env.JOBLAI_PORT || 8601);

// ── config ──
const CONFIG_PATH = process.env.JOBLAI_CONFIG || path.join(ROOT, 'config.json');
let config = {};
if (fs.existsSync(CONFIG_PATH)) {
  config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
} else {
  console.log(`[JobLai] 未找到 ${CONFIG_PATH}，使用默认配置（可复制 config.example.json）`);
}

// ── store ──
const store = openStore(config);
console.log(`[JobLai] SQLite 就绪，当前 ${store.total()} 条职位`);

// ── CDP proxy 保活 ──
async function ensureCdpProxy() {
  const base = config.cdp?.base || 'http://127.0.0.1:3456';
  const probe = await probeCdp(base);
  if (probe.ok) { console.log(`[JobLai] CDP proxy 已在运行（${base}）`); return; }
  console.log(`[JobLai] CDP proxy 不可用（${probe.hint}），尝试拉起内置 proxy…`);
  const env = { ...process.env };
  const port = new URL(base).port || '3456';
  env.CDP_PROXY_PORT = port;
  const child = spawn(process.execPath, [path.join(__dirname, 'cdp-proxy.mjs')], { env, stdio: 'ignore', detached: false });
  child.unref();
  for (let i = 0; i < 10; i++) {
    await new Promise(r => setTimeout(r, 500));
    const p = await probeCdp(base);
    if (p.ok) { console.log(`[JobLai] 内置 CDP proxy 已启动（pid=${child.pid}，端口 ${port}）`); return; }
  }
  console.log(`[JobLai] [WARN] 内置 proxy 启动失败——请确认 Chrome 已开启远程调试（chrome://inspect/#remote-debugging 勾选 Allow remote debugging）`);
}
ensureCdpProxy();

// ── HTTP：API + 静态 ──
const api = createApi({ config, store });
const WEB_DIR = path.join(ROOT, 'apps', 'job-web');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  // CORS：允许 DSH Web UI（3080）内嵌插件跨域访问 API
  res.setHeader('Access-Control-Allow-Origin', 'http://127.0.0.1:3080');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  if (url.pathname.startsWith('/api/')) {
    let body = null;
    if (req.method === 'PATCH' || req.method === 'POST') {
      body = await new Promise(ok => { let d = ''; req.on('data', c => d += c); req.on('end', () => { try { ok(JSON.parse(d || '{}')); } catch { ok({}); } }); });
    }
    return api(req, res, url, body);
  }
  // 静态：/ → index.html
  let fp = url.pathname === '/' ? '/index.html' : url.pathname;
  const file = path.normalize(path.join(WEB_DIR, fp));
  if (!file.startsWith(WEB_DIR)) { res.writeHead(403); res.end(); return; }
  if (fs.existsSync(file) && fs.statSync(file).isFile()) {
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  } else { res.writeHead(404); res.end('not found'); }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[JobLai] Web UI:  http://127.0.0.1:${PORT}`);
  console.log('[JobLai] 提示：采集/打招呼依赖本机 Chrome 登录 Boss 直聘（仅本机监听，数据不出本地）');
});
