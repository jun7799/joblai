/**
 * JobLai 采集器 — 收编自 boss-job-hunter/auto-daily.mjs 的浏览器采集流程
 * 依赖：CDP Proxy（src/cdp-proxy.mjs，或已在运行的同类 proxy）
 * config: { cdp: { base }, search: { keywords: [], cities: [] } }
 */
import { scoreJob, parseTags } from './score.js';
import { runEnrich } from './enrich.mjs';

const EXTRACT_JOBS_JS = `(() => {
  const cards = document.querySelectorAll('.job-card-box');
  const results = [];
  for(const card of cards) {
    const title = card.querySelector('.job-name')?.innerText?.trim() || '';
    const salary = card.querySelector('.job-salary')?.innerText?.trim() || '';
    const tags = Array.from(card.querySelectorAll('.tag-list li')).map(li => li.innerText.trim()).join('|');
    const company = card.querySelector('.company-name a, [class*=company-name] a')?.innerText?.trim()
                 || card.querySelector('.boss-name')?.innerText?.trim() || '';
    const url = card.querySelector('.job-name')?.href || '';
    let area = '';
    const areaEls = card.querySelectorAll('[class*=area], [class*=location]');
    for(const el of areaEls) { if(el.innerText.match(/^[\\u4e00-\\u9fa5]{2,4}·/)) { area = el.innerText.trim().split('·')[0]; break; } }
    if (title && url) results.push({title, salary, tags, company, url, area});
  }
  return JSON.stringify(results);
})()`;

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function cdpFetch(base, url, opts = {}) {
  const res = await fetch(url.startsWith('http') ? url : base + url, { ...opts, signal: AbortSignal.timeout(opts.timeout || 15000) });
  return res.json();
}

/** 探测 CDP proxy 可用性；不可用返回 { ok:false, hint } */
export async function probeCdp(base) {
  try {
    const r = await fetch(base + '/targets', { signal: AbortSignal.timeout(4000) });
    if (!r.ok) return { ok: false, hint: `proxy HTTP ${r.status}` };
    const v = await r.json();
    return { ok: true, tabs: Array.isArray(v) ? v.length : 0 };
  } catch (e) {
    return { ok: false, hint: e.message + '（检查：Chrome 已开远程调试？CDP proxy 已启动？）' };
  }
}

/**
 * 执行一轮采集。onLog(step, msg) 用于进度上报。
 * 返回 { new, updated, byCity } —— 按 url upsert，不重复入库
 */
