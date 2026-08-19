/**
 * JobLai 智能匹配（M3）— LLM 版匹配打分（规则分的升级，两者并存：规则分管粗筛，LLM 分管精选）
 * 简历 vs JD → 匹配度 1-5 + 三条理由 + 一条风险提示，写回 jobs.llm_score / llm_reason
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DshClient } from '../dsh/client.js';
import { getDsh } from './onboarding.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../../../..');

export async function runMatch({ config, store, onLog = () => {}, ids = [], limit = 10 } = {}) {
  const dsh = await getDsh(config);
  const health = await dsh.health();
  if (!health.ok) throw new Error('DSH 不可用: ' + health.hint);
  onLog('info', `DSH 就绪：${health.model}`);

  // 分批：每批 15 个连续评估，直到候选清空（覆盖全部而非只挑一批；手动模式受 limit 总量约束）
  try { store.db.exec('ALTER TABLE jobs ADD COLUMN llm_score INTEGER'); } catch {}
  try { store.db.exec("ALTER TABLE jobs ADD COLUMN llm_reason TEXT DEFAULT ''"); } catch {}
  const BATCH = 15;
  const cap = ids.length ? Infinity : (Number(limit) || 10);
  let totalMatched = 0, round = 0;
  while (totalMatched < cap) {
    const batchJobs = await pickCandidates({ store, ids, batch: Math.min(BATCH, cap - totalMatched) });
    if (!batchJobs.length) break;
    round++;
    if (round > 1) onLog('info', `第 ${round} 批（${batchJobs.length} 个）…`);
    const m = await matchOnce({ config, store, dsh, jobs: batchJobs, onLog });
    totalMatched += m;
    if (batchJobs.length < BATCH) break;   // 最后一批
  }
  return { matched: totalMatched, model: health.model };
}

/** 取一批候选：指定 ids 时按剩余未评分的取 batch 个；否则查库 */
async function pickCandidates({ store, ids, batch }) {
  if (ids.length) {
    // ids 中尚未评分的（本轮已评的 llm_score 已写入，天然去重推进）
    const marks = ids.map(() => '?').join(',');
    return store.db.prepare(`SELECT * FROM jobs WHERE id IN (${marks}) AND llm_score IS NULL AND jd_detail != '' ORDER BY id LIMIT ?`).all(...ids, batch);
  }
  return store.db.prepare(`
    SELECT * FROM jobs WHERE status = '新发现' AND llm_score IS NULL AND jd_detail != ''
    ORDER BY favorite DESC, first_seen_at DESC, score DESC LIMIT ?
  `).all(batch);
}

async function matchOnce({ config, store, dsh, jobs, onLog }) {
  if (!jobs.length) return 0;

  const p = config.resume?.path ? path.resolve(ROOT, config.resume.path) : null;
  const resume = p && fs.existsSync(p) ? fs.readFileSync(p, 'utf-8').slice(0, 3500) : '';
  if (!resume) throw new Error('未配置核心简历（config.resume.path）');

  const prompt = `你是资深猎头顾问。候选人简历：
${resume}

对以下职位逐一做匹配评估。只输出 JSON 数组：
[{"job_id": 123, "llm_score": 0-100的数字(可带1位小数), "reason": "推荐理由（引用简历经历与JD要求的具体对应点，60字内）", "risk": "最大风险/差距点（30字内）"}]

评分锚点（基于「简历证据 vs JD 核心要求」的覆盖度）：
- 90-100：经历直接对口，JD 核心要求都有对应证据，可秒答——强烈推荐，优先投
- 75-89：核心能力对口，仅 1-2 处小差距可快速补——推荐投递
- 60-74：方向相关，有 1 处明显短板需面试前补齐——可以投
- 40-59：部分能力重叠，简历关大概率被刷——谨慎
- 0-39：方向不符，不建议投
评分要克制：多数岗位落在 40-80，90+ 只给真正罕见的完美对口。

职位清单：
${JSON.stringify(jobs.map(j => ({ job_id: j.id, 职位: j.title, 公司: j.company, 薪资: j.salary, JD: (j.jd_detail || '（无JD详情）').slice(0, 900) })), null, 1)}`;

  onLog('llm', `匹配 ${jobs.length} 个岗位…`);
  const raw = await dsh.ask(prompt, { title: 'JobLai 智能匹配', waitMs: 180000 });
  const m = raw.match(/\[[\s\S]*\]/);
  if (!m) throw new Error('LLM 未返回 JSON。前 200 字：' + raw.slice(0, 200));
  let results;
  try { results = JSON.parse(m[0]); } catch (e) { throw new Error('JSON 解析失败: ' + e.message); }

  const upd = store.db.prepare('UPDATE jobs SET llm_score = ?, llm_reason = ? WHERE id = ?');
  let matched = 0;
  for (const r of results) {
    if (!r?.job_id || !jobs.find(j => j.id === r.job_id)) continue;
    const score = Math.max(0, Math.min(100, Number(r.llm_score) || 0));
    upd.run(score, `匹配：${r.reason || ''}｜风险：${r.risk || ''}`.slice(0, 500), r.job_id);
    matched++;
    const j = jobs.find(x => x.id === r.job_id);
    onLog('match', `(${matched}/${jobs.length}) [${r.llm_score}] ${j.company} · ${j.title.slice(0, 18)}：${(r.reason || '').slice(0, 50)}`);
  }
  store.logEvent('llm_match', { matched });
  return matched;
}
