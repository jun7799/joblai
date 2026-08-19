/**
 * JobLai 简历工坊（M5）— 档案管理 + DSH 访谈式生成
 * 生成两步走（每次 LLM 输出小而稳）：①访谈答案(+旧简历+目标JD) → 简历 md；②md → 打印规范 html
 * 存档：data/resumes/<id>_<name>.md|.html + resumes 表登记；标记核心会写回 config.resume.path
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DshClient } from '../dsh/client.js';
import { renderResumeHtml } from './resume-template.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../../../..');
const RESUME_DIR = path.join(ROOT, 'data', 'resumes');

export const INTERVIEW_QUESTIONS = [
  { key: 'position', q: '求职定位：一句话定位 + 目标岗位（如「AI 应用产品经理｜HR 数字化方向」）' },
  { key: 'experience', q: '工作经历清单：每段写 公司｜起止时间｜职位｜核心职责（一行一段）' },
  { key: 'achievements', q: '关键成果：每段经历 2-3 条带数字的成果（营收/规模/提效/覆盖率）' },
  { key: 'projects', q: '代表项目：背景 → 你的角色 → 做了什么 → 结果数据（1-3 个最重要的）' },
  { key: 'education', q: '教育背景：学校｜专业｜学历｜时间' },
  { key: 'skills', q: '技能清单：工具/方法/技术理解（如 Claude Code、RAG、SQL、B 端方法论…）' },
  { key: 'traits', q: '个人特质：3-5 个关键词 + 一句佐证（面试官视角会信的那种）' },
  { key: 'extras', q: '其他亮点：获奖/开源作品/自媒体/证书/作品链接（没有可空）' },
  { key: 'target_jd', q: '【可选】目标 JD 全文粘贴——生成针对性简历（留空则生成通用版）' },
  { key: 'base_resume', q: '【可选】旧简历全文粘贴——在其基础上优化改写（推荐，保留已有打磨）' },
];

/** 生成简历：answers 为 INTERVIEW_QUESTIONS 的 key→回答 */
export async function runResumeGenerate({ config, store, onLog = () => {}, answers = {}, name } = {}) {
  const dsh = new DshClient(config.dsh?.base);
  const health = await dsh.health();
  if (!health.ok) throw new Error('DSH 不可用: ' + health.hint);
  onLog('info', `DSH 就绪：${health.model}`);

  const filled = Object.entries(answers).filter(([, v]) => v && String(v).trim());
  if (filled.length < 3) throw new Error('至少填写 3 项访谈答案（建议：定位/经历/成果）');
  const hasBase = answers.base_resume && answers.base_resume.trim().length > 100;
  const hasJd = answers.target_jd && answers.target_jd.trim().length > 50;
  onLog('info', `收到 ${filled.length} 项答案${hasBase ? '｜基于旧简历优化' : '｜从零生成'}${hasJd ? '｜含目标 JD' : ''}`);

  // ── 第 1 步：生成简历 md ──
  const qa = INTERVIEW_QUESTIONS
    .filter(item => answers[item.key] && String(answers[item.key]).trim())
    .map(item => `【${item.q}】\n${String(answers[item.key]).trim()}`)
    .join('\n\n');

  const prompt = `你是一位顶级简历顾问。根据以下访谈资料${hasBase ? '（在旧简历基础上优化改写，保留其打磨过的表述，补强数字与动词，修正弱表述）' : '（从零撰写'}${hasJd ? '，且必须针对目标 JD 定制：关键词呼应 JD、突出对口经历' : ''}），输出一份中文简历 Markdown。

${qa}

要求：
1. 结构：# 姓名 → 联系方式/期望 → 概要（3-4 行，含定位一句话）→ 核心能力 → 工作经历（倒序，每段 2-4 条成果，每条尽量带数字）→ 项目经历（背景/角色/动作/结果）→ 教育背景
2. 禁止：空话套话（「负责…」「参与…」无结果的条目）、虚构数字、自造经历；数字必须来自资料或资料可推导
3. 姓名/联系方式等资料中没有的字段，用「｛待填：xxx｝」占位
4. 只输出 Markdown 本身，不要解释

${hasJd ? '目标 JD：\n' + String(answers.target_jd).trim().slice(0, 2500) : ''}`;

  onLog('llm', '第 1 步：生成简历正文（md）…');
  const md = await dsh.ask(prompt, { title: 'JobLai 简历生成', waitMs: 240000 });
  onLog('llm', `md 完成（${md.length} 字）`);

  // ── 第 2 步：md → 打印版 html（确定性本地渲染，不依赖 LLM——模型在长 HTML 输出上不稳定）──
  onLog('render', '第 2 步：本地渲染打印版 html（Claude 风模板）…');
  const htmlDoc = renderResumeHtml(md, { title: name || '简历' });
  onLog('render', `html 完成（${htmlDoc.length} 字）`);

  // ── 存档 + 登记 ──
  fs.mkdirSync(RESUME_DIR, { recursive: true });
  const title = (name || '新简历').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
  const stamp = new Date().toISOString().slice(0, 10);
  const r = store.db.prepare('INSERT INTO resumes (name, path, category, is_core, created_at) VALUES (?, ?, ?, 0, ?)')
    .run(`${title}_${stamp}`, '', '生成', new Date().toISOString());
  const id = Number(r.lastInsertRowid);
  const mdPath = path.join(RESUME_DIR, `${id}_${title}_${stamp}.md`);
  const htmlPath = path.join(RESUME_DIR, `${id}_${title}_${stamp}.html`);
  fs.writeFileSync(mdPath, md, 'utf-8');
  fs.writeFileSync(htmlPath, htmlDoc, 'utf-8');
  store.db.prepare('UPDATE resumes SET path = ?, html_path = ? WHERE id = ?').run(mdPath, htmlPath, id);
  store.logEvent('resume_generated', { id });
  onLog('done', `简历已存档：#${id} ${title}_${stamp}（md + html）`);
  return { id, name: `${title}_${stamp}` };
}

