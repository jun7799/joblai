/**
 * JobLai 简历渲染器 — md → Claude 风打印版 HTML（确定性代码，不经 LLM）
 * 设计锚：暖纸/赤陶橙/衬线标题/等宽元数据/A4 打印规范（.page 不锁高度、本地字体栈、@media print）
 */

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// 行内：**bold** → <b>；｛待填：x｝ → 橙色占位；[text](url) → 链接
const inline = s => esc(s)
  .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
  .replace(/｛待填[^｝]*｝/g, m => `<span class="ph">${m}</span>`)
  .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');

/** 解析简历 md → 结构化 {name, meta[], sections:[{title, blocks:[{head?, headRight?, items[]}]}]} */
export function parseResumeMd(md) {
  const lines = md.split(/\r?\n/);
  const doc = { name: '', meta: [], sections: [] };
  let sec = null, block = null;
  const flushBlock = () => { if (block?.head || block?.items.length) { sec?.blocks.push(block); } block = null; };
  const flushSec = () => { flushBlock(); if (sec?.blocks.length) doc.sections.push(sec); sec = null; };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { flushBlock(); continue; }
    if (/^#{1,2}\s/.test(line) && !doc.name) {            // 第一个 # 或 ## 是姓名
      doc.name = line.replace(/^#{1,2}\s*/, '');
      continue;
    }
    if (/^#{2,3}\s/.test(line)) {                          // ## 章节
      flushSec();
      sec = { title: line.replace(/^#{2,3}\s*/, ''), blocks: [] };
      continue;
    }
    if (/^[-*·]\s+/.test(line)) {                          // 列表项
      if (!block) block = { head: '', headRight: '', items: [] };
      block.items.push(line.replace(/^[-*·]\s+/, ''));
      continue;
    }
    // 普通行：块头。含「｜」或「|」拆出右侧时间
    const m = line.match(/^(.+?)[\s]*[｜|][\s]*(\d{4}[.\-/年].*)$/) || line.match(/^(.+?)(\（\d{4}.*\))$/);
    if (!doc.name) { doc.name = line; continue; }
    if (doc.meta.length < 3 && !sec && /电话|联系|邮箱|微信|城市|意向|：/.test(line) && line.length < 120) {
      doc.meta.push(line); continue;
    }
    flushBlock();
    block = { head: m ? m[1].trim() : line, headRight: m ? m[2].trim() : '', items: [] };
  }
  flushSec();
  return doc;
}

/** md → 完整打印 HTML */
export function renderResumeHtml(md, { title = '简历' } = {}) {
  const doc = parseResumeMd(md);
  const meta = doc.meta.map(m => `<div>${inline(m)}</div>`).join('');
  const sections = doc.sections.map(sec => `
    <section class="sec">
      <h2>${esc(sec.title)}</h2>
      ${sec.blocks.map(bl => `
        <div class="blk">
          ${bl.head ? `<div class="blk-head">${bl.head.includes('**') ? inline(bl.head.replace(/\*\*/g, '')) : `<b>${esc(bl.head)}</b>`}${bl.headRight ? `<span class="blk-right">${esc(bl.headRight)}</span>` : ''}</div>` : ''}
          ${bl.items.map(it => `<div class="li">${inline(it)}</div>`).join('')}
        </div>`).join('')}
    </section>`).join('');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<title>${esc(title)}</title>
<style>
:root{--paper:#faf9f5;--ink:#1f1d1a;--ink-2:#45413b;--ink-3:#75716a;--line:#e0dcd0;--cream:#f0eee6;--accent:#b4552f;
  --serif:"Noto Serif SC","Songti SC","SimSun",Georgia,serif;--sans:"PingFang SC","Microsoft YaHei","Microsoft YaHei",sans-serif;--mono:Consolas,"Courier New",monospace;}
*{box-sizing:border-box}
body{margin:0;background:var(--cream);font-family:var(--sans);color:var(--ink);font-size:13px;line-height:1.68}
.page{width:210mm;max-width:100%;min-height:297mm;background:var(--paper);margin:24px auto;padding:16mm 15mm;box-shadow:0 10px 30px rgba(31,29,26,.12)}
.name{font-family:var(--serif);font-weight:900;font-size:34px;letter-spacing:.1em;margin:0}
.meta{font-family:var(--mono);font-size:10.5px;color:var(--ink-3);margin:8px 0 0;line-height:1.9;border-top:2px solid var(--ink);padding-top:9px}
.sec{margin-top:17px}
.sec h2{font-family:var(--serif);font-weight:700;font-size:14.5px;letter-spacing:.18em;border-bottom:1px solid var(--line);padding-bottom:5px;margin:0 0 9px}
.sec h2::before{content:"";display:inline-block;width:8px;height:8px;background:var(--accent);clip-path:polygon(50% 0%,61.8% 38.2%,98.1% 38.2%,68.7% 61.8%,79.9% 100%,50% 76%,20.1% 100%,31.3% 61.8%,1.9% 38.2%,38.2% 38.2%);margin-right:8px;vertical-align:-1px}
.blk{margin-bottom:9px}
.blk-head{font-size:13.5px;display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap}
.blk-right{font-family:var(--mono);font-size:10.5px;color:var(--ink-3)}
.li{position:relative;padding-left:15px;color:var(--ink-2);font-size:12.8px;margin-top:2px}
.li::before{content:"";position:absolute;left:0;top:.72em;width:8px;height:1.5px;background:var(--accent);opacity:.75}
a{color:var(--accent);text-decoration:none;border-bottom:1px solid rgba(180,85,47,.3)}
.ph{color:var(--accent);background:rgba(180,85,47,.07);border-radius:4px;padding:0 4px;font-size:.92em}
@media print{body{background:#fff}.page{width:auto;min-height:0;height:auto;margin:0;padding:12mm;box-shadow:none;page-break-after:always}.page:last-child{page-break-after:auto}}
@media screen and (max-width:820px){body{background:var(--paper)}.page{width:100%;min-height:auto;padding:24px 18px;margin:0;box-shadow:none}}
</style>
</head>
<body>
<article class="page">
  <h1 class="name">${esc(doc.name) || '简历'}</h1>
  ${meta ? `<div class="meta">${meta}</div>` : ''}
  ${sections}
</article>
</body>
</html>`;
}
