#!/usr/bin/env node
/**
 * JobLai DSH skill 命令行 v2 — 全功能版（对话式驱动求职全流程）
 * 用法：node cli.mjs <命令> [参数]
 */
const BASE = process.env.JOBLAI_URL || 'http://127.0.0.1:8601';

const [cmd, ...args] = process.argv.slice(2);
const help = () => console.log(`命令:
  stats                          库统计（总数/今日新增/状态分布）
  jobs [n] [--min-score N] [--fav] [--status S]   职位列表（含ID/分数/AI分）
  fav <岗位ID>                   收藏/取消收藏
  status <岗位ID> <新状态>        改状态（新发现/已打招呼/已回复/约面试/面试中/已拒/offer/不合适）
  collect                        采集一轮（自动补全薪资+JD，2-4分钟）
  match                          LLM 智能匹配（分数≥4或收藏岗）
  draft                          收藏岗生成打招呼文案
  greetings                      查看已生成文案
  send-quota                     今日发送额度
  interviews                     面试记录列表
  interview-show <记录ID>         完整面试方案/复盘
  interview <岗位ID> [轮次]       生成面试准备方案
  review <记录ID>                对已填记录做 AI 复盘
  funnel [天数]                  漏斗（每日收录/打招呼）
  resumes                        简历档案
  resume-core <简历ID>           设为核心简历`);

