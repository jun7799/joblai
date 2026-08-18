/** P0 终验：刷新 DSH → 点 JobLai → 面板真实数据截图 */
const sleep = ms => new Promise(r => setTimeout(r, ms));
const B = 'http://localhost:3456';
const fs = await import('node:fs');

const ev = async (tid, js) => (await (await fetch(`${B}/eval?target=${tid}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: js })).json()).value;

// 复用已开的 3080 tab（或新开）
const targets = await (await fetch(B + '/targets')).json();
let tid = (targets.find(t => (t.url || '').includes('127.0.0.1:3080')) || {}).targetId;
if (!tid) {
  const tab = await (await fetch(B + '/new?url=' + encodeURIComponent('http://127.0.0.1:3080'))).json();
  tid = tab.targetId;
  await sleep(6000);
} else {
  await fetch(`${B}/navigate?target=${tid}&url=http://127.0.0.1:3080`);
  await sleep(6000);
}

const found = await ev(tid, `(() => { const b = Array.from(document.querySelectorAll('button')).find(x => (x.innerText||'').includes('JobLai')); return JSON.stringify({ found: !!b }); })()`);
console.log('入口:', found);
if (found.includes('true')) {
  await ev(tid, `(() => { Array.from(document.querySelectorAll('button')).find(x => (x.innerText||'').includes('JobLai')).click(); return 1; })()`);
  await sleep(3000);
  const panel = await ev(tid, `(() => { const p = document.querySelector('.jl-panel'); return JSON.stringify({ text: p ? p.innerText.slice(0, 400) : null }); })()`);
  console.log('面板内容:', panel);
  await sleep(500);
}
const shot = await fetch(`${B}/screenshot?target=${tid}`);
fs.writeFileSync('C:/Users/44162/AppData/Local/Temp/dsh_joblai2.png', Buffer.from(await shot.arrayBuffer()));
console.log('截图完成');
