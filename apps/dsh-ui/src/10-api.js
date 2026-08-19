// API 客户端 + hooks + 异步任务管理（8601）
const JOBLAI_BASE = "http://127.0.0.1:8601";

async function api(path, opts) {
  const r = await fetch(JOBLAI_BASE + path, opts);
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}
const post = (path, body) => api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
const patch = (path, body) => api(path, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });

function useJson(path) {
  const [state, setState] = React.useState({ loading: true, path });
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => {
    let dead = false;
    setState({ loading: true, path });
    api(path).then(v => { if (!dead) setState({ data: v, path }); })
      .catch(err => { if (!dead) setState({ error: String(err.message || err), path }); });
    return () => { dead = true; };
  }, [path, tick]);
  return { ...state, reload: () => setTick(t => t + 1) };
}

/* ── 异步任务（collect/enrich/match/draft）模块级单例，多页共享 ── */
const TASKS = { collect: "/api/collect", enrich: "/api/enrich", match: "/api/match", draft: "/api/greet-draft", goal: "/api/goal-advisor", send: "/api/greet-send" };
const taskState = {};   // key → {running, logs, result, error, listeners:Set}
function emit(k) { (taskState[k].listeners || []).forEach(fn => fn()); }
function startTask(key, body) {
  let st = taskState[key];
  if (!st) st = taskState[key] = { listeners: new Set() };
  if (st.running) return;
  st.running = true; st.logs = []; st.error = null; st.result = null;
  emit(key);
  post(TASKS[key], body || {}).then(() => {
    const timer = setInterval(async () => {
      try {
        const s = await api(TASKS[key] + "/status");
        st.logs = (s.logs || []).map(l => "[" + l.step + "] " + l.msg);
        if (!s.running) {
          clearInterval(timer);
          st.running = false; st.result = s.lastResult; st.error = s.error || null;
          emit(key);
        } else emit(key);
      } catch (e) { /* 抖动忽略 */ }
    }, 2000);
  }).catch(e => { st.running = false; st.error = String(e.message || e); emit(key); });
}
function useTask(key) {
  const [, force] = React.useState(0);
  React.useEffect(() => {
    if (!taskState[key]) taskState[key] = { listeners: new Set() };
    const fn = () => force(x => x + 1);
    taskState[key].listeners.add(fn);
    return () => taskState[key].listeners.delete(fn);
  }, [key]);
  return { ...(taskState[key] || {}), start: (body) => startTask(key, body) };
}
const summarize = {
  collect: r => r ? `新增 ${r.new}，更新 ${r.updated}，补全 ${r.enriched ?? 0}` : "",
  enrich: r => r ? `检查 ${r.checked}，修复 ${r.fixed}` : "",
  match: r => r ? `匹配 ${r.matched} 个（${r.model}）` : "",
  draft: r => r ? `生成 ${r.saved} 条文案` : "",
  goal: r => r ? "策略卡已生成" : "",
  send: r => r ? (r.dryRun ? `彩排完成：链路正常 ${r.ok} 条` : `发送成功 ${r.ok}，跳过 ${r.skip}`) : "",
};