export async function runCollect({ config, store, onLog = () => {} }) {
  const base = config.cdp?.base || 'http://127.0.0.1:3456';
  const keywords = config.search?.keywords?.length ? config.search.keywords : ['AI产品经理'];
  const cities = config.search?.cities?.length ? config.search.cities : ['广州', '深圳'];
  const stats = { new: 0, updated: 0, byCity: {} };

  const probe = await probeCdp(base);
  if (!probe.ok) throw new Error('CDP proxy 不可用: ' + probe.hint);
  onLog('info', `CDP proxy OK（${probe.tabs} 个 tab）`);

  for (const keyword of keywords) {
    onLog('browse', `打开搜索页: ${keyword}`);
    const newTab = await cdpFetch(base, `/new?url=${encodeURIComponent(`https://www.zhipin.com/web/geek/job?query=${encodeURIComponent(keyword)}&ka=header-jobs`)}`);
    const targetId = newTab.targetId;
    if (!targetId) throw new Error('/new 未返回 targetId: ' + JSON.stringify(newTab).slice(0, 120));
    await sleep(3000);
    store.logEvent('collect_start', { keyword, cities });

    for (const city of cities) {
      onLog('browse', `切换城市: ${city}`);
      try {
        const click = await cdpFetch(base, `/eval?target=${targetId}`, {
          method: 'POST', headers: { 'Content-Type': 'text/plain' },
          body: `(() => { const spans = document.querySelectorAll('span.text-content'); for(const s of spans) { if(s.innerText.includes('${city}')) { s.click(); return 'clicked: ' + s.innerText; } } return 'not found'; })()`,
        });
        if (String(click.value).includes('not found')) { onLog('warn', `${city} 标签未找到，跳过`); continue; }
      } catch (e) { onLog('error', `切换 ${city} 失败: ${e.message}`); continue; }

      // 策略：动态滚动——抓够 max_per_city 即停（默认30），上限 8 轮防死循环
      const maxPerCity = Number(config.search?.max_per_city) || 30;
      const excludeKws = (config.search?.exclude_keywords || []).map(k => String(k).toLowerCase());
      let rawJobs = [];
      await sleep(3000);
      onLog('browse', `${city} 抓取中（目标 ${maxPerCity} 条/城市）…`);
      for (let round = 0; round < 8; round++) {
        await cdpFetch(base, `/scroll?target=${targetId}&y=800&direction=down`, { timeout: 5000 }).catch(() => {});
        await sleep(1000);
        try {
          const extract = await cdpFetch(base, `/eval?target=${targetId}`, {
            method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: EXTRACT_JOBS_JS,
          });
          if (!extract.error && extract.value) rawJobs = JSON.parse(extract.value);
        } catch { /* 本轮提取失败沿用上轮 */ }
        if (rawJobs.length >= maxPerCity) break;
      }

      try {
        let n = 0;
        const newIds = stats._newIds || (stats._newIds = []);
        for (const raw of rawJobs.slice(0, maxPerCity)) {
          if (!raw.url) continue;
          // 策略：标题排除词（如 硬件/实习/外包）
          const titleLower = (raw.title || '').toLowerCase();
          if (excludeKws.some(k => titleLower.includes(k))) { continue; }
          const existed = store.stmts.getJobByUrl.get(raw.url);
          const { exp, edu } = parseTags(raw.tags);
          const s = scoreJob(raw, config.score_rules);
          if (!existed) {
            store.upsertJob({
              url: raw.url, title: raw.title, company: raw.company, city: raw.area || city,
              salary: raw.salary, salary_min: s.salary_min, salary_max: s.salary_max,
              exp, edu, tags: raw.tags, score: s.score, score_reason: s.score_reason,
            });
            stats.new++;
            const added = store.stmts.getJobByUrl.get(raw.url);
            if (added) newIds.push(added.id);   // 记录本批新岗 id，供自动匹配精确圈定
          } else {
            // 列表页薪资可能被 Boss 安全字体加密成乱码——不覆盖已验证的旧薪资；
            // 已打招呼等状态也绝不回退
            const salaryGarbled = s.salary_min == null;
            store.db.prepare(`
              UPDATE jobs SET title=@title, tags=@tags, exp=@exp, edu=@edu, score=@score, score_reason=@reason,
                last_seen_at=@now,
                salary = CASE WHEN @salaryGarbled THEN salary ELSE @salary END,
                salary_min = CASE WHEN @salaryGarbled THEN salary_min ELSE @smin END,
                salary_max = CASE WHEN @salaryGarbled THEN salary_max ELSE @smax END
              WHERE id=@id
            `).run({
              title: raw.title, tags: raw.tags, exp, edu, score: s.score, reason: s.score_reason,
              now: new Date().toISOString(), salaryGarbled: salaryGarbled ? 1 : 0,
              salary: raw.salary, smin: s.salary_min, smax: s.salary_max, id: existed.id,
            });
            stats.updated++;
          }
          n++;
        }
        stats.byCity[city] = (stats.byCity[city] || 0) + n;
        onLog('extract', `${city} 提取 ${n} 条`);
      } catch (e) {
        onLog('error', `${city} 提取失败: ${e.message} ← ${String(e.stack || '').split(String.fromCharCode(10)).slice(1, 3).join(' <= ')}`);
      }

      await sleep(2000 + Math.random() * 3000); // 防风控随机间隔
    }

    try { await cdpFetch(base, `/close?target=${targetId}`); } catch {}
    store.logEvent('collect_done', { keyword, ...stats });
  }

  // ── 采集即补全：全部新岗都开详情页拿真实薪资+JD（每个2-4s，轮上限80防失控）──
  const needFix = store.db.prepare(
    "SELECT COUNT(*) n FROM jobs WHERE first_seen_at IS NOT NULL AND status = '新发现' AND salary_min IS NULL"
  ).get().n;
  if (needFix > 0) {
    const enrichN = Math.min(needFix, 80);
    onLog('info', `检测到 ${needFix} 个岗位待补全（真实薪资+JD），本轮补全 ${enrichN} 个，每个 2-4s（约 ${Math.ceil(enrichN * 3 / 60)} 分钟）…`);
    const fixed = await runEnrich({ config, store, limit: enrichN, onLog });
    stats.enriched = fixed.fixed;
  } else {
    stats.enriched = 0;
  }

  // ── 采集即匹配：本批新岗中「有 JD 详情」的全部打分（没 JD 的不评，避免无依据）──
  stats.matched = 0;
  const newIdsRaw = stats._newIds || [];
  const newIds = newIdsRaw.length
    ? store.db.prepare(`SELECT id FROM jobs WHERE id IN (${newIdsRaw.map(() => '?').join(',')}) AND jd_detail != ''`).all(...newIdsRaw).map(r => r.id)
    : [];
  const noJd = newIdsRaw.length - newIds.length;
  if (config.match?.auto !== false && newIds.length > 0) {
    try {
      const { runMatch } = await import('./match.mjs');
      onLog('info', `自动 LLM 匹配：对本批 ${newIds.length} 个有 JD 的新岗位打分（0-100，分批进行）${noJd > 0 ? `，${noJd} 个无 JD 的跳过（补全失败或超轮上限）` : ''}…`);
      const mr = await runMatch({ config, store, ids: newIds, onLog });
      stats.matched = mr.matched || 0;
    } catch (e) {
      onLog('warn', `自动匹配失败（不影响采集结果）：${e.message.slice(0, 100)}`);
    }
  }
  delete stats._newIds;

  // 向导步骤④：首轮采集完成自动标记
  try {
    const ob = config.onboarding || {};
    if (!ob.goal?.firstCollectDone) {
      const { markFirstCollect } = await import('./onboarding.mjs');
      markFirstCollect();
      config.onboarding = { ...ob, goal: { ...(ob.goal || {}), firstCollectDone: true } };
      onLog('info', '✅ 引导步骤④完成：首轮采集与匹配就绪');
    }
  } catch { /* 不影响主流程 */ }
  return stats;
}
