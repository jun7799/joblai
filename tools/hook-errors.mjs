/** 抓 DSH 页面 console 错误（插件崩溃日志） */
const sleep = ms => new Promise(r => setTimeout(r, ms));
const B = 'http://localhost:3456';
const ev = async (tid, js) => {
  const r = await fetch(`${B}/eval?target=${tid}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: js });
  return (await r.json()).value;
};

const targets = await (await fetch(B + '/targets')).json();
const tid = (targets.find(t => (t.url || '').includes('127.0.0.1:3080')) || {}).targetId;

// 注入错误钩子（persist 到 sessionStorage，reload 后仍可读——不，reload 清 window；用 localStorage）
await ev(tid, `(() => {
  localStorage.setItem('__jlLog', '[]');
  const push = (t, args) => { try { const l = JSON.parse(localStorage.getItem('__jlLog')||'[]'); l.push(t + ' ' + args.map(a => { try { return typeof a === 'string' ? a : JSON.stringify(a); } catch { return String(a); } }).join(' ').slice(0, 500)); localStorage.setItem('__jlLog', JSON.stringify(l.slice(-50))); } catch {} };
  window.__hook = { err: push };
  console.error = (...a) => { push('[error]', a); };
  console.warn = (...a) => { push('[warn]', a); };
  window.addEventListener('error', e => push('[uncaught]', [e.message + ' @ ' + (e.filename||'') + ':' + e.lineno]));
  window.addEventListener('unhandledrejection', e => push('[rejection]', [String(e.reason && e.reason.message || e.reason)]));
  return 'hooks installed';
})()`);
await fetch(`${B}/navigate?target=${tid}&url=http://127.0.0.1:3080`);
await sleep(8000);

const log = await ev(tid, `(() => localStorage.getItem('__jlLog'))()`);
console.log('页面日志:');
try { JSON.parse(log).slice(-25).forEach(l => console.log(' ', l.slice(0, 180))); } catch { console.log(log && log.slice(0, 2000)); }

const dom = await ev(tid, `(() => JSON.stringify({ jl: document.querySelectorAll('[class*=jl-]').length }))()`);
console.log('DOM:', dom);
