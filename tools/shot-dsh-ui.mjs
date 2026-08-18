/** P1 终验：dock 面板操作与四页签 */
const sleep = ms => new Promise(r => setTimeout(r, ms));
const B = 'http://localhost:3456';
const fs = await import('node:fs');
const ev = async (tid, js) => (await (await fetch(`${B}/eval?target=${tid}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: js })).json()).value;

const targets = await (await fetch(B + '/targets')).json();
let tid = (targets.find(t => (t.url || '').includes('127.0.0.1:3080')) || {}).targetId;
if (!tid) { const tab = await (await fetch(B + '/new?url=' + encodeURIComponent('http://127.0.0.1:3080'))).json(); tid = tab.targetId; }
else { await fetch(`${B}/navigate?target=${tid}&url=http://127.0.0.1:3080`); }
await sleep(7000);

// localStorage 置为展开（dock 状态记忆）
await ev(tid, `(() => { localStorage.setItem('jl.open','1'); localStorage.setItem('jl.width','460'); return 1; })()`);
await fetch(`${B}/navigate?target=${tid}&url=http://127.0.0.1:3080`);
await sleep(7000);

const dock = await ev(tid, `(() => { const d = document.querySelector('.jl-dock'); return JSON.stringify({ dock: !!d, width: d?.style.width, tabs: Array.from(document.querySelectorAll('.jl-tab')).map(x=>x.innerText), rows: document.querySelectorAll('.jl-row').length, body: d ? d.innerText.slice(0, 260) : null }); })()`);
console.log('Dock 状态:', dock);

// 交互测试：切到打招呼页签
await ev(tid, `(() => { const t = Array.from(document.querySelectorAll('.jl-tab')).find(x=>x.innerText.includes('打招呼')); t?.click(); return 1; })()`);
await sleep(1500);
const greet = await ev(tid, `(() => { const d = document.querySelector('.jl-dock-body'); return JSON.stringify({ greet: d ? d.innerText.slice(0, 200) : null }); })()`);
console.log('打招呼页:', greet);

// 隐藏 → 把手出现
await ev(tid, `(() => { Array.from(document.querySelectorAll('.jl-dock-head button')).find(b=>b.innerText.includes('»'))?.click(); return 1; })()`);
await sleep(800);
const hidden = await ev(tid, `(() => JSON.stringify({ dock: !!document.querySelector('.jl-dock'), handle: !!document.querySelector('.jl-handle') }))()`);
console.log('隐藏测试:', hidden);

// 把手展开还原
await ev(tid, `(() => { document.querySelector('.jl-handle')?.click(); return 1; })()`);
await sleep(800);

const shot = await fetch(`${B}/screenshot?target=${tid}`);
fs.writeFileSync('C:/Users/44162/AppData/Local/Temp/dsh_dock.png', Buffer.from(await shot.arrayBuffer()));
console.log('截图完成');
