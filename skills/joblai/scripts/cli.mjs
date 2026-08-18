#!/usr/bin/env node
/**
 * JobLai DSH skill 命令行 — 让 DSH agent 在对话中查询/驱动 JobLai（API 包装）
 * 用法：node cli.mjs <stats|jobs|collect|enrich|match|draft|interview|greetings> [参数]
 */
const BASE = process.env.JOBLAI_URL || 'http://127.0.0.1:8601';

const [cmd, ...args] = process.argv.slice(2);
const help = () => console.log('用法: cli.mjs <stats|jobs|collect|enrich|match|draft|interview|greetings> [参数]\n  jobs [n] [--min-score N] [--fav]  |  interview <岗位ID> [轮次]');

async function j(path, opts) {
  const res = await fetch(BASE + path, { signal: AbortSignal.timeout(8000), ...opts });
  if (!res.ok) throw new Error(`HTTP ${res.status} @ ${path}`);
  return res.json();
}

const post = (path, body) => j(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });

try {
  switch (cmd) {
    case 'stats': {
      const s = await j('/api/stats');
      console.log(`职位总数: ${s.total}｜今日新增: ${s.todayNew}`);
      console.log('状态分布:', s.byStatus.map(x => `${x.status}=${x.n}`).join(' '));
      break;
    }
    case 'jobs': {
      const n = args.find(a => /^\d+$/.test(a)) || 15;
      const minScore = args.includes('--min-score') ? args[args.indexOf('--min-score') + 1] : 0;
      const fav = args.includes('--fav') ? 1 : 0;
      const r = await j(`/api/jobs?page_size=${n}&min_score=${minScore}&fav_only=${fav}&sort=newest`);
      console.log(`共 ${r.total} 条，最新 ${r.items.length} 条：`);
      r.items.forEach(x => console.log(`  [规则${x.score}${x.llm_score ? '/AI' + x.llm_score : ''}] #${x.id} ${x.title} | ${x.company} | ${x.salary} | ${x.city}${x.favorite ? ' ★' : ''}`));
      break;
    }
    case 'collect': { console.log(JSON.stringify(await post('/api/collect'))); console.log('（异步：约1-2分钟后用 stats/jobs 查看结果）'); break; }
    case 'enrich': { console.log(JSON.stringify(await post('/api/enrich', { limit: 20 }))); console.log('（异步：修复薪资+抓JD正文）'); break; }
    case 'match': { console.log(JSON.stringify(await post('/api/match', { limit: 10 }))); console.log('（异步：LLM 匹配评估）'); break; }
    case 'draft': { console.log(JSON.stringify(await post('/api/greet-draft', {}))); console.log('（异步：完成后 Web UI「文案草稿」区查看）'); break; }
    case 'interview': {
      const jobId = args[0], round = args[1] || '一面';
      if (!jobId) { console.log('缺少岗位ID'); help(); process.exit(1); }
      console.log(JSON.stringify(await post('/api/interview-prep', { job_id: Number(jobId), round })));
      console.log('（异步：完成后 Web UI「面试」区查看方案）');
      break;
    }
    case 'greetings': {
      const gs = await j('/api/greetings');
      gs.slice(0, 10).forEach(g => console.log(`[${g.result}] ${g.company} · ${(g.title || '').slice(0, 20)}\n  ${g.message.slice(0, 80)}…`));
      break;
    }
    default: help();
  }
} catch (e) {
  console.error('JobLai 调用失败:', e.message);
  console.error('请确认 JobLai 在运行（start.bat → http://127.0.0.1:8601）');
  process.exit(1);
}
