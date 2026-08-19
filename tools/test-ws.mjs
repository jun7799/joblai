const B = 'http://localhost:3456';
const ev = async (tid, js) => {
  const r = await fetch(`${B}/eval?target=${tid}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: js });
  return (await r.json()).value;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

const targets = await (await fetch(B + '/targets')).json();
let tid = (targets.find(t => (t.url || '').includes('127.0.0.1:8601')) || {}).targetId;
if (tid) await fetch(`${B}/navigate?target=${tid}&url=${encodeURIComponent('http://127.0.0.1:8601?t=' + Date.now())}`);
else { const tab = await (await fetch(B + '/new?url=' + encodeURIComponent('http://127.0.0.1:8601'))).json(); tid = tab.targetId; }
await sleep(3000);

const r = await ev(tid, `(() => JSON.stringify({
  tabs: Array.from(document.querySelectorAll('.tab-btn')).map(b => b.innerText),
  activePage: document.querySelector('.tab-page.on')?.id,
  jobsHasTable: !!document.querySelector('#tab-jobs table')
}))()`);
console.log('8601 tab 化:', r);

await ev(tid, "showTab('greet')");
await sleep(300);
const r2 = await ev(tid, `(() => JSON.stringify({
  greetOn: document.getElementById('tab-greet').classList.contains('on'),
  jobsOff: !document.getElementById('tab-jobs').classList.contains('on'),
  greetItems: document.querySelectorAll('#tab-greet .greet-item').length
}))()`);
console.log('切换测试:', r2);
