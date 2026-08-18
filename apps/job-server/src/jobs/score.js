/**
 * JobLai 规则打分 — 收编自 boss-job-hunter/process-and-save.mjs 的 scoreJob
 * 纯规则、零 LLM 依赖；关键词规则可由 config.score_rules 覆盖（开源用户自定义）
 */

export const DEFAULT_RULES = {
  base: 3,
  titleUp: [
    { kw: ['agent', '智能体'], add: 1 },
    { kw: ['ai', '产品'], add: 0.5, requireAll: true },
    { kw: ['效能', '办公', '提效'], add: 0.3 },
    { kw: ['coze', 'prompt', '提示词'], add: 0.5 },
  ],
  tagsUp: [
    { kw: ['agent', '大模型', 'llm'], add: 0.5 },
    { kw: ['b端', 'b端产品'], add: 0.3 },
    { kw: ['ai原生', 'ai native'], add: 0.5 },
    { kw: ['ai产品'], add: 0.3 },
    { kw: ['5-10年', '10年以上'], add: 0.5 },
  ],
  salaryUp: [{ min: 40, add: 0.5 }, { min: 50, add: 0.3 }],
  titleDown: [
    { kw: ['硬件', 'iot'], add: -2 },
    { kw: ['实习'], add: -2 },
    { kw: ['项目经理'], add: -1, unless: ['产品'] },
  ],
  tagsDown: [
    { kw: ['1-3年'], add: -0.3, unless: ['5-10年', '10年以上'] },
  ],
  bigCompanies: ['腾讯', '美的', 'vivo', '顺丰', '网易', '传音', '金蝶', '平安', '富士康', '沃尔玛', 'anker', 'shein'],
  bigCompanyBonus: 0.3,
};

/** 「71-1K」「61-91K·27薪」「3111-6111元/月」→ 取下限 K 数；解析失败返回 null */
export function parseSalaryMin(salary) {
  if (!salary) return null;
  const m = salary.match(/(\d+)\s*-\s*(\d+)K/);
  if (m) {
    let lo = parseInt(m[1]);
    if (lo > 1000) lo = Math.round(lo / 1000); // 3111-6111元/月 之类异常值防御
    if (lo > 90) return null;                  // 仍不合理视为乱码
    return lo;
  }
  return null;
}

export function scoreJob(job, rules) {
  if (!rules || !rules.base) rules = DEFAULT_RULES;   // null（config 显式置空）也回落默认，默认参数只挡 undefined
  const title = (job.title || '').toLowerCase();
  const tags = (job.tags || '').toLowerCase();
  const company = (job.company || '').toLowerCase();
  const reasons = [];
  let score = rules.base;

  const hit = (text, kws) => kws.some(k => text.includes(k.toLowerCase()));

  for (const r of rules.titleUp) {
    const ok = r.requireAll ? r.kw.every(k => title.includes(k.toLowerCase())) : hit(title, r.kw);
    if (ok) { score += r.add; reasons.push(`标题:${r.kw[0]}+${r.add}`); }
  }
  for (const r of rules.tagsUp) {
    if (hit(tags, r.kw)) { score += r.add; reasons.push(`标签:${r.kw[0]}+${r.add}`); }
  }
  const lo = parseSalaryMin(job.salary);
  if (lo != null) for (const s of rules.salaryUp) if (lo >= s.min) { score += s.add; reasons.push(`薪资${lo}K+${s.add}`); }
  for (const r of rules.titleDown) {
    const cond = hit(title, r.kw) && !(r.unless && hit(title, r.unless));
    if (cond) { score += r.add; reasons.push(`标题:${r.kw[0]}${r.add}`); }
  }
  for (const r of rules.tagsDown) {
    const cond = hit(tags, r.kw) && !(r.unless && hit(tags, r.unless));
    if (cond) { score += r.add; reasons.push(`标签:${r.kw[0]}${r.add}`); }
  }
  if (rules.bigCompanies.some(c => company.includes(c.toLowerCase()))) { score += rules.bigCompanyBonus; reasons.push(`大厂+${rules.bigCompanyBonus}`); }

  return {
    score: Math.max(1, Math.min(5, Math.round(score))),
    score_reason: reasons.join('；').slice(0, 500),
    salary_min: lo,
    salary_max: (() => { const m = (job.salary || '').match(/(\d+)\s*-\s*(\d+)K/); const hi = m ? parseInt(m[2]) : null; return hi && hi <= 200 ? hi : null; })(),
  };
}

/** tags「5-10年|本科|AI产品」→ {exp, edu, extra}（收编 parseTags） */
export function parseTags(tags) {
  const parts = (tags || '').split('|');
  return { exp: parts[0] || '', edu: parts[1] || '', extra: parts.slice(2).join('|') };
}
