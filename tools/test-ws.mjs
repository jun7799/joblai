const B = 'http://localhost:3456';
const targets = await (await fetch(B + '/targets')).json();
let tid = (targets.find(t => (t.url || '').includes('127.0.0.1:3080')) || {}).targetId;
if (!tid) { const tab = await (await fetch(B + '/new?url=' + encodeURIComponent('http://127.0.0.1:3080'))).json(); tid = tab.targetId; }
else await fetch(`${B}/navigate?target=${tid}&url=${encodeURIComponent('http://127.0.0.1:3080?v=' + Date.now())}`);
await new Promise(r => setTimeout(r, 10000));
const ev = async (js) => {
  const r = await fetch(`${B}/eval?target=${tid}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: js });
  return (await r.json()).value;
};
// 点击一个会话
await ev(`(() => {
  const items = Array.from(document.querySelectorAll('span[class*=_root_]')).filter(el => el.offsetParent && el.innerText.length > 4 && !el.innerText.includes('JobLai'));
  if (items[0]) items[0].click(); return 1;
})()`);
await new Promise(r => setTimeout(r, 5000));
const r = await ev(`(() => JSON.stringify({
  handle: !!document.querySelector('.jl-handle'),
  dock: !!document.querySelector('.jl-dock'),
  style: !!document.getElementById('joblai-ui-style'),
  jl: document.querySelectorAll('[class*=jl-]').length,
  version: window.__DSH_BOOT__?.entries?.find(e => String(e.id).includes('joblai'))?.rev || 'not-in-boot'
}))()`);
console.log('JobLai 插件:', r);
