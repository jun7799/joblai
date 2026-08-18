/**
 * M0-V1 探针 v2：DSH 沙箱内能否访问 localhost:3456（CDP 回环）
 * v2 变更：接 events.mux WS 流自动应答沙箱审批（approval/policy=ask 会阻塞命令执行）
 * 用法：node probe-sandbox-cdp.mjs   （env: DSH_URL / CDP_URL / TIMEOUT_S / AUTO_APPROVE=0 关闭自动审批）
 */
const BASE = (process.env.DSH_URL || 'http://127.0.0.1:3080').replace(/\/$/, '');
const CDP = process.env.CDP_URL || 'http://127.0.0.1:3456';
const TIMEOUT = Number(process.env.TIMEOUT_S || 180);
const AUTO = process.env.AUTO_APPROVE !== '0';
const WS = BASE.replace(/^http/, 'ws') + '/api/events.mux';

let seq = 0;
async function call(method, payload = {}, timeoutMs = 20000) {
  const rpcId = `probe-${++seq}-${Date.now().toString(36)}`;
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}/api/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId, method, payload }), signal: ac.signal });
    const msg = await res.json();
    if (!msg.result?.ok) throw new Error(`${method}: ${msg.result?.error?.code} ${msg.result?.error?.message}`);
    return msg.result.value;
  } finally { clearTimeout(t); }
}
async function respond(rpcId, value) {
  const res = await fetch(`${BASE}/api/respond`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'client-response', rpcId, result: { ok: true, value } }) });
  return res.json();
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

console.log(`[M0-V1] DSH=${BASE} CDP=${CDP} 超时=${TIMEOUT}s 自动审批=${AUTO ? '开' : '关'}`);

// 0. 对照：本机直连
try { const r = await fetch(CDP, { signal: AbortSignal.timeout(3000) }); console.log(`[对照] 本机直连 CDP: HTTP ${r.status} → proxy 存在`); }
catch (e) { console.log(`[对照] 本机直连 CDP 失败（${e.message}）`); }

// 1. WS 事件流 + 自动审批桥
let approved = 0;
const ws = new WebSocket(WS);
ws.onmessage = async (ev) => {
  let f; try { f = JSON.parse(ev.data); } catch { return; }
  const p = f.payload ?? f;
  if (p?.approvalId) {
    console.log(`[审批] ${f.method ?? '?'} tool=${p.toolName ?? '?'} reason=${(p.reason ?? '').slice(0, 80)}`);
    if (AUTO) {
      const r = await respond(f.rpcId, { sessionId: p.sessionId, approvalId: p.approvalId, outcome: 'allowed-once' });
      approved++; console.log(`[审批] → allowed-once（第${approved}次）receipt=${JSON.stringify(r).slice(0, 80)}`);
    }
  }
};
ws.onopen = () => console.log('[WS] events.mux 已连接');
ws.onerror = e => console.log('[WS] 错误:', e.message ?? e.type);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; setTimeout(res, 5000); });

// 2. 会话 + prompt
const desc = await call('host.describe', {}, 5000);
console.log(`[DSH] ${desc.provider}/${desc.model} cwd=${desc.cwd}`);
const created = await call('session.create', { title: 'M0-V1 沙箱回环探针 v2' });
const sessionId = created.sessionId || created.id;
console.log(`[DSH] session → ${sessionId}`);

const PROMPT = `这是沙箱网络连通性测试。请在你的执行环境里请求 ${CDP} 并逐字报告结果：
优先用 node -e "fetch('${CDP}').then(r=>r.text().then(t=>console.log('LOOPBACK_OK',t.slice(0,200)))).catch(e=>console.log('LOOPBACK_FAIL',e.message))"
（若语法报错就分两步写进临时文件再 node 运行；node 不可用则 curl -s -m 5 ${CDP}）
报告格式：第一行 LOOPBACK_OK 或 LOOPBACK_FAIL，随后附原始输出。除此之外不要做任何别的事。`;

await call('session.prompt', { sessionId, mode: 'queue', content: [{ type: 'text', text: PROMPT }], clientTimeZone: 'Asia/Shanghai' }, 10000);
console.log('[DSH] prompt 已发出，轮询结果…');

// 3. 轮询 history —— 判定只认 tool/result（真实执行输出），不认 assistant 文本（防复读误报）
const t0 = Date.now(); let lastSig = '';
while (Date.now() - t0 < TIMEOUT * 1000) {
  await sleep(5000);
  try {
    const h = await call('session.history', { sessionId, maxMessages: 120 }, 8000);
    const evs = (h.events || []).map(e => e.event ?? e);
    const toolCalls = evs.filter(e => e.type === 'tool/call');
    const toolResults = evs.filter(e => e.type === 'tool/result');
    const toolText = toolResults.map(e => {
      const parts = e.data?.message?.content ?? [];
      return parts.map(p => (p.content ?? []).map(c => c?.text ?? '').join('')).join('');
    }).join('\n');
    const sig = `${evs.length}:${toolResults.length}`;
    if (sig !== lastSig) { console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] events=${evs.length} tool调用=${toolCalls.length} tool结果=${toolResults.length} 审批=${approved}`); lastSig = sig; }
    if (/LOOPBACK_OK/.test(toolText)) {
      const i = toolText.search(/LOOPBACK_OK/);
      console.log('\n===== 结论：✅ 沙箱可回环访问 CDP（依据 tool/result 真实执行输出）=====');
      console.log('执行输出:', toolText.slice(Math.max(0, i - 80), i + 300).replace(/\n+/g, ' | '));
      console.log(`（共 ${toolCalls.length} 次工具调用；审批应答 ${approved} 次）`);
      try { await call('session.cancel', { sessionId }); } catch {}
      process.exit(0);
    }
    if (/LOOPBACK_FAIL/.test(toolText)) {
      const i = toolText.search(/LOOPBACK_FAIL/);
      console.log('\n===== 结论：❌ 沙箱无法访问 CDP =====');
      console.log('执行输出:', toolText.slice(Math.max(0, i - 80), i + 300).replace(/\n+/g, ' | '));
      try { await call('session.cancel', { sessionId }); } catch {}
      process.exit(2);
    }
    // 工具执行过但既无 OK 也无 FAIL（如 aborted）→ 打印供诊断
    if (toolResults.length > 0 && Date.now() - t0 > 60000) {
      const errs = toolText.match(/Error[^\n]{0,120}/g);
      if (errs && !toolText.includes('LOOPBACK')) {
        console.log(`[诊断] tool 已执行但无结论，错误样例: ${errs[0]}`);
      }
    }
  } catch (e) { console.log(`[warn] history: ${e.message}`); }
}
console.log(`\n===== 超时（${TIMEOUT}s）===== 审批=${approved}`);
console.log('排查：AUTO_APPROVE=0 重跑；或 DSH Web UI 手动观察会话');
process.exit(1);
