/** 诊断：模块加载器里 joblai 的状态 */
const B = 'http://localhost:3456';
const ev = async (tid, js) => {
  const r = await fetch(`${B}/eval?target=${tid}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: js });
  return (await r.json()).value;
};

const targets = await (await fetch(B + '/targets')).json();
const tid = (targets.find(t => (t.url || '').includes('127.0.0.1:3080')) || {}).targetId;

const info = await ev(tid, `(() => {
  const ml = window.__ModuleLoader__;
  const boot = window.__DSH_BOOT__;
  let graph = null;
  try { graph = boot && boot.graph ? Object.keys(boot.graph) : null; } catch (e) {}
  if (!graph && boot) { try { graph = Object.keys(boot); } catch (e) {} }
  return JSON.stringify({
    ml: !!ml,
    mlKeys: ml ? Object.keys(ml) : null,
    graphCount: graph ? graph.length : null,
    joblaiInGraph: graph ? graph.filter(k => String(k).includes('joblai')) : null,
    sample: graph ? graph.slice(0, 8) : null
  });
})()`);
console.log('加载器:', info);

const imp = await ev(tid, `(async () => {
  try {
    const m = await window.__ModuleLoader__.import('@joblai/dsh-ui');
    return JSON.stringify({ ok: true, keys: Object.keys(m || {}) });
  } catch (e) { return JSON.stringify({ ok: false, err: String((e && e.message) || e), stack: String((e && e.stack) || '').slice(0, 600) }); }
})()`);
console.log('手动import:', imp);
