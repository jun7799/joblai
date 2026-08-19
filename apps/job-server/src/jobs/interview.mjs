/**
 * JobLai 面试官模块（M3）— DSH 联动
 * 1) interviewPrep：按岗位+轮次生成面试题组（考察点标注）存库
 * 2) interviewReview：分析面试文字记录，输出评价与建议
 * 面试题按岗位存 interviews 表（transcript 放用户回答/记录，analysis 放 AI 输出）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DshClient } from '../dsh/client.js';
import { getDsh } from './onboarding.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../../../..');

function loadResume(config) {
  const p = config.resume?.path ? path.resolve(ROOT, config.resume.path) : null;
  return p && fs.existsSync(p) ? fs.readFileSync(p, 'utf-8').slice(0, 3500) : '';
}

/** 生成面试准备题组：[{question, focus, advice}] */
export async function runInterviewPrep({ config, store, onLog = () => {}, jobId, round = '一面' } = {}) {
  const job = store.stmts.getJob.get(Number(jobId));
  if (!job) throw new Error('岗位不存在: ' + jobId);
  const dsh = await getDsh(config);
  const health = await dsh.health();
  if (!health.ok) throw new Error('DSH 不可用: ' + health.hint);
  onLog('info', `DSH 就绪：${health.model}`);

  const resume = loadResume(config);
  const prompt = `你是一位资深 AI 产品面试官。候选人有这样一份简历：
${resume || '（无简历）'}

候选人即将参加「${job.company}」的「${job.title}」（${round}）面试。岗位信息：
- 薪资：${job.salary}
- JD：${(job.jd_detail || '无JD详情').slice(0, 1500)}

请生成一套面试准备方案，严格只输出 JSON，格式：
{"intro": "90秒自我介绍逐字稿（突出与该JD最匹配的2-3个经历，含数字）",
 "questions": [{"question": "面试题", "focus": "考察点", "advice": "回答要点建议"}],
 "risks": ["该岗位面试最可能被挑战的2-3个点"]}

要求：8-10 题，覆盖 ①经历深挖（针对简历中与JD相关项目）②专业能力（JD核心技术词）③场景题（该岗位真实业务场景）④动机与匹配度。每题 advice 给「观点→案例→数据」三段式要点。`;

  onLog('llm', '生成面试准备方案…');
  const raw = await dsh.ask(prompt, { title: `面试准备·${job.company}`, waitMs: 180000 });
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('LLM 未返回 JSON。前 200 字：' + raw.slice(0, 200));
  let plan;
  try { plan = JSON.parse(m[0]); }
  catch (e) { throw new Error('JSON 解析失败: ' + e.message); }

  const now = new Date().toISOString();
  const r = store.db.prepare(`
    INSERT INTO interviews (job_id, round, interviewer, transcript, analysis, created_at)
    VALUES (?, ?, '准备阶段', ?, ?, ?)
  `).run(job.id, round, '', JSON.stringify(plan, null, 1));
  store.logEvent('interview_prep', { job_id: job.id, round });
  onLog('done', `题组已生成（${(plan.questions || []).length} 题），存入面试记录 #${r.lastInsertRowid}`);
  return { interviewId: Number(r.lastInsertRowid), plan };
}

/** 复盘面试文字记录：输出评价与建议 */
export async function runInterviewReview({ config, store, onLog = () => {}, interviewId } = {}) {
  const iv = store.db.prepare('SELECT * FROM interviews WHERE id = ?').get(Number(interviewId));
  if (!iv) throw new Error('面试记录不存在: ' + interviewId);
  if (!iv.transcript || iv.transcript.trim().length < 50) throw new Error('该记录还没有面试文字记录（先编辑补充 transcript，或上传转写文字）');
  const job = store.stmts.getJob.get(iv.job_id);
  const dsh = await getDsh(config);
  const health = await dsh.health();
  if (!health.ok) throw new Error('DSH 不可用: ' + health.hint);

  const resume = loadResume(config);
  const prompt = `你是一位资深面试教练。请复盘这场面试并给出改进建议。

背景：候选人面试「${job?.company ?? ''}」的「${job?.title ?? ''}」（${iv.round}，面试官：${iv.interviewer || '未知'}）。
候选人简历：
${resume.slice(0, 2500) || '（无简历）'}

面试问答记录：
${iv.transcript.slice(0, 8000)}

严格只输出 JSON：
{"score": "整体表现打分 1-10",
 "good": ["表现好的点（引用原文证据）"],
 "bad": ["失分点（引用原文，说明为什么减分）"],
 "answers": [{"question": "原问题关键词", "critique": "这个回答的问题", "better": "更优回答框架（100字内）"}],
 "actions": ["接下来3件最该做的事"]}`;

  onLog('llm', '分析面试记录…');
  const raw = await dsh.ask(prompt, { title: `面试复盘·${job?.company ?? ''}`, waitMs: 180000 });
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('LLM 未返回 JSON。前 200 字：' + raw.slice(0, 200));
  let review;
  try { review = JSON.parse(m[0]); }
  catch (e) { throw new Error('JSON 解析失败: ' + e.message); }

  store.db.prepare('UPDATE interviews SET analysis = ?, follow_up = ? WHERE id = ?')
    .run(JSON.stringify(review, null, 1), iv.follow_up || '', iv.id);
  store.logEvent('interview_review', { interviewId: iv.id });
  onLog('done', `复盘完成：${review.score} 分`);
  return { interviewId: iv.id, review };
}
