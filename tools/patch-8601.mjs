// 8601 勾选生成+文案编辑+已发送置灰（普通字符串拼接，避免模板转义地狱）
import fs from 'node:fs';
const f = 'apps/job-web/index.html';
let s = fs.readFileSync(f, 'utf-8');
const rep = (a, b) => { if (!s.includes(a)) { console.log('未命中:', a.slice(0, 60)); return false; } s = s.replace(a, b); return true; };

// 1. state 加 picked
rep('const state = { page: 1, pageSize: 50, total: 0 };',
    'const state = { page: 1, pageSize: 50, total: 0, picked: {} };');

// 2. 职位行加勾选（在★前插一列）
rep('    <tr>\n      <td><span class="fav ${j.favorite?\'on\':\'\'}"',
    '    <tr>\n      <td>${j.status === \'新发现\' ? `<input type="checkbox" ${state.picked[j.id]?\'checked\':\'\'} onchange="togglePick(${j.id}, this.checked)" style="accent-color:var(--accent)" title="勾选生成打招呼文案">` : \'\'}</td>\n      <td><span class="fav ${j.favorite?\'on\':\'\'}"');
rep('<th style="width:34px">★</th><th style="width:52px">AI匹配</th>',
    '<th style="width:30px">✍</th><th style="width:34px">★</th><th style="width:52px">AI匹配</th>');
// 空数据 colspan 10→11
rep("暂无数据——点右上「采集一轮」试试</td></tr>';",
    "暂无数据——点右上「采集一轮」试试</td></tr>';");

// 3. 勾选逻辑与生成按钮
rep('function toast(',
    [
      'function togglePick(id, v){ state.picked[id]=v; renderPickBar(); }',
      'function pickedIds(){ return Object.entries(state.picked).filter(([,v])=>v).map(([k])=>Number(k)); }',
      'function renderPickBar(){',
      '  const n = pickedIds().length;',
      '  const bar = document.getElementById(\'pickBar\');',
      '  if (!bar) return;',
      '  bar.style.display = n ? \'\' : \'none\';',
      '  bar.innerHTML = n ? `已选 ${n} 个岗位 <button class="primary sm" onclick="genPicked()" ${n>10?\'disabled title="最多10个/批"\':\'\'}>✍ 生成打招呼文案${n>10?\'（超10上限）\':\'\'}</button> <button class="sm" onclick="clearPick()">取消选择</button>` : \'\';',
      '}',
      'async function genPicked(){',
      '  const ids = pickedIds().slice(0, 10);',
      '  if (!ids.length) return;',
      '  clearPick();',
      '  await runTask(\'/api/greet-draft\', \'文案生成\', { ids });',
      '}',
      'function clearPick(){ state.picked = {}; renderPickBar(); load(); }',
      'function toast(',
    ].join('\n'));
rep('<div class="filters">',
    '<div id="pickBar" style="display:none;margin:10px 22px 0;border:1px solid rgba(180,85,47,.4);background:var(--accent-bg);border-radius:10px;padding:8px 14px;font-size:12.5px"></div>\n\n<div class="filters">');

// 4. 文案编辑 + 已发送置灰禁选（替换 loadGreetings 的渲染）
const oldRender = s.match(/  \$\('#greetList'\)\.innerHTML = gs\.length[\s\S]*?暂无文案——先收藏★岗位，或点上方生成<\/div>';/);
if (oldRender) {
  const newRender = [
    '  $(\'#greetList\').innerHTML = gs.length ? gs.map(g=>{',
    '    const sent = g.result && g.result !== \'草稿\';',
    '    return `',
    '    <div class="greet-item" style="${sent?\'opacity:.6\':\'\'}">',
    '      <div class="greet-head">',
    '        <input type="checkbox" class="greet-cb" value="${g.id}" style="accent-color:var(--accent)" ${sent?\'disabled\':\'\'}>',
    '        <b>${esc(g.company||\'\')}</b> · ${esc((g.title||\'\').slice(0,26))} <span class="salary">${esc(g.salary||\'\')}</span>',
    '        ${sent ? `<span class="iv-tag" style="color:var(--ok)">✓ ${esc(g.result)} ${g.sent_at?esc(g.sent_at.slice(5,10)):\'\'}</span>` : \'<span class="iv-tag" style="color:var(--accent)">草稿</span>\'}',
    '        ${sent?\'\':`<button class="sm" onclick="editGreet(${g.id})">✏ 改</button>`}',
    '      </div>',
    '      <div class="greet-msg" id="gm-${g.id}">${esc(g.message)}</div>',
    '    </div>`}).join(\'\') : \'<div style="color:var(--ink-3);padding:8px 0">暂无文案——职位列表勾选岗位点「生成文案」，或收藏★后生成</div>\';',
  ].join('\n');
  s = s.replace(oldRender[0], newRender);
  console.log('文案渲染替换 OK');
} else console.log('文案渲染未命中');

rep('function selAllDrafts(v){ document.querySelectorAll(\'.greet-cb\').forEach(c=>c.checked=v); }',
    [
      'function selAllDrafts(v){ document.querySelectorAll(\'.greet-cb:not(:disabled)\').forEach(c=>c.checked=v); }',
      'async function editGreet(id){',
      '  const el = document.getElementById(\'gm-\' + id);',
      '  if (!el || el.dataset.editing) return;',
      '  el.dataset.editing = \'1\';',
      '  const orig = el.textContent;',
      '  el.innerHTML = `<textarea style="width:100%;min-height:90px;font:inherit">${orig}</textarea><div style="margin-top:4px"><button class="primary sm" onclick="saveGreet(${id})">保存</button> <button class="sm" onclick="loadGreetings()">取消</button></div>`;',
      '}',
      'async function saveGreet(id){',
      '  const ta = document.querySelector(\'#gm-\' + id + \' textarea\');',
      '  if (!ta) return;',
      '  const r = await (await fetch(\'/api/greetings/\'+id, { method:\'PATCH\', headers:{\'Content-Type\':\'application/json\'}, body: JSON.stringify({message: ta.value}) })).json();',
      '  toast(r.ok ? \'文案已更新\' : r.error);',
      '  if (r.ok) loadGreetings();',
      '}',
    ].join('\n'));

fs.writeFileSync(f, s, 'utf-8');
console.log('8601 patch 完成');
