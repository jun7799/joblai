const B = 'http://localhost:3456';
const ev = async (tid, js) => {
  const r = await fetch(`${B}/eval?target=${tid}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: js });
  return (await r.json()).value;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const targets = await (await fetch(B + '/targets')).json();
const tid = (targets.find(t => (t.url || '').includes('127.0.0.1:8601')) || {}).targetId;
await fetch(`${B}/navigate?target=${tid}&url=${encodeURIComponent('http://127.0.0.1:8601?t=' + Date.now())}`);
await sleep(3000);
const r = await ev(tid, `(() => {
  const tj = document.getElementById('tab-jobs');
  return JSON.stringify({
    tabJobsExists: !!tj,
    tableInDoc: !!document.querySelector('table'),
    tableInTab: tj ? !!tj.querySelector('table') : null,
    tabJobsChildren: tj ? tj.children.length : 0,
    rows: document.querySelectorAll('#tbody tr').length,
    htmlLen: document.documentElement.outerHTML.length
  });
})()`);
console.log(r);
