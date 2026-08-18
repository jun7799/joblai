/**
 * JobLai 打招呼发送 — 收编自 boss-greet/send-greet.mjs（修复版）
 * 链路：打开 JD 详情页 → 点「立即沟通」→ 验证选中对话匹配公司关键词 → 输入文案 → 发送
 * 安全设计：verify 不匹配一律跳过（防发错对象）；dryRun 走到输入文案但不点发送；
 *          每日上限（config.greet.daily_limit）；随机间隔（interval_sec）
 */
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function cdpFetch(base, url, opts = {}) {
  const res = await fetch(url.startsWith('http') ? url : base + url, { ...opts, signal: AbortSignal.timeout(opts.timeout || 20000) });
  return res.json();
}
async function evalJS(base, tid, js) {
  const j = await cdpFetch(base, `/eval?target=${tid}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: js });
  try { return JSON.parse(j.value); } catch { return { raw: j.value, error: j.error }; }
}

/** 今日已发送条数（每日上限控制） */
export function sentToday(store) {
  const day = new Date(); day.setHours(0, 0, 0, 0);
  return store.db.prepare("SELECT COUNT(*) n FROM greetings WHERE sent_at >= ? AND result != '草稿'").get(day.toISOString()).n;
}

/**
 * 发送打招呼。
 * @param ids greetings 表 id 数组（草稿）
 * @param dryRun true = 走到「输入文案」但不点发送（链路验证/彩排）
 */
export async function runGreetSend({ config, store, onLog = () => {}, ids = [], dryRun = false } = {}) {
  const base = config.cdp?.base || 'http://127.0.0.1:3456';
  const limit = Number(config.greet?.daily_limit) || 20;
  const [lo, hi] = config.greet?.interval_sec || [8, 15];

  if (!ids.length) throw new Error('未指定要发送的文案 id');
  const drafts = store.db.prepare(`
    SELECT g.id, g.message, j.url, j.title, j.company, j.id job_id
    FROM greetings g JOIN jobs j ON j.id = g.job_id
    WHERE g.id = ? AND g.result = '草稿' AND g.message != ''
  `);
  const [minSec, maxSec] = [Math.min(lo, hi), Math.max(lo, hi)];

  const used = sentToday(store);
  const quota = limit - used;
  if (quota <= 0) throw new Error(`今日已发送 ${used} 条，达到上限 ${limit}（风控保护，明天再发）`);
  const batch = ids.slice(0, quota).map(id => drafts.get(id)).filter(Boolean);
  if (!batch.length) throw new Error('所选 id 无可发送草稿（需 result=草稿 且有文案）');
  onLog('info', `本批发送 ${batch.length} 条${dryRun ? '（dryRun 彩排：不点发送）' : ''}，今日额度剩 ${quota - batch.length}/${limit}`);

  let ok = 0, skip = 0;
  for (const g of batch) {
    const kw = (g.company || '').split(/[-·\s（(]/)[0]?.trim() || g.title.slice(0, 4);
    onLog('send', `${g.company} · ${g.title.slice(0, 18)}（verify:${kw}）`);
    try {
      // 1. 打开详情页
      const tab = await cdpFetch(base, `/new?url=${encodeURIComponent(g.url)}`);
      if (!tab.targetId) throw new Error('/new: ' + JSON.stringify(tab).slice(0, 80));
      const tid = tab.targetId;
      await sleep(4500);

      // 2. 点沟通
      const click = await evalJS(base, tid, `(() => { const btn = document.querySelector('.btn-startchat'); if(!btn) return JSON.stringify({err:'no btn', url:location.href}); btn.click(); return JSON.stringify({btnText:btn.innerText}); })()`);
      if (click.err) { onLog('skip', '  无沟通按钮（职位可能已关闭）'); skip++; await cdpFetch(base, `/close?target=${tid}`).catch(() => {}); continue; }
      await sleep(6000);

      // 3. 验证选中对话 + 输入文案
      const act = await evalJS(base, tid, `(async () => {
        const sel = document.querySelector('.friend-content.selected');
        let selTxt = 'none';
        if (sel) { let p = sel; while (p && !p.classList.contains('friend-content-warp')) p = p.parentElement; selTxt = p ? p.innerText.replace(/\\s+/g,' ').slice(0,70) : sel.innerText.replace(/\\s+/g,' ').slice(0,70); }
        const input = document.querySelector('.chat-input');
        if (!input) return JSON.stringify({err:'no input', selected:selTxt});
        if (!selTxt.includes(${JSON.stringify(kw)})) return JSON.stringify({mismatch:true, selected:selTxt});
        input.focus(); await new Promise(r=>setTimeout(r,200));
        document.execCommand('insertText', false, ${JSON.stringify(g.message)});
        await new Promise(r=>setTimeout(r,400));
        return JSON.stringify({ok:true, selected:selTxt, len:input.innerText.length});
      })()`);
      if (!act.ok) {
        onLog('skip', `  验证未通过（${act.mismatch ? '选中对话与公司不匹配' : act.err}）——不发送`);
        skip++; await cdpFetch(base, `/close?target=${tid}`).catch(() => {}); continue;
      }
      await sleep(900);

      // 4. 发送（dryRun 跳过）
      if (dryRun) {
        onLog('dry', `  [彩排] 已输入未发送（输入框 ${act.len} 字，选中：${act.selected.slice(0, 30)}）`);
        ok++;
      } else {
        const send = await evalJS(base, tid, `(() => { const btn = document.querySelector('.btn-send'); if(!btn) return JSON.stringify({err:'no send btn'}); if(btn.classList.contains('disabled')||btn.disabled) return JSON.stringify({err:'disabled'}); btn.click(); return JSON.stringify({sent:true}); })()`);
        if (send.sent) {
          ok++;
          const now = new Date().toISOString();
          store.db.prepare("UPDATE greetings SET sent_at = ?, result = '已发送' WHERE id = ?").run(now, g.id);
          store.db.prepare("UPDATE jobs SET status = '已打招呼', greeted_at = ? WHERE id = ? AND status = '新发现'").run(now, g.job_id);
          store.logEvent('greet_sent', { job_id: g.job_id });
          onLog('ok', `  已发送 ✓（状态已回写）`);
        } else { skip++; onLog('skip', `  发送按钮异常：${send.err}`); }
      }
      await cdpFetch(base, `/close?target=${tid}`).catch(() => {});
    } catch (e) {
      skip++; onLog('error', `  失败: ${e.message.slice(0, 100)}`);
    }
    await sleep(minSec * 1000 + Math.random() * (maxSec - minSec) * 1000); // 防风控随机间隔
  }
  return { ok, skip, dryRun, usedBefore: used };
}
