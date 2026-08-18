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
  if (dryRun) onLog('info', '注意：点「沟通」本身会与对方建立会话（Boss 机制），彩排非零副作用——同一岗位彩排一次即可');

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

      // 2. 点沟通 — 双模式（2026-08 Boss 改版后）：
      //    「立即沟通」(新会话) → 详情页弹 startchat-dialog
      //    「继续沟通」(已有会话) → 跳转 /web/geek/chat 页（旧结构 .chat-input/.friend-content）
      const BTN_JS = `(() => { const btn = document.querySelector('.btn-startchat'); if(!btn) return JSON.stringify({err:'no btn'}); return JSON.stringify({text: btn.innerText.replace(/\\s+/g,'')}); })()`;
      const btn = await evalJS(base, tid, BTN_JS);
      if (btn.err) { onLog('skip', '  无沟通按钮（职位可能已关闭）'); skip++; await cdpFetch(base, `/close?target=${tid}`).catch(() => {}); continue; }
      const isResume = (btn.text || '').includes('继续');
      const CLICK_JS = `(() => { document.querySelector('.btn-startchat').click(); return 'clicked'; })()`;
      await evalJS(base, tid, CLICK_JS).catch(() => {});
      await sleep(isResume ? 6000 : 4000);

      let act;
      if (isResume) {
        // ── 模式B：chat 页（跳转后）——旧版验证+输入逻辑 ──
        act = await evalJS(base, tid, `(async () => {
          const sel = document.querySelector('.friend-content.selected');
          let selTxt = 'none';
          if (sel) { let p = sel; while (p && !p.classList.contains('friend-content-warp')) p = p.parentElement; selTxt = p ? p.innerText.replace(/\\s+/g,' ').slice(0,70) : sel.innerText.replace(/\\s+/g,' ').slice(0,70); }
          const input = document.querySelector('.chat-input');
          if (!input) return JSON.stringify({err:'no input on chat page', selected:selTxt, url:location.href.slice(0,60)});
          if (!selTxt.includes(${JSON.stringify(kw)})) return JSON.stringify({mismatch:true, selected:selTxt});
          input.focus(); await new Promise(r=>setTimeout(r,200));
          document.execCommand('insertText', false, ${JSON.stringify(g.message)});
          await new Promise(r=>setTimeout(r,400));
          return JSON.stringify({ok:true, selected:selTxt, len:input.innerText.length, mode:'chat'});
        })()`);
      } else {
        // ── 模式A：startchat-dialog 弹窗（textarea 受控组件：原生赋值 + input 事件）──
        const HAS_DLG_JS = `(() => !!document.querySelector('.dialog-container.startchat-dialog, .startchat-dialog'))()`;
        const dialogUp = async () => { try { return (await evalJS(base, tid, HAS_DLG_JS)) === true; } catch { return false; } };
        if (!(await dialogUp())) {
          await evalJS(base, tid, CLICK_JS).catch(() => {});   // 二次点击
          await sleep(3000);
        }
        if (!(await dialogUp())) {
          act = { err: 'no dialog（弹窗未出现，可能被风控/需登录）' };
        } else {
          act = await evalJS(base, tid, `(async () => {
            const dlg = document.querySelector('.dialog-container.startchat-dialog') || document.querySelector('.startchat-dialog');
            if (!dlg) return JSON.stringify({err:'no dialog'});
            const who = (dlg.querySelector('.boss-info') || dlg.querySelector('.dialog-title') || dlg).innerText.replace(/\\s+/g,' ').slice(0,60);
            if (!who.includes(${JSON.stringify(kw)})) return JSON.stringify({mismatch:true, selected:who});
            const ta = dlg.querySelector('textarea.input-area') || dlg.querySelector('textarea');
            if (!ta) return JSON.stringify({err:'no textarea', selected:who});
            ta.focus();
            ta.value = ${JSON.stringify(g.message)};
            ta.dispatchEvent(new Event('input', {bubbles:true}));
            await new Promise(r=>setTimeout(r,500));
            const sendBtn = dlg.querySelector('.send-message');
            const ready = sendBtn && !sendBtn.classList.contains('disable');
            return JSON.stringify({ok:true, selected:who, len:ta.value.length, sendReady:ready, mode:'dialog'});
          })()`);
        }
      }
      if (!act.ok) {
        onLog('skip', `  验证未通过（${act.mismatch ? '弹窗对象与公司不匹配：' + (act.selected||'') : act.err}）——不发送`);
        skip++; await cdpFetch(base, `/close?target=${tid}`).catch(() => {}); continue;
      }
      if (act.mode === 'dialog' && act.sendReady === false) onLog('warn', '  发送按钮未激活（文案可能未注入成功），仍尝试');
      await sleep(900);

      // 4. 发送（dryRun 跳过；chat 页=.btn-send / dialog=.send-message）
      if (dryRun) {
        onLog('dry', `  [彩排·${act.mode === 'chat' ? 'chat页' : '弹窗'}] 已输入未发送（${act.len} 字，对象：${String(act.selected).slice(0, 30)}）`);
        ok++;
      } else {
        const sendJs = act.mode === 'chat'
          ? `(() => { const btn = document.querySelector('.btn-send'); if(!btn) return JSON.stringify({err:'no send btn'}); if(btn.classList.contains('disabled')||btn.disabled) return JSON.stringify({err:'disabled'}); btn.click(); return JSON.stringify({sent:true}); })()`
          : `(() => { const dlg = document.querySelector('.dialog-container.startchat-dialog') || document.querySelector('.startchat-dialog'); if(!dlg) return JSON.stringify({err:'no dialog'}); const btn = dlg.querySelector('.send-message'); if(!btn) return JSON.stringify({err:'no send btn'}); if(btn.classList.contains('disable')) return JSON.stringify({err:'disabled'}); btn.click(); return JSON.stringify({sent:true}); })()`;
        const send = await evalJS(base, tid, sendJs);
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
