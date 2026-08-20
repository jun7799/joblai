const B = 'http://localhost:3456';
const targets = await (await fetch(B + '/targets')).json();
const t8601 = targets.find(t => (t.url || '').includes('8601'));
const ev = async (js) => {
  const r = await fetch(`${B}/eval?target=${t8601.targetId}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: js });
  return (await r.json()).value;
};
// 查 table 和 pager 的父链 + 各 tab 的实际内容预览
const r = await ev(`(() => {
  const result = {};
  // table 的父
  const table = document.querySelector('table');
  result.tableParent = table?.closest('.tab-page')?.id || 'NOT in any tab-page!';
  result.tableVisible = table?.offsetParent !== null;
  // body 直接子元素列表
  result.bodyChildren = Array.from(document.body.children).map(c =>
    c.tagName + (c.id ? '#' + c.id : '') + (c.className ? '.' + String(c.className).split(' ')[0] : '') + ' [' + (c.innerText || '').slice(0, 20) + ']'
  ).slice(0, 15);
  return JSON.stringify(result);
})()`);
console.log(r);
