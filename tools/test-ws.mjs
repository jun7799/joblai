// 验证 dock 挤压布局：展开/收起/拖宽时 DSH 主区（body padding + 主内容宽度）联动
const B = 'http://localhost:3456';
const ev = async (tid, js) => {
  const r = await fetch(`${B}/eval?target=${tid}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: js });
  return (await r.json()).value;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const targets = await (await fetch(B + '/targets')).json();
let tid = (targets.find(t => (t.url || '').includes('127.0.0.1:3080')) || {}).targetId;
if (tid) await fetch(`${B}/navigate?target=${tid}&url=${encodeURIComponent('http://127.0.0.1:3080?t=' + Date.now())}`);
else { const tab = await (await fetch(B + '/new?url=' + encodeURIComponent('http://127.0.0.1:3080'))).json(); tid = tab.targetId; }
await sleep(9000);

const state = async () => await ev(tid, `(() => JSON.stringify({
  bodyPad: document.body.style.paddingRight || '(none)',
  dockW: (document.querySelector('.jl-dock')||{getBoundingClientRect(){return{width:0}}}).getBoundingClientRect().width,
  mainW: (document.querySelector('main') || document.querySelector('[class*=conversation]') || document.body).getBoundingClientRect().width,
  innerW: window.innerWidth,
  scrollbarX: document.documentElement.scrollWidth > window.innerWidth
}))()`);

await ev(tid, `(() => { localStorage.setItem('jl.open','1'); localStorage.setItem('jl.width','500'); return 1; })()`);
await fetch(`${B}/navigate?target=${tid}&url=${encodeURIComponent('http://127.0.0.1:3080?t2=' + Date.now())}`);
await sleep(9000);
console.log('展开500px:', await state());

// 模拟拖宽：改 localStorage 后刷新验证；再验证收起
await ev(tid, `(() => { const d = document.querySelector('.jl-dock'); if (d) d.style.width = '700px'; window.dispatchEvent(new Event('resize')); return 1; })()`);
await sleep(400);
// 直接触发 React 状态（无真实拖拽，靠 effect 验证）——读当前 pad 即可
console.log('当前:', await state());

await ev(tid, `(() => { localStorage.setItem('jl.open','0'); return 1; })()`);
await fetch(`${B}/navigate?target=${tid}&url=${encodeURIComponent('http://127.0.0.1:3080?t3=' + Date.now())}`);
await sleep(8000);
console.log('收起后:', await state());
