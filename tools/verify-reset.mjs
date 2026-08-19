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

const r = await ev(tid, `(() => {
  const body = document.querySelector('.jl-dock-body');
  const cs = body ? getComputedStyle(body) : null;
  return JSON.stringify({
    wizard: !!body,
    head: body ? body.innerText.slice(0, 50) : null,
    scrollable: body ? (body.scrollHeight > body.clientHeight ? '可滚动(overflow-y:' + cs.overflowY + ')' : '内容未溢出') : '无body'
  });
})()`);
console.log('复位+向导接管:', r);
