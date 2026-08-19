/**
 * JobLai 打招呼文案生成 — 第一个 DSH（脑）联动环节
 * 流程：收藏/选中的岗位 + 核心简历 → DSH 会话（LLM）→ 定制文案 JSON → 存 greetings 表
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DshClient } from '../dsh/client.js';
import { getDsh } from './onboarding.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../../../..');

/**
 * @param ids 职位 id 数组；空则取全部收藏(favorite=1)且状态为「新发现」的岗位，上限 limit
 */
export async function runGreetDraft({ config, store, onLog = () => {}, ids = [], limit = 10 } = {}) {
  const dsh = await getDsh(config);
  const health = await dsh.health();
  if (!health.ok) throw new Error('DSH 不可用: ' + health.hint);
  onLog('info', `DSH 就绪：${health.provider}/${health.model}`);

  // 1. 选岗位（勾选生成：只对「新发现」状态——已打招呼的无需再生成）
  let jobs;
  if (ids.length) {
    if (ids.length > 10) ids = ids.slice(0, 10);   // 上限10：单次质量与速度的平衡
    const marks = ids.map(() => '?').join(',');
    jobs = store.db.prepare(`SELECT id, title, company, city, salary, jd_detail FROM jobs WHERE id IN (${marks}) AND status = '新发现'`).all(...ids);
  } else {
    jobs = store.db.prepare(`
      SELECT id, title, company, city, salary, jd_detail FROM jobs
      WHERE favorite = 1 AND status = '新发现'
      ORDER BY score DESC, first_seen_at DESC LIMIT ?
    `).all(Number(limit) || 10);
  }
  if (!jobs.length) throw new Error('没有候选岗位（先收藏★几个「新发现」的职位，或传指定 id）');
  onLog('info', `候选岗位 ${jobs.length} 个`);

  // 2. 读核心简历
  const resumePath = config.resume?.path ? path.resolve(ROOT, config.resume.path) : null;
  let resumeText = '';
  if (resumePath && fs.existsSync(resumePath)) {
    resumeText = fs.readFileSync(resumePath, 'utf-8').slice(0, 3500);
    onLog('info', `核心简历已载入（${resumeText.length} 字）`);
  } else {
    onLog('warn', '未配置简历（config.resume.path）——文案将缺少个人背景，建议配置');
  }

  // 3. 构造 prompt
  const jobList = jobs.map(j => ({
    job_id: j.id, 职位: j.title, 公司: j.company, 城市: j.city, 薪资: j.salary,
    JD摘要: (j.jd_detail || '（无JD详情，可先「补全详情」）').slice(0, 800),
  }));
  const prompt = `你是一位帮求职者在 Boss 直聘打招呼的资深职业顾问。根据候选人简历和职位信息，为每个职位写一条打招呼文案。

要求：
1. 每条 100-150 字，口语自然不谄媚，开头直接给出与该职位最匹配的 1-2 个经历/能力点（引用具体数字），结尾一句「方便聊聊吗？」之类的轻钩子
2. 严格对照 JD 关键词定制，不写空话（「贵公司」→ 直接用公司名）
3. 只输出 JSON 数组，不要任何解释文字，格式：
[{"job_id": 123, "message": "文案内容"}]

候选人简历：
${resumeText || '（无简历——基于职位要求写通用但具体的文案）'}

职位清单：
${JSON.stringify(jobList, null, 1)}`;

  // 4. DSH 生成
  onLog('llm', '已派发给 DSH，等待模型生成…');
  const raw = await dsh.ask(prompt, { title: 'JobLai 打招呼文案', waitMs: 180000, onTick: (running, n) => onLog('llm', `生成中…（${n} 个事件）`) });
  onLog('llm', '模型返回，解析中…');

  // 5. 解析 JSON（容错：提取最外层 [...] 块）
  const m = raw.match(/\[[\s\S]*\]/);
  if (!m) throw new Error('LLM 未返回 JSON 数组。原始输出前 200 字：' + raw.slice(0, 200));
  let drafts;
  try { drafts = JSON.parse(m[0]); }
  catch (e) { throw new Error('JSON 解析失败: ' + e.message + '｜原始输出前 200 字：' + raw.slice(0, 200)); }

  // 6. 入库
  const now = new Date().toISOString();
  let saved = 0;
  for (const d of drafts) {
    if (!d?.job_id || !d?.message) continue;
    const job = jobs.find(j => j.id === d.job_id);
    if (!job) continue;
    store.db.prepare(`
      INSERT INTO greetings (job_id, message, sent_at, result) VALUES (?, ?, NULL, '草稿')
    `).run(d.job_id, String(d.message).slice(0, 1000));
    saved++;
    onLog('draft', `${job.company} · ${job.title.slice(0, 18)}：${String(d.message).slice(0, 40)}…`);
  }
  store.logEvent('greet_draft', { jobs: jobs.length, saved });
  return { jobs: jobs.length, saved, provider: health.provider, model: health.model };
}
