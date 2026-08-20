/**
 * JobLai 引导向导（v2）— 状态管理 + 定位顾问 + DSH 预填会话桥
 * 状态存 config.onboarding（步骤完成与否靠检测真实产物，不靠点击）
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DshClient } from '../dsh/client.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../../../..');
const CONFIG_PATH = path.join(ROOT, 'config.json');

function readConfig() {
  return fs.existsSync(CONFIG_PATH) ? JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8')) : {};
}
function writeConfig(cfg) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2) + '\n', 'utf-8');
}

/** 向导状态：步骤完成与否实时检测（简历存在性/关键词就绪等），持久化只存用户输入
 *  磁盘优先：saveOnboarding 系列写盘后内存 config 可能滞后，读盘保证前端拿到最新 */
export function onboardingState({ config, store }) {
  const ob = readConfig().onboarding || config.onboarding || {};
  try { store.db.exec("ALTER TABLE resumes ADD COLUMN html_path TEXT DEFAULT ''"); } catch {}
  const hasCore = !!store.db.prepare('SELECT id FROM resumes WHERE is_core = 1').get()
    || !!(config.resume?.path && fs.existsSync(config.resume.path));
  const kw = config.search?.keywords?.length > 0;
  return {
    workspace: ob.workspace || path.join(ROOT, 'data'),
    goal: ob.goal || null,                    // {positions, cities, salary, highlights, strategyCard}
    steps: {
      1: { done: !!ob.workspace, title: '选择工作目录' },
      2: { done: !!(ob.goal && ob.goal.strategyCard), title: '确定求职目标' },
      3: { done: hasCore, title: '上传简历' },
      4: { done: !!ob.goal?.firstCollectDone, title: '试抓取与匹配' },
    },
    done: !!(ob.workspace && hasCore && ob.goal?.strategyCard && ob.goal?.firstCollectDone),
    skipped: !!ob.skipped,
  };
}

export function saveOnboarding(patch) {
  const cfg = readConfig();
  cfg.onboarding = { ...(cfg.onboarding || {}), ...patch };
  if (patch.workspace) {
    try { fs.mkdirSync(patch.workspace, { recursive: true }); } catch { /* 目录已存在等，setWorkspace 已单独校验 */ }
  }
  writeConfig(cfg);
  return cfg.onboarding;
}

/** 步骤①：设置工作目录 + 在 DSH 建同名工作区（JobLai 会话全部归入，保持 DSH 会话列表整洁） */
export async function setWorkspaceAsync(dir, { dshBase }) {
  if (!dir || dir.length < 3) throw new Error('目录路径太短');
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { throw new Error('目录创建失败: ' + e.message); }
  const patch = { workspace: dir };
  if (dshBase) {
    try {
      const dsh = new DshClient(dshBase);
      const r = await dsh.call('workspace.create', { path: dir });
      patch.dshWorkspaceId = r.workspace.workspaceId;
      // 语义化命名（默认是目录 basename 如「data」，改成人话）
      try { await dsh.call('workspace.rename', { workspaceId: r.workspace.workspaceId, title: '💼 JobLai 求职' }); } catch { /* 重名冲突等，用默认名也不影响功能 */ }
    } catch (e) { /* DSH 未启动/不可用：不阻塞向导，launch 时补建 */ }
  }
  return saveOnboarding(patch);
}