async function j(path, opts) {
  const res = await fetch(BASE + path, { signal: AbortSignal.timeout(10000), ...opts });
  if (!res.ok) throw new Error(`HTTP ${res.status} @ ${path}`);
  return res.json();
}
const post = (path, body) => j(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
const patch = (path, body) => j(path, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });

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
      const p = new URLSearchParams({ page_size: String(n), sort: 'newest' });
      if (args.includes('--min-score')) p.set('min_score', args[args.indexOf('--min-score') + 1]);
      if (args.includes('--fav')) p.set('fav_only', '1');
      if (args.includes('--status')) p.set('status', args[args.indexOf('--status') + 1]);
      const r = await j('/api/jobs?' + p);
      console.log(`共 ${r.total} 条，显示最新 ${r.items.length} 条（ID 用于收藏/状态/面试）：`);
      r.items.forEach(x => console.log(`  [规则${x.score}${x.llm_score ? '/AI' + x.llm_score : ''}] #${x.id} ${x.title} | ${x.company} | ${x.salary} | ${x.city}${x.favorite ? ' ★' : ''}`));
      break;
    }
    case 'fav': {
      if (!args[0]) { console.log('用法: fav <岗位ID>'); break; }
      const r = await patch('/api/jobs/' + args[0], { favorite: 'toggle' });
      console.log(r.ok ? `已${r.favorite ? '收藏 ★' : '取消收藏'}` : '失败: ' + r.error);
      break;
    }
    case 'status': {
      if (args.length < 2) { console.log('用法: status <岗位ID> <新状态>'); break; }
      const r = await patch('/api/jobs/' + args[0], { status: args[1] });
      console.log(r.ok ? '已更新状态' : '失败: ' + r.error);
      break;
    }
    case 'collect': { console.log(JSON.stringify(await post('/api/collect'))); console.log('（异步 2-4 分钟：采集广深→自动补全真实薪资+JD；稍后用 jobs 查看）'); break; }
    case 'match': { console.log(JSON.stringify(await post('/api/match', { limit: 10 }))); console.log('（异步：LLM 匹配评估，稍后 jobs 查看 AI 分）'); break; }
    case 'draft': { console.log(JSON.stringify(await post('/api/greet-draft', {}))); console.log('（异步：完成后 greetings 查看；发送须用户在 Web UI 确认）'); break; }
    case 'greetings': {
      const gs = await j('/api/greetings');
      gs.slice(0, 10).forEach(g => console.log(`[${g.result}] ${g.company} · ${(g.title || '').slice(0, 22)}\n  ${g.message.slice(0, 90)}…`));
      break;
    }
    case 'send-quota': {
      const s = await j('/api/greet-send/status');
      console.log(`今日已发送 ${s.quota?.used ?? '?'}/${s.quota?.limit ?? '?'} 条（发送只能在 Web UI 人工确认）`);
      break;
    }
    case 'interviews': {
      const ivs = await j('/api/interviews');
      if (!ivs.length) { console.log('暂无面试记录'); break; }
      ivs.forEach(i => console.log(`#${i.id} ${i.company || ''} · ${(i.title || '').slice(0, 20)} | ${i.round} | ${i.interviewer || '-'} | 记录${(i.transcript || '').length ? '✓' : '✗'}${(i.analysis || '').length ? ' | 方案✓' : ''}`));
      break;
    }
    case 'interview-show': {
      const iv = await j('/api/interviews/' + args[0]);
      if (!iv || iv.error) { console.log('记录不存在'); break; }
      try {
        const a = JSON.parse(iv.analysis || '{}');
        if (a.intro) console.log('【自我介绍】\n' + a.intro);
        if (a.questions) { console.log(`【题组 ${a.questions.length} 题】`); a.questions.forEach((q, x) => console.log(`${x + 1}. ${q.question}\n   考察:${q.focus}\n   建议:${(q.advice || '').slice(0, 100)}`)); }
        if (a.risks) console.log('【风险点】\n' + a.risks.map(r => '· ' + r).join('\n'));
        if (a.score) console.log(`【复盘评分】${a.score}/10\n好: ${(a.good || []).join('；')}\n差: ${(a.bad || []).join('；')}\n行动: ${(a.actions || []).join('；')}`);
      } catch { console.log('（该记录尚无 AI 方案）'); }
      break;
    }
    case 'interview': {
      if (!args[0]) { console.log('用法: interview <岗位ID> [轮次]'); break; }
      console.log(JSON.stringify(await post('/api/interview-prep', { job_id: Number(args[0]), round: args[1] || '一面' })));
      console.log('（异步 1-3 分钟：完成后 interviews / interview-show 查看）');
      break;
    }
    case 'review': {
      if (!args[0]) { console.log('用法: review <记录ID>（需先在 Web UI 或 PATCH 填入面试记录文字）'); break; }
      console.log(JSON.stringify(await post('/api/interview-review', { interview_id: Number(args[0]) })));
      console.log('（异步：完成后 interview-show 查看）');
      break;
    }
    case 'funnel': {
      const f = await j('/api/funnel?days=' + (args[0] || 14));
      (f.daily || []).slice(-14).forEach(d => console.log(`  ${d.d}  新增 ${d.n}`));
      (f.greeted || []).slice(-14).forEach(d => console.log(`  ${d.d}  打招呼 ${d.n}`));
      console.log('状态:', (f.byStatus || []).map(x => `${x.status}=${x.n}`).join(' '));
      break;
    }
    case 'strategy': {
      const r = await j('/api/strategy');
      const s = r.strategy;
      console.log(`当前策略：
  关键词: ${(s.keywords || []).join('、')}
  城市: ${(s.cities || []).join('、')}
  每城市抓取上限: ${s.max_per_city} 条
  薪资下限: ${s.min_salary_k > 0 ? s.min_salary_k + 'K（低于自动标不合适）' : '关闭'}
  标题排除词: ${(s.exclude_keywords || []).join('、') || '无'}
  采集后自动LLM匹配: ${s.match_auto ? '开' : '关'}
  打招呼每日上限: ${s.greet_daily_limit} 条`);
      console.log('\n修改: cli.mjs strategy-set <键>=<值> [<键>=<值>...]');
      console.log('可用键: keywords/cities/max_per_city/min_salary_k/exclude_keywords/match_auto/greet_daily_limit');
      break;
    }
    case 'strategy-set': {
      const pairs = args.filter(a => a.includes('='));
      if (!pairs.length) { console.log('用法: strategy-set max_per_city=50 exclude_keywords=实习,外包'); break; }
      const body = {};
      for (const p of pairs) {
        const [k, ...rest] = p.split('=');
        let v = rest.join('=').trim();
        if (['max_per_city', 'min_salary_k', 'greet_daily_limit'].includes(k)) v = Number(v);
        if (k === 'match_auto') v = ['true', '1', '开', 'on'].includes(v.toLowerCase());
        body[k] = v;
      }
      const r = await post('/api/strategy', body);
      if (r.ok) {
        console.log('✅ 已保存并即时生效:');
        Object.entries(r.updated).forEach(([k, v]) => console.log(`  ${k} = ${Array.isArray(v) ? v.join('、') : v}`));
      } else console.log('❌ ' + r.error);
      break;
    }
    case 'resumes': {
      const rs = await j('/api/resumes');
      rs.forEach(r => console.log(`#${r.id} ${r.is_core ? '⭐核心 ' : ''}${r.name}（${r.category}）`));
      break;
    }
    case 'resume-save': {
      // 用法1: resume-save <md文件路径> [名称]   用法2: resume-save --content <md全文> [名称]
      if (args.includes('--content')) {
        const ci = args.indexOf('--content');
        const content = args[ci + 1];
        const name = args.filter((a, i) => i !== ci && i !== ci + 1 && !a.startsWith('--'))[0] || '简历定稿';
        if (!content || content.length < 50) { console.log('内容太短'); break; }
        const r = await post('/api/resumes/import', { name, content });
        console.log(r.ok ? `✅ 已存档 #${r.id} ${r.name}——请提醒用户在 Web UI 设为核心` : '❌ ' + r.error);
        break;
      }
      const file = args[0];
      if (!file) { console.log('用法: resume-save <md文件路径> [名称]  或  resume-save --content <md全文> [名称]'); break; }
      const fs = await import('node:fs');
      if (!fs.existsSync(file)) { console.log('文件不存在: ' + file); break; }
      const content = fs.readFileSync(file, 'utf-8');
      const npath = await import('node:path');
      const name = args[1] || npath.basename(file, '.md');
      const r = await post('/api/resumes/import', { name, content });
      console.log(r.ok ? `✅ 已存档 #${r.id} ${r.name}——请提醒用户在 Web UI 设为核心` : '❌ ' + r.error);
      break;
    }
    case 'resume-core': {
      if (!args[0]) { console.log('用法: resume-core <简历ID>'); break; }
      const r = await patch('/api/resumes/' + args[0] + '/core');
      console.log(r.ok ? '已设为核心（文案/匹配/面试将基于它）' : '失败: ' + r.error);
      break;
    }
    default: help();
  }
} catch (e) {
  console.error('JobLai 调用失败:', e.message);
  console.error('请确认 JobLai 在运行（start.bat → http://127.0.0.1:8601）');
  process.exit(1);
}
