/** P1 迭代验证一条龙：build → 重启 DSH（PowerShell）→ 浏览器验证 dock
 *  用法：node tools/p1-verify.mjs [tab]  （tab: jobs/greet/interview/resume）
 */
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';

const ROOT = 'D:/求职/求职助手';
const NODE22 = 'D:/Users/44162/AppData/Local/nvm/v22.20.0/node.exe';
const DSH_BIN = 'D:/npm-cache/_npx/b86ed90107c62dab/node_modules/@deepseek-ai/dsh/lib/bin.js';
const tab = process.argv[2] || 'jobs';
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 1. build（含部署）
execSync(`"${NODE22}" ${ROOT}/apps/dsh-ui/scripts/build.mjs`, { stdio: 'inherit' });

// 2. 重启 DSH
try { execSync(`powershell -Command "Get-CimInstance Win32_Process -Filter \\"Name='node.exe'\\" | Where-Object { $_.CommandLine -like '*bin.js*web*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"`, { stdio: 'ignore' }); } catch {}
await sleep(2000);
spawn(NODE22, [DSH_BIN, 'web'], { cwd: 'D:/归档项目/新技术试验/agent/deepseek harness', detached: true, stdio: 'ignore' }).unref();
await sleep(13000);

// 3. 浏览器验证
const B = 'http://localhost:3456';
const ev = async (tid, js) => {
  const r = await fetch(`${B}/eval?target=${tid}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: js });
  return (await r.json()).value;
};

const targets = await (await fetch(B + '/targets')).json();
let tid = (targets.find(t => (t.url || '').includes('127.0.0.1:3080')) || {}).targetId;
if (tid) await fetch(`${B}/navigate?target=${tid}&url=${encodeURIComponent('http://127.0.0.1:3080?t=' + Date.now())}`);
else { const tabr = await (await fetch(B + '/new?url=' + encodeURIComponent('http://127.0.0.1:3080?t=' + Date.now()))).json(); tid = tabr.targetId; }
await sleep(4000);
await ev(tid, `(() => { localStorage.setItem('jl.tab','${tab}'); localStorage.setItem('jl.open','1'); return 1; })()`);
await fetch(`${B}/navigate?target=${tid}&url=${encodeURIComponent('http://127.0.0.1:3080?t2=' + Date.now())}`);
await sleep(9000);

const dom = await ev(tid, `(() => JSON.stringify({
  dock: !!document.querySelector('.jl-dock'),
  body: (document.querySelector('.jl-dock-body')||{innerText:''}).innerText.slice(0, 350)
}))()`);
console.log('验证(' + tab + '):', dom);
