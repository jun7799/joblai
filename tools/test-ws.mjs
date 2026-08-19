// 重设工作目录触发 rename + 验证归属会话
const B = 'http://127.0.0.1:8601';
const r1 = await (await fetch(B + '/api/onboarding/workspace', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ dir: 'D:\\求职\\求职助手\\data' })
})).json();
console.log('重设目录:', r1.ok ? 'OK' : r1.error);

const call = async (method, payload = {}) => {
  const rpcId = 'w-' + Date.now().toString(36);
  const res = await fetch('http://127.0.0.1:3080/api/' + method, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'client-request', rpcId, method, payload }) });
  return (await res.json()).result;
};
const list = await call('workspace.list', {});
if (list.ok) {
  const ws = list.value.items.find(w => w.path.includes('求职助手'));
  console.log('工作区:', ws ? `「${ws.title}」 会话数=${ws.sessionIds.length}` : '未找到');
}
