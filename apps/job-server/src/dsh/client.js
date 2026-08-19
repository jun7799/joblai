/**
 * JobLai DSH 适配层 — 精简自茶餐厅 office-server（M0 探针实测验证的调用模式）
 * 职责：把「LLM 活」派给 DSH（脑）——建会话 → prompt → 轮询拿最终回复
 * 契约：POST /api/<method>，method 形如 session.create / session.prompt / session.history
 */
const DEFAULT_BASE = process.env.DSH_URL || 'http://127.0.0.1:3080';

export class DshClient {
  constructor(base = DEFAULT_BASE, { workspaceId } = {}) {
    this.base = base.replace(/\/$/, '');
    this.workspaceId = workspaceId || null;   // 会话统一归属 JobLai 工作区
    this.seq = 0;
  }

  async call(method, payload = {}, { timeoutMs = 20000 } = {}) {
    const rpcId = `joblai-${++this.seq}-${Date.now().toString(36)}`;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const res = await fetch(`${this.base}/api/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'client-request', rpcId, method, payload }),
        signal: ac.signal,
      });
      if (!res.ok) throw new Error(`DSH HTTP ${res.status}`);
      const msg = await res.json();
      if (!msg.result?.ok) throw new Error(`DSH ${msg.result?.error?.code}: ${msg.result?.error?.message}`);
      return msg.result.value;
    } finally { clearTimeout(timer); }
  }

  /** 健康探测：返回 {ok, model} 或 {ok:false, hint} */
  async health() {
    try {
      const d = await this.call('host.describe', {}, { timeoutMs: 4000 });
      return { ok: true, provider: d.provider, model: d.model };
    } catch (e) {
      return { ok: false, hint: e.message + '（DSH 未启动？npx @deepseek-ai/dsh web 或 start-dsh-web.bat）' };
    }
  }

  /** 派一个 LLM 任务：建会话（自动归属 JobLai 工作区）→ prompt → 轮询直到拿到 assistant 最终回复文本 */
  async ask(prompt, { title = 'JobLai', waitMs = 120000, pollMs = 3000, onTick } = {}) {
    const created = await this.call('session.create', { title, ...(this.workspaceId ? { workspaceId: this.workspaceId } : {}) });
    const sessionId = created.sessionId || created.id;
    await this.call('session.prompt', {
      sessionId, mode: 'queue',
      content: [{ type: 'text', text: prompt }],
      clientTimeZone: 'Asia/Shanghai',
    });
    const t0 = Date.now();
    let lastText = '';
    while (Date.now() - t0 < waitMs) {
      await new Promise(r => setTimeout(r, pollMs));
      try {
        const h = await this.call('session.history', { sessionId, maxMessages: 100 }, { timeoutMs: 8000 });
        const evs = (h.events || []).map(e => e.event ?? e);
        // 最终回复：assistant/message 事件 → data.message.content[]，只取 type:text 块（排除 reasoning）
        const finals = evs.filter(e => e.type === 'assistant/message' && e.data?.message);
        if (finals.length > 0) {
          const f = finals[finals.length - 1];
          const blocks = f.data.message.content ?? [];
          const text = (Array.isArray(blocks) ? blocks : [])
            .filter(b => b?.type === 'text').map(b => b?.text ?? '').join('');
          if (text.trim()) return text;
        }
        const running = evs.some(e => e.type === 'turn/start') && !evs.some(e => e.type === 'turn/end');
        lastText = text(evs);
        onTick?.(running, evs.length);
      } catch { /* 轮询抖动忽略 */ }
    }
    throw new Error(`DSH 任务超时（${waitMs / 1000}s）。最后状态：${lastText.slice(0, 120)}`);
  }
}

function text(evs) {
  return evs.filter(e => e.type === 'assistant/chunk' && e.data)
    .map(e => e.data.text ?? e.data.delta ?? '').join('').slice(0, 200);
}
