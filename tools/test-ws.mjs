const r = await (await fetch('http://127.0.0.1:8601/api/onboarding/workspace', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ dir: 'D:\\求职\\求职助手\\data' })
})).json();
console.log(JSON.stringify(r).slice(0, 260));