/** 步骤③：定位顾问——读核心简历+表单 → DSH 生成求职策略卡，并预填采集关键词/城市 */
export async function runGoalAdvisor({ config, store, onLog = () => {}, form }) {
  const { positions, cities, salary, highlights } = form || {};
  if (!positions || !String(positions).trim()) throw new Error('请先填写目标岗位');
  const dsh = await getDsh(config);
  const health = await dsh.health();
  if (!health.ok) throw new Error('DSH 不可用: ' + health.hint);

  let resumeText = '';
  const rp = config.resume?.path;
  if (rp && fs.existsSync(rp)) resumeText = fs.readFileSync(rp, 'utf-8').slice(0, 3000);
  else {
    const core = store.db.prepare('SELECT path FROM resumes WHERE is_core = 1').get();
    if (core?.path && fs.existsSync(core.path)) resumeText = fs.readFileSync(core.path, 'utf-8').slice(0, 3000);
  }
  onLog('info', resumeText ? '已载入核心简历' : '无简历（策略卡将基于表单生成，建议先完成简历步骤）');

  const prompt = `你是资深职业顾问。根据候选人信息生成求职策略卡。
${resumeText ? '候选人简历：\n' + resumeText : '（候选人暂未提供简历）'}

候选人表单：
- 目标岗位：${positions}
- 期望城市：${cities || '未填'}
- 期望薪资：${salary || '未填'}
- 想强调的方向/优势：${highlights || '未填'}

只输出 JSON：
{"positioning": "一句话定位（30字内，用于简历标题和自我介绍开头）",
 "keywords": ["投递搜索关键词2-3个（最多3个，宁精勿多——直接决定每轮采集量与风控暴露），按优先级"],
 "cities": ["建议城市2-3个（最多3个）"],
 "salaryAnchor": "建议薪资区间（结合市场与简历水平，如 18-28K）",
 "strategy": ["投递策略3-4条（优先级/节奏/差异化）"],
 "resumeRisks": ["基于简历的最大风险点2-3条（无简历则写待补）"]}`;

  onLog('llm', '生成求职策略卡…');
  const raw = await dsh.ask(prompt, { title: 'JobLai 求职定位', waitMs: 180000 });
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('LLM 未返回 JSON：' + raw.slice(0, 150));
  const card = JSON.parse(m[0]);

  // 策略卡落库 + 采集关键词自动预填（桥接步骤④）
  // basedOnResume 标记：简历定稿后（步骤③完成），无简历版的卡可提示用户一键刷新
  const ob = saveOnboarding({
    goal: {
      form: { positions, cities, salary, highlights },
      strategyCard: { ...card, basedOnResume: !!resumeText },
    },
  });
  // 预填采集关键词/城市：硬上限3个（采集量与风控考量），用户可在 ⚙ 策略面板自行调整
  const cfg = readConfig();
  cfg.search = { ...(cfg.search || {}), keywords: (card.keywords || []).slice(0, 3), cities: (card.cities || []).slice(0, 3) };
  writeConfig(cfg);
  // 同步内存 config（采集等模块读的是内存对象，不同步则用旧关键词）
  config.onboarding = { ...(config.onboarding || {}), goal: ob.goal };
  config.search = cfg.search;
  onLog('done', `策略卡已生成；采集关键词已预填：${card.keywords.join('、')}`);
  return { goal: ob.goal };
}

/** 步骤④：标记首轮采集完成 */
export function markFirstCollect() {
  const ob = readConfig().onboarding || {};
  return saveOnboarding({ goal: { ...(ob.goal || {}), firstCollectDone: true } });
}

/** 统一的 DSH 客户端工厂：确保 JobLai 工作区存在并让所有会话归属它（策略卡/匹配/文案/面试/桥全走这里） */
export async function getDsh(config) {
  const dsh = new DshClient(config.dsh?.base);
  let wsId = config.onboarding?.dshWorkspaceId;
  if (!wsId) {
    const dir = config.onboarding?.workspace || path.join(ROOT, 'data');
    const r = await dsh.call('workspace.create', { path: dir });
    wsId = r.workspace.workspaceId;
    try { await dsh.call('workspace.rename', { workspaceId: wsId, title: '💼 JobLai 求职' }); } catch {}
    saveOnboarding({ dshWorkspaceId: wsId });
    config.onboarding = { ...(config.onboarding || {}), dshWorkspaceId: wsId };
  }
  return new DshClient(config.dsh?.base, { workspaceId: wsId });
}

/** DSH 预填会话桥：建会话+发开场 prompt（简历协作/定位深聊），返回跳转指引
 *  幂等：同 task 60s 内重复调用返回上一次会话（防连点建多会话） */
