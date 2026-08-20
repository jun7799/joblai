/**
 * JobLai API — 零依赖原生 http 路由（挂到 index.js 的 server 上）
 * REST + 采集任务（单例锁 + 轮询进度）
 */
import { runCollect, probeCdp } from './jobs/collect.mjs';
import { runEnrich } from './jobs/enrich.mjs';
import { runGreetDraft } from './jobs/greet-draft.mjs';
import { runGreetSend, sentToday } from './jobs/greet-send.mjs';
import { runInterviewPrep, runInterviewReview } from './jobs/interview.mjs';
import { runMatch } from './jobs/match.mjs';
import { runResumeGenerate, importResume, setCoreResume, INTERVIEW_QUESTIONS } from './jobs/resume.mjs';
import { readStrategy, writeStrategy, STRATEGY_FIELDS } from './jobs/strategy.mjs';
import { onboardingState, saveOnboarding, setWorkspaceAsync, runGoalAdvisor, markFirstCollect, launchDshTask, parseResumeFile } from './jobs/onboarding.mjs';
import { DshClient } from './dsh/client.js';

export function createApi({ config, store }) {
  const collectState = { running: false, logs: [], startedAt: null, finishedAt: null, lastResult: null, error: null };
  const enrichState = { running: false, logs: [], startedAt: null, finishedAt: null, lastResult: null, error: null };
  const draftState = { running: false, logs: [], startedAt: null, finishedAt: null, lastResult: null, error: null };
  const sendState = { running: false, logs: [], startedAt: null, finishedAt: null, lastResult: null, error: null };
  const matchState = { running: false, logs: [], startedAt: null, finishedAt: null, lastResult: null, error: null };
  const ivState = { running: false, logs: [], startedAt: null, finishedAt: null, lastResult: null, error: null };
  const resumeState = { running: false, logs: [], startedAt: null, finishedAt: null, lastResult: null, error: null };
  const goalState = { running: false, logs: [], startedAt: null, finishedAt: null, lastResult: null, error: null };

  function startTask(state, label, fn) {
    if (state.running) return { ok: false, error: label + '进行中' };
    state.running = true; state.logs = []; state.error = null; state.lastResult = null;
    state.startedAt = new Date().toISOString(); state.finishedAt = null;
    fn(msg => state.logs.push({ t: new Date().toISOString(), ...msg }))
      .then(r => { state.lastResult = r; })
      .catch(e => { state.error = e.message; state.logs.push({ t: new Date().toISOString(), step: 'error', msg: e.message }); })
      .finally(() => { state.running = false; state.finishedAt = new Date().toISOString(); });
    return { ok: true, started: true };
  }

  const routes = {
    'GET /api/health': async () => ({ ok: true, jobs: store.total() }),
    'GET /api/config': async () => ({ cities: config.search?.cities ?? [], keywords: config.search?.keywords ?? [] }),
    'GET /api/stats': async () => ({ total: store.total(), byStatus: store.stats(), todayNew: store.todayNew() }),
    'GET /api/cdp-status': async () => probeCdp(config.cdp?.base || 'http://127.0.0.1:3456'),
    'GET /api/jobs': async (q) => store.listJobs({
      status: q.get('status') || '', city: q.get('city') || '',
      minLlm: q.get('min_llm') || 0, pending: q.get('pending') || 0, q: q.get('q') || '',
      page: q.get('page') || 1, pageSize: q.get('page_size') || 50,
      favOnly: q.get('fav_only') || 0, sort: q.get('sort') || 'newest',
    }),
    'GET /api/jobs/:id': async (q, p) => store.stmts.getJob.get(Number(p.id)) ?? null,
    'PATCH /api/jobs/:id': async (q, p, body) => {
      const { status, notes, favorite } = body ?? {};
      if (favorite === 'toggle') {
        const fav = store.toggleFavorite(Number(p.id));
        return fav === null ? { ok: false, error: 'not found' } : { ok: true, favorite: fav };
      }
      const ok = store.updateStatus(Number(p.id), status, notes);
      return ok ? { ok: true } : { ok: false, error: 'not found' };
    },
    'GET /api/collect/status': async () => ({ ...collectState, logs: collectState.logs.slice(-60) }),
    'POST /api/collect': async () => startTask(collectState, '采集', onLog => runCollect({ config, store, onLog: (step, msg) => onLog({ step, msg }) })),
    'GET /api/enrich/status': async () => ({ ...enrichState, logs: enrichState.logs.slice(-40) }),
    'POST /api/enrich': async (q, p, body) => startTask(enrichState, '补全', onLog => runEnrich({
      config, store, limit: body?.limit ?? 20, onLog: (step, msg) => onLog({ step, msg }),
    })),
    'GET /api/dsh-status': async () => new DshClient(config.dsh?.base).health(),
    'GET /api/greetings': async () => store.db.prepare(`
      SELECT g.id, g.message, g.sent_at, g.result, g.job_id, j.title, j.company, j.city, j.salary
      FROM greetings g LEFT JOIN jobs j ON j.id = g.job_id
      WHERE g.message != ''
      ORDER BY g.id DESC LIMIT 20
    `).all(),
    'PATCH /api/greetings/:id': async (q, p, body) => {
      // 文案人工修改（发送前可改）
      const r = store.db.prepare("UPDATE greetings SET message = ? WHERE id = ? AND result = '草稿'").run(String(body?.message ?? '').slice(0, 1000), Number(p.id));
      return r.changes ? { ok: true } : { ok: false, error: '不存在或已发送（已发送不可改）' };
    },
    'GET /api/greet-draft/status': async () => ({ ...draftState, logs: draftState.logs.slice(-40) }),
    'POST /api/greet-draft': async (q, p, body) => startTask(draftState, '文案生成', onLog => runGreetDraft({
      config, store, ids: body?.ids ?? [], limit: body?.limit ?? 10, onLog: (step, msg) => onLog({ step, msg }),
    })),

    // ── M2 发送 ──
    'GET /api/greet-send/status': async () => ({ ...sendState, logs: sendState.logs.slice(-50), quota: { used: sentToday(store), limit: Number(config.greet?.daily_limit) || 20 } }),
    'POST /api/greet-send': async (q, p, body) => startTask(sendState, '发送', onLog => runGreetSend({
      config, store, ids: body?.ids ?? [], dryRun: !!body?.dry_run, onLog: (step, msg) => onLog({ step, msg }),
    })),

    // ── M3 智能匹配 ──
    'GET /api/match/status': async () => ({ ...matchState, logs: matchState.logs.slice(-40) }),
    'POST /api/match': async (q, p, body) => startTask(matchState, '智能匹配', onLog => runMatch({
      config, store, ids: body?.ids ?? [], limit: body?.limit ?? 10, onLog: (step, msg) => onLog({ step, msg }),
    })),

    // ── M3 面试 ──
    'GET /api/interviews': async () => store.db.prepare(`
      SELECT i.*, j.title, j.company, j.salary FROM interviews i LEFT JOIN jobs j ON j.id = i.job_id
      ORDER BY i.id DESC LIMIT 50
    `).all(),
    'GET /api/interviews/:id': async (q, p) => store.db.prepare('SELECT i.*, j.title, j.company FROM interviews i LEFT JOIN jobs j ON j.id = i.job_id WHERE i.id = ?').get(Number(p.id)) ?? null,
    'POST /api/interviews': async (q, p, body) => {
      const { job_id, round, interviewer, transcript } = body ?? {};
      if (!job_id) return { error: 'job_id 必填' };
      const r = store.db.prepare('INSERT INTO interviews (job_id, round, interviewer, transcript, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(Number(job_id), round || '一面', interviewer || '', transcript || '', new Date().toISOString());
      return { ok: true, id: Number(r.lastInsertRowid) };
    },
    'PATCH /api/interviews/:id': async (q, p, body) => {
      const { transcript, follow_up } = body ?? {};
      const r = store.db.prepare('UPDATE interviews SET transcript = COALESCE(?, transcript), follow_up = COALESCE(?, follow_up) WHERE id = ?')
        .run(transcript ?? null, follow_up ?? null, Number(p.id));
      return r.changes ? { ok: true } : { ok: false, error: 'not found' };
    },
    'GET /api/interview-prep/status': async () => ({ ...ivState, logs: ivState.logs.slice(-40) }),
    'GET /api/interview-review/status': async () => ({ ...ivState, logs: ivState.logs.slice(-40) }),
    'POST /api/interview-prep': async (q, p, body) => startTask(ivState, '面试准备', onLog => runInterviewPrep({
      config, store, jobId: body?.job_id, round: body?.round || '一面', onLog: (step, msg) => onLog({ step, msg }),
    })),
    'POST /api/interview-review': async (q, p, body) => startTask(ivState, '面试复盘', onLog => runInterviewReview({
      config, store, interviewId: body?.interview_id, onLog: (step, msg) => onLog({ step, msg }),
    })),

    // ── M4 漏斗 ──
    'GET /api/funnel': async () => {
      const days = Number(q.get('days') || 30);
      const since = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10);
      const daily = store.db.prepare(`
        SELECT substr(first_seen_at, 1, 10) d, COUNT(*) n FROM jobs
        WHERE first_seen_at >= ? GROUP BY d ORDER BY d
      `).all(since + 'T');
      const greeted = store.db.prepare(`
        SELECT substr(sent_at, 1, 10) d, COUNT(*) n FROM greetings
        WHERE sent_at >= ? AND result != '草稿' GROUP BY d ORDER BY d
      `).all(since + 'T');
      const byStatus = store.stats();
      return { daily, greeted, byStatus, total: store.total() };
    },
    // ── M5 简历工坊 ──
    'GET /api/resumes': async () => {
      try { store.db.exec('ALTER TABLE resumes ADD COLUMN html_path TEXT DEFAULT \'\''); } catch {}
      return store.db.prepare('SELECT * FROM resumes ORDER BY is_core DESC, id DESC LIMIT 50').all();
    },
    'GET /api/resume-questions': async () => INTERVIEW_QUESTIONS,
    'GET /api/resumes/:id/file': async (q, p) => {
      const row = store.db.prepare('SELECT * FROM resumes WHERE id = ?').get(Number(p.id));
      if (!row) return { error: 'not found' };
      const fmt = q.get('format') === 'html' && row.html_path ? 'html' : 'md';
      const fp = fmt === 'html' ? row.html_path : row.path;
      const fs = await import('node:fs');
      if (!fp || !fs.existsSync(fp)) return { error: 'file missing' };
      return { id: row.id, format: fmt, content: fs.readFileSync(fp, 'utf-8') };
    },
    'POST /api/resumes/import': async (q, p, body) => {
      try { return { ok: true, ...importResume({ store, name: body?.name, content: body?.content }) }; }
      catch (e) { return { ok: false, error: e.message }; }
    },
    'PATCH /api/resumes/:id/core': async (q, p) => {
      try { return setCoreResume({ store, id: p.id }); }
      catch (e) { return { ok: false, error: e.message }; }
    },
    'GET /api/resume-generate/status': async () => ({ ...resumeState, logs: resumeState.logs.slice(-40) }),
    'POST /api/resume-generate': async (q, p, body) => startTask(resumeState, '简历生成', onLog => runResumeGenerate({
      config, store, answers: body?.answers ?? {}, name: body?.name, onLog: (step, msg) => onLog({ step, msg }),
    })),

    // ── v2 引导向导 ──
    'GET /api/onboarding': async () => onboardingState({ config, store }),
    'POST /api/pick-directory': async () => {
      // 弹 Windows 原生「选择文件夹」对话框（异步执行不阻塞服务；浏览器拿不到绝对路径，只能后端弹）
      const { execFile } = await import('node:child_process');
      const pathMod = await import('node:path');
      const PS_EXE = pathMod.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const ps = `Add-Type -AssemblyName System.Windows.Forms | Out-Null;` +
        `$d = New-Object System.Windows.Forms.FolderBrowserDialog;` +
        `$d.Description = '选择 JobLai 求职工作目录';` +
        `$d.ShowNewFolderButton = $true;` +
        `if ($d.ShowDialog() -eq 'OK') { [Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($d.SelectedPath))) }`;
      return await new Promise(resolve => {
        execFile(PS_EXE, ['-NoProfile', '-STA', '-Command', ps], { timeout: 300_000, windowsHide: true }, (err, stdout, stderr) => {
          const b64 = String(stdout || '').trim();
          if (b64 && !err) {
            // Base64 传输路径，避开 powershell 控制台码页（GBK）与中文路径的编码冲突
            const dir = Buffer.from(b64, 'base64').toString('utf-8');
            return resolve({ ok: true, dir });
          }
          const cancelled = !b64 && (!err || (!stderr && err.killed === false));
          resolve({ ok: false, error: cancelled ? '未选择' : `${err ? err.message + ' ' : ''}${String(stderr || '').slice(0, 120)}`.trim() || '未选择' });
        });
      });
    },
    'POST /api/onboarding/workspace': async (q, p, body) => {
      try {
        const ob = await setWorkspaceAsync(body?.dir, { dshBase: config.dsh?.base });
        config.onboarding = { ...(config.onboarding || {}), ...ob };
        return { ok: true, ...onboardingState({ config, store }) };
      }
      catch (e) { return { ok: false, error: e.message }; }
    },
    'POST /api/onboarding/skip': async () => { saveOnboarding({ skipped: true }); config.onboarding = { ...(config.onboarding || {}), skipped: true }; return { ok: true }; },
    'POST /api/onboarding/reset-goal': async () => {
      const cur = config.onboarding?.goal || {};
      saveOnboarding({ goal: { ...cur, strategyCard: null } });   // 保留 form（二次修改预填），只清卡
      config.onboarding = { ...(config.onboarding || {}), goal: { ...cur, strategyCard: null } };
      return { ok: true };
    },
    'GET /api/goal-advisor/status': async () => ({ ...goalState, logs: goalState.logs.slice(-20) }),
    'POST /api/goal-advisor': async (q, p, body) => startTask(goalState, '定位顾问', onLog => runGoalAdvisor({
      config, store, form: body?.form, onLog: (step, msg) => onLog({ step, msg }),
    })),
    'POST /api/onboarding/first-collect-done': async () => { markFirstCollect(); return { ok: true }; },
    'POST /api/dsh-launch': async (q, p, body) => {
      try { return await launchDshTask({ config, task: body?.task, context: body?.context }); }
      catch (e) { return { ok: false, error: e.message }; }
    },
    'POST /api/resume/parse-file': async (q, p, body) => {
      // body: { filename, contentBase64 }（前端读文件转 base64）
      try {
        const buf = Buffer.from(String(body?.contentBase64 || ''), 'base64');
        if (!buf.length) return { ok: false, error: '文件内容为空' };
        const r = parseResumeFile({ filename: body?.filename, buffer: buf });
        return { ok: true, text: r.text.slice(0, 20000) };
      } catch (e) { return { ok: false, error: e.message }; }
    },

    // ── 策略配置（前端面板 / DSH 对话共用）──
    'GET /api/strategy': async () => ({ strategy: readStrategy(config), fields: STRATEGY_FIELDS }),
    'POST /api/strategy': async (q, p, body) => {
      const r = writeStrategy(body || {});
      if (r.ok) {
        // 落盘成功后同步内存 config（collect/match 等读的是这个对象，即时生效）
        config.search = { ...(config.search || {}), ...(r.strategy.keywords !== undefined ? { keywords: r.strategy.keywords } : {}), ...(r.strategy.cities !== undefined ? { cities: r.strategy.cities } : {}), max_per_city: r.strategy.max_per_city, min_salary_k: r.strategy.min_salary_k, exclude_keywords: r.strategy.exclude_keywords };
        config.match = { ...(config.match || {}), auto: r.strategy.match_auto };
        config.greet = { ...(config.greet || {}), daily_limit: r.strategy.greet_daily_limit };
      }
      return r;
    },

    'GET /api/setup-check': async () => {
      const checks = [];
      checks.push({ item: 'Chrome CDP', ok: (await probeCdp(config.cdp?.base || 'http://127.0.0.1:3456')).ok });
      checks.push({ item: 'DSH（LLM）', ok: (await new DshClient(config.dsh?.base).health()).ok });
      const fs = await import('node:fs');
      const rp = config.resume?.path;
      checks.push({ item: '核心简历', ok: !!rp && fs.existsSync(rp), hint: rp || 'config.resume.path 未配置' });
      checks.push({ item: '数据库', ok: store.total() > 0, hint: store.total() + ' 条职位（0 条时先「采集一轮」）' });
      return checks;
    },
  };

  return async function handle(req, res, url, body) {
    const key = `${req.method} ${url.pathname}`;
    // 动态路由 :id
    let handler = routes[key];
    let params = {};
    if (!handler) {
      for (const [k, fn] of Object.entries(routes)) {
        const mk = k.replace(/:[^/]+/g, '([^/]+)');
        if (k.includes(':')) {
          const m = key.match(new RegExp('^' + mk.replace(/\//g, '\\/') + '$'));
          if (m) { handler = fn; const names = (k.match(/:[^/]+/g) || []).map(s => s.slice(1)); names.forEach((n, i) => params[n] = m[i + 1]); break; }
        }
      }
    }
    if (!handler) { res.writeHead(404, jsonH); res.end(JSON.stringify({ error: 'not found', key })); return; }
    try {
      const result = await handler(url.searchParams, params, body);
      res.writeHead(200, jsonH); res.end(JSON.stringify(result ?? {}));
    } catch (e) {
      res.writeHead(400, jsonH); res.end(JSON.stringify({ error: e.message }));
    }
  };
}

const jsonH = { 'Content-Type': 'application/json; charset=utf-8' };
