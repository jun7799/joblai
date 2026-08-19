// 8601 一次性 tab 化重排（基于已恢复的稳定版，按真实区块顺序）
import fs from 'node:fs';
const f = 'apps/job-web/index.html';
let s = fs.readFileSync(f, 'utf-8');

// ── 1. CSS ──
s = s.replace('details.box{', `.tab-nav{display:flex;gap:2px;padding:0 22px;border-bottom:1px solid var(--line);margin-top:8px}
.tab-btn{background:none;border:none;border-bottom:2px solid transparent;border-radius:0;padding:9px 16px;font-size:13.5px;color:var(--ink-3);cursor:pointer}
.tab-btn:hover{color:var(--ink-2)}
.tab-btn.on{color:var(--ink);border-bottom-color:var(--accent);font-weight:600}
.tab-page{display:none}
.tab-page.on{display:block}
details.box{`);

// ── 2. 提取五个 details 的内部内容 ──
const grab = id => {
  const m = s.match(new RegExp(`<details class="box" id="${id}"[^>]*>[\\s\\S]*?<summary>[^<]*(<span[^>]*>[\\s\\S]*?</span>)?</summary>([\\s\\S]*?)</details>`));
  if (!m) throw new Error('未抓到 ' + id);
  return m[2];
};
const inner = {
  strategy: grab('strategyBox'),
  resume: grab('resumeBox'),
  greet: grab('greetBox'),
  iv: grab('ivBox'),
  funnel: grab('funnelBox'),
};
// 删除五个 details 块
s = s.replace(new RegExp(`<details class="box" id="strategyBox"[\\s\\S]*?</details>\\n?`, 'g'), '');
s = s.replace(new RegExp(`<details class="box" id="resumeBox"[\\s\\S]*?</details>\\n?`, 'g'), '');
s = s.replace(new RegExp(`<details class="box" id="greetBox"[\\s\\S]*?</details>\\n?`, 'g'), '');
s = s.replace(new RegExp(`<details class="box" id="ivBox"[\\s\\S]*?</details>\\n?`, 'g'), '');
s = s.replace(new RegExp(`<details class="box" id="funnelBox"[\\s\\S]*?</details>\\n?`, 'g'), '');

// ── 3. 提取 collect-box 与 pickBar ──
const cb = s.match(/<div class="collect-box" id="collectBox">[\s\S]*?<\/div>\n/);
const collectBoxHtml = cb ? cb[0] : '<div class="collect-box" id="collectBox"></div>';
if (cb) s = s.replace(cb[0], '');
const pb = s.match(/<div id="pickBar"[^>]*><\/div>\n?/);
const pickBarHtml = pb ? pb[0] : '<div id="pickBar" style="display:none"></div>';
if (pb) s = s.replace(pb[0], '');

// ── 4. 重组：setup-bar 后插 tab-nav + collect-box；tab-jobs 包住 filters+table+pager ──
s = s.replace('<div class="setup-bar" id="setupBar" style="display:none"></div>',
  `<div class="setup-bar" id="setupBar" style="display:none"></div>

<nav class="tab-nav" id="tabNav">
  <button class="tab-btn on" data-tab="jobs" onclick="showTab('jobs')">职位</button>
  <button class="tab-btn" data-tab="greet" onclick="showTab('greet')">打招呼</button>
  <button class="tab-btn" data-tab="interview" onclick="showTab('interview')">面试</button>
  <button class="tab-btn" data-tab="resume" onclick="showTab('resume')">简历</button>
  <button class="tab-btn" data-tab="funnel" onclick="showTab('funnel')">漏斗</button>
  <button class="tab-btn" data-tab="strategy" onclick="showTab('strategy')">⚙ 策略</button>
</nav>

${collectBoxHtml}`);

s = s.replace('<div class="filters">',
  `<div class="tab-page on" id="tab-jobs">
${pickBarHtml}
<div class="filters">`);

// pager 之后（<script> 前）收尾 tab-jobs 并追加其余 tab
s = s.replace('<script>',
  `</div><!-- /tab-jobs -->

<div class="tab-page" id="tab-greet">
<h3 style="margin:12px 22px 0;font-size:15px">📨 打招呼文案与发送 <span id="greetQuota" style="font-weight:400;color:var(--ink-3);font-size:12px"></span></h3>
${inner.greet}
</div>

<div class="tab-page" id="tab-interview">
<h3 style="margin:12px 22px 0;font-size:15px">🎤 面试准备与复盘</h3>
${inner.iv}
</div>

<div class="tab-page" id="tab-resume">
<h3 style="margin:12px 22px 0;font-size:15px">📄 简历工坊</h3>
${inner.resume}
</div>

<div class="tab-page" id="tab-funnel">
<h3 style="margin:12px 22px 0;font-size:15px">📊 求职漏斗（近 14 天收录 / 打招呼）</h3>
${inner.funnel}
</div>

<div class="tab-page" id="tab-strategy">
<h3 style="margin:12px 22px 0;font-size:15px">⚙ 抓取与匹配策略 <span style="font-weight:400;color:var(--ink-3);font-size:12px">（保存即生效；也可在 DSH 里对管家说）</span></h3>
${inner.strategy}
</div>

<script>`);

// ── 5. showTab + 记忆 + genPicked 跳转 ──
s = s.replace('function toast(',
  `function showTab(name){
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  document.querySelectorAll('.tab-page').forEach(p => p.classList.toggle('on', p.id === 'tab-' + name));
  try { localStorage.setItem('jl.tab8601', name); } catch {}
}
(function(){ const t = localStorage.getItem('jl.tab8601'); if (t && document.getElementById('tab-' + t)) showTab(t); })();
function toast(`);
s = s.replace("  clearPick();\n  await runTask('/api/greet-draft', '文案生成', { ids });",
  "  clearPick();\n  showTab('greet');\n  await runTask('/api/greet-draft', '文案生成', { ids });");

fs.writeFileSync(f, s, 'utf-8');
console.log('tab 化完成');
