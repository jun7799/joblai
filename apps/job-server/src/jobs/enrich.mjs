/**
 * JobLai 详情补全 — 收编自 boss-job-hunter/batch-extract-jd.mjs
 * 背景：Boss 列表页薪资经安全字体加密（"-K"、"71-1K"、"61-91K·27薪" 均为乱码形态），
 *      详情页薪资正常 —— 对异常岗位批量开详情页提取真实薪资 + JD 正文回填。
 */
import { parseSalaryMin } from './score.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));

const EXTRACT_DETAIL_JS = `(() => {
  const banner = document.querySelector('.job-banner');
  const name = banner?.querySelector('h1')?.innerText?.trim() || '';
  const salary = banner?.querySelector('.salary')?.innerText?.trim() || '';
  const detail = (document.querySelector('.job-sec-text')?.innerText || '').trim();
  const company = (document.title.match(/_(.+?)招聘/) || [])[1] || '';
  return JSON.stringify({ name, salary, detail: detail.slice(0, 4000), company });
})()`;

/** 乱码薪资判定：无数字 / 无下限 / 薪数>18（市场无 26/27 薪，必为乱码） */
export function isSalaryGarbled(salary) {
  if (!salary) return true;
  if (!/\d/.test(salary)) return true;
  if (parseSalaryMin(salary) == null) return true;
  if (/[·\s](\d+)\s*薪/.test(salary) && parseInt(salary.match(/[·\s](\d+)\s*薪/)[1]) > 18) return true;
  return false;
}

async function cdpFetch(base, url, opts = {}) {
  const res = await fetch(url.startsWith('http') ? url : base + url, { ...opts, signal: AbortSignal.timeout(opts.timeout || 15000) });
  return res.json();
}

/**
 * 补全一批岗位的详情（真实薪资 + JD 正文 + 公司名）。
 * onLog 上报进度；limit 单次上限（默认 20，防风控）。
 */
export async function runEnrich({ config, store, onLog = () => {}, limit = 20 } = {}) {
  const base = config.cdp?.base || 'http://127.0.0.1:3456';
  // 候选：JobLai 采集（first_seen_at 非空）的岗位中薪资乱码或无 JD 的；历史迁移岗位不主动修（链接多已过期）
  const candidates = store.db.prepare(`
    SELECT id, url, title FROM jobs
    WHERE first_seen_at IS NOT NULL
      AND (jd_detail = '' OR salary = '' OR salary_min IS NULL)
    ORDER BY first_seen_at DESC, score DESC
    LIMIT ?
  `).all(Number(limit) || 20);
  if (!candidates.length) { onLog('info', '没有需要补全的岗位'); return { fixed: 0, checked: 0 }; }

  onLog('info', `待补全 ${candidates.length} 个（开详情页提取，每个 2-4s 间隔）`);
  const minSalaryK = Number(config.search?.min_salary_k) || 0;
  if (minSalaryK > 0) onLog('info', `策略：真实薪资下限 ${minSalaryK}K，低于则自动标「不合适」`);
  let fixed = 0, checked = 0, filtered = 0;
  const total = candidates.length;
  onLog('info', `进度（当前/总数）将在每行日志前显示，如 (10/${total})`);

  for (const job of candidates) {
    const idx = checked + 1;   // 正在处理第 idx 个（进度语义：正在抓第 idx/total）
    try {
      const tab = await cdpFetch(base, `/new?url=${encodeURIComponent(job.url)}`);
      const targetId = tab.targetId;
      if (!targetId) throw new Error('/new: ' + JSON.stringify(tab).slice(0, 80));
      await sleep(2500);
      const r = await cdpFetch(base, `/eval?target=${targetId}`, {
        method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: EXTRACT_DETAIL_JS,
      });
      await cdpFetch(base, `/close?target=${targetId}`).catch(() => {});
      if (r.error) throw new Error('proxy: ' + JSON.stringify(r.error).slice(0, 80));
      const d = JSON.parse(r.value);
      checked++;
      if (!d.salary && !d.detail) { onLog('warn', `(${idx}/${total}) ${job.title.slice(0, 20)} 详情页提取为空，跳过`); continue; }
      const lo = parseSalaryMin(d.salary), hi = (() => { const m = (d.salary || '').match(/(\d+)\s*-\s*(\d+)K/); const h = m ? parseInt(m[2]) : null; return h && h <= 200 ? h : null; })();
      store.db.prepare(`
        UPDATE jobs SET title = ?, company = CASE WHEN company = '' THEN ? ELSE company END,
          salary = ?, salary_min = ?, salary_max = ?, jd_detail = ?
        WHERE id = ?
      `).run(d.name || job.title, d.company || '', d.salary, lo, hi, d.detail || '', job.id);
      fixed++;
      // 策略：真实薪资低于下限 → 自动标不合适（数据保留可查）
      if (minSalaryK > 0 && lo != null && lo < minSalaryK) {
        store.db.prepare("UPDATE jobs SET status = '不合适', notes = ? WHERE id = ? AND status = '新发现'")
          .run(`薪资 ${d.salary} 低于设定下限 ${minSalaryK}K（自动过滤）`, job.id);
        filtered++;
        onLog('fix', `(${idx}/${total}) ↓ ${d.salary} 低于下限 ${minSalaryK}K，已标「不合适」`);
      }
      onLog('fix', `(${idx}/${total}) ${(d.name || job.title).slice(0, 24)} → ${d.salary || '薪资未取到'}`);
    } catch (e) {
      onLog('error', `(${idx}/${total}) ${job.title.slice(0, 20)} 失败: ${e.message.slice(0, 80)}`);
    }
    await sleep(2000 + Math.random() * 2000); // 防风控随机间隔
  }
  store.logEvent('enrich_done', { checked, fixed, filtered });
  return { checked, fixed, filtered };
}
