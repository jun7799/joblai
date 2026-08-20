const B = 'http://localhost:3456';
const targets = await (await fetch(B + '/targets')).json();
const t8601 = targets.find(t => (t.url || '').includes('8601'));
if (!t8601) { console.log('无8601 tab'); process.exit(0); }
const ev = async (js) => {
  const r = await fetch(`${B}/eval?target=${t8601.targetId}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: js });
  return (await r.json()).value;
};
// 逐层检查 table 到 body 的 display/height/overflow
const r = await ev(`(() => {
  const table = document.querySelector('table');
  if (!table) return 'no table';
  const chain = [];
  let el = table;
  while (el && el !== document.body) {
    const cs = getComputedStyle(el);
    chain.push({
      tag: el.tagName,
      id: el.id || '',
      cls: String(el.className).slice(0, 25),
      display: cs.display,
      h: el.offsetHeight,
      scrollH: el.scrollHeight,
      overflow: cs.overflow,
      pos: cs.position
    });
    el = el.parentElement;
  }
  return JSON.stringify(chain);
})()`);
console.log(r);