/** 导入已有简历（粘贴 md 内容存档）——幂等：同内容 10 分钟内重复导入返回已存档案 */
let _lastImport = null;   // { hash, id, at }
export function importResume({ store, name, content, category = '导入' } = {}) {
  if (!content || content.trim().length < 50) throw new Error('简历内容太短（<50 字）');
  // 幂等兜底（防双击/重试重复建档）
  const hash = content.length + ':' + content.slice(0, 100) + ':' + content.slice(-50);
  if (_lastImport && _lastImport.hash === hash && Date.now() - _lastImport.at < 600_000) {
    return { id: _lastImport.id, name: _lastImport.name, deduped: true };
  }
  fs.mkdirSync(RESUME_DIR, { recursive: true });
  const title = (name || '导入简历').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
  const stamp = new Date().toISOString().slice(0, 10);
  const r = store.db.prepare('INSERT INTO resumes (name, path, category, is_core, created_at) VALUES (?, ?, ?, 0, ?)')
    .run(`${title}_${stamp}`, '', category, new Date().toISOString());
  const id = Number(r.lastInsertRowid);
  const mdPath = path.join(RESUME_DIR, `${id}_${title}_${stamp}.md`);
  fs.writeFileSync(mdPath, content, 'utf-8');
  store.db.prepare('UPDATE resumes SET path = ? WHERE id = ?').run(mdPath, id);
  _lastImport = { hash, id, at: Date.now(), name: `${title}_${stamp}` };
  return { id, name: `${title}_${stamp}` };
}

/** 标记核心简历：更新库 + 写回 config.resume.path（configPath 传入以便测试） */
export function setCoreResume({ store, id, configPath } = {}) {
  try { store.db.exec('ALTER TABLE resumes ADD COLUMN html_path TEXT DEFAULT \'\''); } catch {}
  const row = store.db.prepare('SELECT * FROM resumes WHERE id = ?').get(Number(id));
  if (!row?.path) throw new Error('简历不存在: ' + id);
  store.db.prepare('UPDATE resumes SET is_core = 0').run();
  store.db.prepare('UPDATE resumes SET is_core = 1 WHERE id = ?').run(row.id);
  const cfgPath = configPath || path.join(ROOT, 'config.json');
  if (fs.existsSync(cfgPath)) {
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
    cfg.resume = { ...(cfg.resume || {}), path: row.path };
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n', 'utf-8');
  }
  return { ok: true, path: row.path };
}
