/**
 * JobLai 历史数据迁移 — jobs.md（总表）+ 打招呼追踪表.md → SQLite
 * 用法：node --experimental-sqlite scripts/migrate-from-md.mjs [jobsMd路径] [追踪表路径]
 * 列位解析吸取 run-full Stage2 列错位教训：split('|') 首元素恒为空串，shift 后 cells[0]=序号列
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from '../apps/job-server/src/store.js';
import { parseSalaryMin } from '../apps/job-server/src/jobs/score.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const JOBS_MD = process.argv[2] || 'D:/求职/boss-jobs/jobs.md';
const TRACK_MD = process.argv[3] || 'D:/求职/boss-jobs/打招呼追踪表.md';

const store = new Store(path.join(ROOT, 'data', 'joblai.db'));

/** 保护链接文本 [ ] 内的竖线（职位名自带 | 噪音 → 换成空格），避免 split('|') 切碎列 */
function protectPipes(t) {
  let out = '';
  let inBracket = false;
  for (const ch of t) {
    if (ch === '[') inBracket = true;
    else if (ch === ']') inBracket = false;
    if (ch === '|' && inBracket) { out += ' '; continue; }
    out += ch;
  }
  return out;
}

function parseMdTable(file) {
  const rows = [];
  if (!fs.existsSync(file)) return rows;
  for (const line of fs.readFileSync(file, 'utf-8').split('\n')) {
    const t = line.trim();
    if (!t.startsWith('|') || /^\|\s*[-:]/.test(t)) continue;          // 跳过分隔行
    const cells = protectPipes(t).split('|').map(c => c.trim());
    if (cells.shift() !== '' || cells.length < 3) continue;            // cells[0] 必为空
    rows.push(cells);
  }
  return rows;
}

// ── 1. jobs.md 总表：| # | 分数 | 职位[链接] | 薪资 | 公司 | 城市 | 经验 | 状态 | 备注 |
let imported = 0, greeted = 0;
for (const cells of parseMdTable(JOBS_MD)) {
  if (cells.length < 8) continue;
  const titleCell = cells[2] || '';
  const link = titleCell.match(/\[([^\]]*)\]\(([^)]+)\)/);
  if (!link) continue;                                                 // 表头等无效行
  const [, title, url] = link;
  const status = cells[7] || '新发现';
  if (status.includes('已打招呼')) greeted++;
  const salary = cells[3] || '';
  store.upsertJob({
    url, title, company: cells[4] || '', city: cells[5] || '', salary,
    salary_min: parseSalaryMin(salary), salary_max: null,
    exp: cells[6] || '', edu: '', tags: '',
    score: parseInt(cells[1]) || 3, score_reason: '历史导入',
  });
  if (status !== '新发现') {
    const j = store.stmts.getJobByUrl.get(url);
    if (j) store.stmts.updateStatus.run(status, null, j.id);
  }
  imported++;
}
console.log(`[迁移] jobs.md → ${imported} 行（其中已打招呼 ${greeted} 行）`);

// ── 2. 打招呼追踪表：| # | 日期 | 公司 | 职位 | 薪资 | 城市 | 经验 | 指数 | 状态 | 备注 | 链接 |
let tracked = 0, matched = 0, inserted = 0;
for (const cells of parseMdTable(TRACK_MD)) {
  if (cells.length < 11) continue;
  const url = (cells[10] || '').match(/\(([^)]+)\)/)?.[1] || '';
  if (!url.includes('zhipin.com')) continue;                           // 跳过表头
  const date = (cells[1] || '').match(/^(\d{2})-(\d{2})$/);
  const greetedAt = date ? `2026-${date[1]}-${date[2]}T00:00:00.000Z` : null;
  const notes = cells[9] || '';
  const score = parseInt(cells[7]) || 4;
  const existed = store.stmts.getJobByUrl.get(url);
  if (existed) {
    store.stmts.updateStatus.run('已打招呼', notes || null, existed.id);
    store.db.prepare('UPDATE jobs SET greeted_at = ? WHERE id = ?').run(greetedAt, existed.id);
    matched++;
  } else {
    store.upsertJob({
      url, title: cells[3] || '', company: cells[2] || '', city: cells[5] || '',
      salary: cells[4] || '', salary_min: parseSalaryMin(cells[4] || ''), salary_max: null,
      exp: cells[6] || '', edu: '', tags: '', score, score_reason: '追踪表导入',
    });
    const j = store.stmts.getJobByUrl.get(url);
    store.stmts.updateStatus.run('已打招呼', notes || null, j.id);
    store.db.prepare('UPDATE jobs SET greeted_at = ? WHERE id = ?').run(greetedAt, j.id);
    inserted++;
  }
  const job = store.stmts.getJobByUrl.get(url);
  store.stmts.insertGreeting.run(job.id, '', greetedAt, '历史导入');
  tracked++;
}
console.log(`[迁移] 追踪表 → ${tracked} 条（匹配已有 ${matched}，补插 ${inserted}）`);
console.log(`[迁移] 完成。库内 ${store.total()} 条。状态分布：`, JSON.stringify(store.stats()));
store.logEvent('migration', { imported, tracked });
store.close();