const _lastLaunch = {};   // task → { sid, at }
export async function launchDshTask({ config, task, context = '' }) {
  const prev = _lastLaunch[task];
  if (prev && Date.now() - prev.at < 60_000) {
    return { ok: true, sessionId: prev.sid, url: 'http://127.0.0.1:3080', hint: '该会话刚刚已发起（60 秒内不重复创建），打开 DSH 点左侧第一个会话继续' };
  }
  const dsh = await getDsh(config);
  const health = await dsh.health();
  if (!health.ok) throw new Error('DSH 不可用: ' + health.hint);
  const titles = {
    resume: '简历协作（JobLai 引导）',
    goal: '求职定位深聊（JobLai 引导）',
    cdp: 'CDP 连接修复（JobLai 引导）',
  };
  const prompts = {
    resume: `用户从 JobLai 求职助手跳转过来，需要你陪他完成简历。请严格按你的简历协作流程来：
1. 先问用户是否已有简历（Word/PDF/旧版都算）。
2. 已有 → 请用户粘贴简历全文或文本内容（如原简历是文件，提示用户可用文本工具转成文字粘贴），你通读后先给「优化意见清单」（对照他的求职目标），再逐条协作修改。
3. 没有 → 用你的访谈问题清单逐步收集（每次问1-2题，别一次问完10题），收集完生成 md 初稿，问用户是否要优化，确认后定稿。
4. 定稿后必须调用 joblai skill 的 resume-save 命令把最终版存入 JobLai 档案并设为核心（命令用法看 SKILL.md）。
${context ? '\n用户上下文：' + context : ''}`,
    goal: `用户从 JobLai 跳转过来，想和你深入讨论求职定位与策略。背景：${context || '（无）'}。
请以资深职业顾问身份：先了解他的经历亮点与约束（城市/薪资/行业偏好），挑战他的假设，最后收敛出：一句话定位、3个目标岗位方向、投递优先级。结论请清晰分点。`,
    cdp: `用户的 JobLai 检测到 Chrome CDP 未连接，需要你帮他修复。按以下流程引导：
1. 用 pwsh 检查 Chrome 进程（Get-Process chrome）和端口 9222（Test-NetConnection 127.0.0.1 -Port 9222）。
2. Chrome 未运行 → 告诉用户先打开 Chrome 并登录 zhipin.com。
3. Chrome 已运行但 9222 未开 → 引导用户在 Chrome 地址栏进 chrome://inspect/#remote-debugging 勾选 Allow remote debugging（可能需重启 Chrome）。
4. 勾选后仍不通 → 用 pwsh 执行 taskkill /F /IM chrome.exe 彻底关闭，等 3 秒，让用户重开 Chrome 再勾选。
5. 验证：用 pwsh 的 Invoke-WebRequest http://127.0.0.1:9222/json/version 检查是否返回 JSON。
6. 成功后告诉用户回 JobLai 看 CDP 指示灯变绿。
用通俗语言解释，总结结论，别贴原始输出。`,
  };
  const created = await dsh.call('session.create', { title: titles[task] || 'JobLai', ...(dsh.workspaceId ? { workspaceId: dsh.workspaceId } : {}) });
  const sid = created.sessionId || created.id;
  _lastLaunch[task] = { sid, at: Date.now() };
  await dsh.call('session.prompt', {
    sessionId: sid, mode: 'queue',
    content: [{ type: 'text', text: prompts[task] || String(context || '') }],
    clientTimeZone: 'Asia/Shanghai',
  });
  return { ok: true, sessionId: sid, url: 'http://127.0.0.1:3080', hint: '已发起会话「' + (titles[task] || '') + '」，打开 DSH 后点左侧列表第一个会话继续' };
}

/** 简历文件解析：docx（zip+document.xml）/ md 直收 / pdf（markitdown 可选） */
export function parseResumeFile({ filename, buffer }) {
  const ext = path.extname(filename || '').toLowerCase();
  if (ext === '.md' || ext === '.txt') return { text: buffer.toString('utf-8') };
  if (ext === '.docx') return { text: parseDocx(buffer) };
  if (ext === '.pdf') {
    // markitdown 可选依赖（Python）——找不到则引导贴文本
    const py = 'C:/Users/44162/AppData/Local/Programs/Python/Python312/python.exe';
    const candidates = [py, 'python', 'python3'];
    for (const p of candidates) {
      try {
        const tmpIn = path.join(ROOT, 'data', '_resume_upload.pdf');
        fs.writeFileSync(tmpIn, buffer);
        const out = execFileSync(p, ['-m', 'markitdown', tmpIn], { encoding: 'utf-8', timeout: 60000, stdio: ['ignore', 'pipe', 'ignore'] });
        fs.rmSync(tmpIn, { force: true });
        if (out && out.trim().length > 50) return { text: out };
      } catch { /* 试下一个 */ }
    }
    throw new Error('PDF 解析需要 markitdown（pip install markitdown）。或直接把简历文本粘贴给我。');
  }
  throw new Error('支持的格式：.docx / .pdf / .md / .txt');
}

/** docx → 纯文本（zip 里的 word/document.xml，w:p 段落 + w:t 文本，零依赖手写） */
function parseDocx(buf) {
  // ZIP 定位 document.xml：中央目录找 entry 名（简化扫描 Local File Header）
  const name = 'word/document.xml';
  const nb = Buffer.from(name);
  let off = 0, docEntry = null;
  while (true) {
    const sig = buf.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]), off);
    if (sig === -1) break;
    const nameLen = buf.readUInt16LE(sig + 26);
    const extraLen = buf.readUInt16LE(sig + 28);
    const compSize = buf.readUInt32LE(sig + 18);
    const entryName = buf.slice(sig + 30, sig + 30 + nameLen).toString('utf-8');
    if (entryName === name) {
      const method = buf.readUInt16LE(sig + 8);
      const dataStart = sig + 30 + nameLen + extraLen;
      docEntry = { method, data: buf.slice(dataStart, dataStart + compSize) };
      break;
    }
    off = sig + 30 + nameLen + extraLen + compSize;
  }
  if (!docEntry) throw new Error('docx 内未找到 document.xml');
  let xml;
  if (docEntry.method === 0) xml = docEntry.data.toString('utf-8');
  else {
    // deflate 解压用 node 内置 zlib
    const zlib = require('node:zlib');
    xml = zlib.inflateRawSync(docEntry.data).toString('utf-8');
  }
  // 段落切分：<w:p ...>…</w:p>，取 w:t 文本拼接
  const paras = xml.split(/<\/w:p>/).map(p => {
    const ts = p.match(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g) || [];
    return ts.map(t => t.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')).join('');
  });
  return paras.filter(x => x.trim()).join('\n');
}
