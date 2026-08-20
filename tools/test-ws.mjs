const B = 'http://localhost:3456';
const ev = async (tid, js) => {
  const r = await fetch(`${B}/eval?target=${tid}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: js });
  return (await r.json()).value;
};
const targets = await (await fetch(B + '/targets')).json();
const tid = (targets.find(t => (t.url || '').includes('127.0.0.1:3080')) || {}).targetId;

// 1. 用 JS 命令清浏览器缓存相关存储
await ev(tid, `(() => {
  // 清 localStorage 里 JobLai 相关的（dock 状态可能卡在坏的）
  ['jl.open', 'jl.width', 'jl.tab', 'jl.wzStep', 'jl.tab8601'].forEach(k => localStorage.removeItem(k));
  // 清 service worker（如果有）
  if (navigator.serviceWorker) navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister()));
  return 'cleared';
})()`);
console.log('存储已清');

// 2. 硬刷新（location.reload 带 cache bypass 模拟）
await ev(tid, `location.reload(true)`);
await new Promise(r => setTimeout(r, 10000));

// 3. 点击一个会话（跳过 workspace 标题）
const clicked = await ev(tid, `(() => {
  const items = Array.from(document.querySelectorAll('span[class*=_root_]'))
    .filter(el => el.offsetParent && el.innerText.length > 4 && el.innerText.length < 60 && !el.innerText.includes('JobLai') && !el.innerText.includes('求职'));
  if (items[0]) { items[0].click(); return 'ok: ' + items[0].innerText.slice(0, 20); }
  return 'none';
})()`);
console.log('会话点击:', clicked);
await new Promise(r => setTimeout(r, 5000));

const dom = await ev(tid, `(() => JSON.stringify({
  dock: !!document.querySelector('.jl-dock'),
  handle: !!document.querySelector('.jl-handle'),
  jl: document.querySelectorAll('[class*=jl-]').length,
  styleContent: (document.getElementById('joblai-ui-style')||{textContent:''}).textContent.length
}))()`);
console.log('DOM:', dom);

// 4. 如果还没有，试看 boot graph 的 rev 是否与服务端一致
const rev = await ev(tid, `(() => {
  const e = window.__DSH_BOOT__ && window.__DSH_BOOT__.entries
    ? window.__DSH_BOOT__.entries.find(x => String(x.id).includes('joblai')) : null;
  return e ? e.rev + ' url=' + e.url : 'not-in-boot';
})()`);
console.log('boot rev:', rev);
