// 四页签组件（完整交互）
const STATUS_LIST = ["新发现", "已打招呼", "已回复", "约面试", "面试中", "已拒", "offer", "不合适"];

function TaskBar() {
  const tasks = ["collect", "enrich", "match"].map(k => useTask(k));
  const active = tasks.find(t => t.running) || tasks.find(t => t.result && !t.summarized);
  const item = active && (active.running || active.result || active.error) ? active : null;
  if (!item) return null;
  const key = tasks.indexOf(item) === 0 ? "collect" : tasks.indexOf(item) === 1 ? "enrich" : "match";
  // 运行中：标题行实时显示最新进度（含 (x/N) 的日志行）
  const progressLine = item.running && (item.logs || []).slice().reverse().find(l => /\(\d+\/\d+\)/.test(l));
  return h("div", { className: "jl-taskbar" },
    item.running
      ? h("b", null, "⏳ " + (progressLine ? progressLine.slice(0, 70) : "任务进行中…"))
      : item.error ? "❌ " + item.error : "✅ " + summarize[key](item.result),
    h(LogView, { lines: item.logs || [] }));
}

function JobsPane() {
  const [status, setStatus] = React.useState("");
  const [city, setCity] = React.useState("");
  const [score, setScore] = React.useState("0");
  const [q, setQ] = React.useState("");
  const [favOnly, setFavOnly] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const [picked, setPicked] = React.useState({});
  const st = useJson("/api/stats");
  const cfg = useJson("/api/config");
  const p = new URLSearchParams({ page_size: "15", sort: "newest", page: String(page),
    min_llm: score === "pending" ? "0" : score, pending: score === "pending" ? "1" : "0" });
  if (status) p.set("status", status);
  if (city) p.set("city", city);
  if (q) p.set("q", q);
  if (favOnly) p.set("fav_only", "1");
  const list = useJson("/api/jobs?" + p.toString());
  const collect = useTask("collect"), enrich = useTask("enrich"), match = useTask("match"), draft = useTask("draft");
  const refreshAll = () => { list.reload(); st.reload(); };
  React.useEffect(() => { refreshAll(); }, [collect.result, enrich.result, match.result]);
  React.useEffect(() => { if (draft.result) { setPicked({}); refreshAll(); } }, [draft.result]);

  const onFav = async id => { await patch("/api/jobs/" + id, { favorite: "toggle" }); list.reload(); };
  const onStatus = async (id, v) => { await patch("/api/jobs/" + id, { status: v }); refreshAll(); };
  const pickedIds = Object.entries(picked).filter(([, v]) => v).map(([k]) => Number(k));

  // 统计 chip 点击：设筛选 + 高亮
  const [activeStat, setActiveStat] = React.useState("");
  const favCount = useJson("/api/jobs?fav_only=1&page_size=1");
  const statClick = (st, special) => {
    setActiveStat(special || st || "all");
    setPage(1);
    if (special === "fav") { setFavOnly(true); setStatus(""); return; }
    setFavOnly(false); setStatus(st);
  };

  // CDP 未连接提示条
  const cdpSt = useJson("/api/cdp-status");
  const cdpDown = !cdpSt.loading && cdpSt.data && !cdpSt.data.ok;

  return h("div", null,
    cdpDown ? h("div", { style: { border: "1px solid #c4402044", background: "#c4402011", borderRadius: 8, padding: "6px 10px", marginBottom: 8, display: "flex", gap: 8, alignItems: "center" } },
      h("span", { style: { color: "#e06a4a", fontSize: 12 } }, "⚠ Chrome CDP 未连接"),
      h("span", { className: "jl-cdp-fix", onClick: async () => {
        const r = await post("/api/dsh-launch", { task: "cdp" });
        if (r.ok) window.open(r.url, "_blank");
      } }, "让 AI 管家帮你修复 →")) : null,
    // 统计（可点击筛选 + 选中高亮）
    st.loading ? h(Spin) : st.error ? h(Empty, null, "JobLai 不可达：", st.error) :
      h("div", { style: { display: "flex", gap: 5, flexWrap: "wrap", marginBottom: 8 } },
        h(Chip, { accent: true, onClick: () => statClick("", ""), style: { cursor: "pointer", background: activeStat === "all" ? "var(--accent)" : undefined, color: activeStat === "all" ? "#fff" : undefined, borderColor: activeStat === "all" ? "var(--accent)" : undefined } }, "全部 " + st.data.total),
        st.data.todayNew ? h(Chip, { accent: true, onClick: () => statClick("", ""), style: { cursor: "pointer" } }, "今日 +" + st.data.todayNew) : null,
        favCount.data?.total ? h(Chip, { onClick: () => statClick("", "fav"), style: { cursor: "pointer", background: activeStat === "fav" ? "var(--accent)" : undefined, color: activeStat === "fav" ? "#fff" : undefined, borderColor: "#b4552f66" } }, "★" + favCount.data.total) : null,
        (st.data.byStatus || []).slice(0, 5).map(x =>
          h(Chip, { key: x.status, onClick: () => statClick(x.status, ""), style: { cursor: "pointer", background: activeStat === x.status ? "var(--accent)" : undefined, color: activeStat === x.status ? "#fff" : undefined } }, x.status + " " + x.n))),
    // 任务按钮（勾选生成文案 + 采集一条龙）
    h("div", { style: { display: "flex", gap: 6, margin: "8px 0", flexWrap: "wrap", alignItems: "center" } },
      pickedIds.length ? h(Btn, { kind: "accent", disabled: draft.running || pickedIds.length > 10, onClick: () => draft.start({ ids: pickedIds }), title: "对勾选岗位生成打招呼文案（去打招呼页查看/发送）" },
        draft.running ? "文案生成中…" : "✍ 生成打招呼文案 (" + Math.min(pickedIds.length, 10) + ")") : null,
      pickedIds.length > 10 ? h(Meta, null, "最多10个/批") : null,
      h(Btn, { kind: "accent", disabled: collect.running, onClick: () => collect.start(), title: "采集→补全薪资JD→AI匹配打分，一条龙约3-5分钟" }, collect.running ? "采集中…" : "采集")),
    h(TaskBar),
    // 筛选
    h("div", { style: { display: "flex", gap: 6, margin: "8px 0", flexWrap: "wrap", alignItems: "center" } },
      h("input", { className: "jl-input", style: { flex: 1, minWidth: 90 }, placeholder: "搜职位/公司…", value: q,
        onChange: e => { setQ(e.target.value); setPage(1); } }),
      h("select", { className: "jl-sel", value: status, onChange: e => { setStatus(e.target.value); setPage(1); } },
        h("option", { value: "" }, "全部状态"), STATUS_LIST.map(s => h("option", { key: s }, s))),
      h("select", { className: "jl-sel", value: city, onChange: e => { setCity(e.target.value); setPage(1); } },
        h("option", { value: "" }, "全部城市"), ((cfg.data && cfg.data.cities) || []).map(c => h("option", { key: c }, c))),
      h("select", { className: "jl-sel", value: score, onChange: e => { setScore(e.target.value); setPage(1); } },
        h("option", { value: "0" }, "全部匹配"), h("option", { value: "90" }, "≥90 强推"), h("option", { value: "75" }, "≥75 推荐"), h("option", { value: "60" }, "≥60 可投"), h("option", { value: "pending" }, "待评估")),
      h("label", { style: { fontSize: 12, display: "flex", gap: 3, alignItems: "center", cursor: "pointer" } },
        h("input", { type: "checkbox", checked: favOnly, onChange: e => { setFavOnly(e.target.checked); setPage(1); } }), "★")),
    // 列表
    list.loading ? h(Spin) : (list.data && list.data.items || []).map(j => {
      const llm = j.llm_score != null ? Number(j.llm_score) : null;
      const reason = (j.llm_reason || "").replace(/^匹配：/, "").split("｜风险")[0];
      return h("div", { key: j.id, style: { borderBottom: "1px solid rgba(255,255,255,.06)", padding: "6px 0" } },
        h("div", { className: "jl-row", style: { borderBottom: "none", padding: 0 } },
          j.status === "新发现" ? h("input", { type: "checkbox", checked: !!picked[j.id], onChange: e => setPicked({ ...picked, [j.id]: e.target.checked }), style: { accentColor: "#b4552f", marginRight: 4 }, title: "勾选生成打招呼文案" }) : null,
          h("span", { className: "jl-fav" + (j.favorite ? " on" : ""), onClick: () => onFav(j.id), title: "ID " + j.id }, j.favorite ? "★" : "☆"),
          llm != null ? h("span", { className: "jl-ai", title: j.llm_reason || "" }, llm.toFixed(llm % 1 ? 1 : 0)) : h(Meta, { title: "尚未跑AI匹配" }, "—"),
          h(Link, { href: j.url, className: "jl-link jl-title" }, j.title),
          h("span", { className: "jl-meta", style: { whiteSpace: "nowrap" } }, (j.salary || "") + " " + (j.city || "")),
          h("select", { className: "jl-status", value: j.status, onChange: e => onStatus(j.id, e.target.value) },
            STATUS_LIST.map(s => h("option", { key: s }, s))),
          h("button", { className: "jl-btn", style: { padding: "2px 7px", fontSize: 11 }, title: "生成面试准备方案", onClick: () => prepIv(j.id, j.company) }, "🎤")),
        reason ? h("div", { className: "jl-meta", style: { padding: "1px 0 2px 30px" }, title: j.llm_reason }, "↳ " + reason.slice(0, 60) + (reason.length > 60 ? "…" : "")) : null);
    }),
    // 分页
    list.data && list.data.total > 15 ? h("div", { className: "jl-pager" },
      h(Btn, { disabled: page <= 1, onClick: () => setPage(page - 1) }, "‹ 上一页"),
      h(Meta, null, page + " / " + Math.ceil(list.data.total / 15)),
      h(Btn, { disabled: page >= Math.ceil(list.data.total / 15), onClick: () => setPage(page + 1) }, "下一页 ›")) : null);
}

function prepIv(jobId, company) {
    const round = prompt('「' + company + '」面试轮次：', '一面');
    if (!round) return;
    startIvPrep(jobId, round);
  }
  async function startIvPrep(jobId, round) {
    const r = await post("/api/interview-prep", { job_id: jobId, round });
    if (!r.ok) { alert(r.error || "启动失败"); return; }
    const t = setInterval(async () => {
      try {
        const s = await api("/api/interview-task/status");
        if (!s.running) {
          clearInterval(t);
          alert(s.error ? "面试准备失败：" + s.error : "✅ 面试准备已生成，请切换到「面试」页查看方案");
        }
      } catch {}
    }, 3000);
  }
  function GreetPane() {
  const g = useJson("/api/greetings");
  const draft = useTask("draft");
  const send = useTask("send");
  const [editId, setEditId] = React.useState(0);
  const [editText, setEditText] = React.useState("");
  const [checked, setChecked] = React.useState({});
  const [msg, setMsg] = React.useState("");
  React.useEffect(() => { if (send.result || send.error) { g.reload(); setChecked({}); } }, [send.result, send.error]);

  const saveEdit = async id => {
    const r = await patch("/api/greetings/" + id, { message: editText });
    setMsg(r.ok ? "✅ 文案已更新" : "❌ " + r.error);
    if (r.ok) { setEditId(0); g.reload(); }
  };
  const checkedIds = Object.entries(checked).filter(([, v]) => v).map(([k]) => Number(k));
  const doSend = async dryRun => {
    if (!checkedIds.length) { setMsg("先勾选要发送的文案"); return; }
    setMsg(dryRun ? "彩排进行中…" : "发送进行中…（每个 8-15s）");
    await send.start({ ids: checkedIds, dry_run: dryRun });
  };

  return h("div", null,
    h("div", { style: { display: "flex", gap: 6, margin: "4px 0 10px", flexWrap: "wrap", alignItems: "center" } },
      h(Btn, { disabled: draft.running, onClick: () => draft.start() }, draft.running ? "生成中…" : "生成文案（收藏岗）"),
      h(Btn, { kind: "accent", disabled: send.running || !checkedIds.length, onClick: () => doSend(false) }, send.running ? "发送中…" : "🚀 发送选中(" + checkedIds.length + ")"),
      h(Btn, { disabled: send.running || !checkedIds.length, onClick: () => doSend(true) }, "彩排"),
      h(Link, { href: JOBLAI_BASE }, "完整版→")),
    msg ? h(Meta, null, msg) : null,
    (draft.running || draft.result || draft.error) && draft.logs ? h("div", { className: "jl-taskbar" },
      draft.running ? "⏳ 生成中…" : draft.error ? "❌ " + draft.error : "✅ 已生成 " + (draft.result?.saved ?? "") + " 条",
      h(LogView, { lines: draft.logs, max: 120 })) : null,
    send.running && send.logs ? h("div", { className: "jl-taskbar" }, "⏳ 发送任务：", h(LogView, { lines: send.logs })) : null,
    g.loading ? h(Spin) : (g.data || []).length ? (g.data || []).map(x => {
      const sent = x.result && x.result !== "草稿";
      return h("div", { key: x.id, className: "jl-card", style: sent ? { opacity: 0.55 } : null },
        h("div", { style: { display: "flex", gap: 8, alignItems: "baseline" } },
          sent ? h(Chip, null, "✓ " + (x.result === "已发送" ? "已发送 " + String(x.sent_at || "").slice(5, 10) : x.result))
               : h("label", { style: { display: "flex", gap: 4, alignItems: "center", fontSize: 12, cursor: "pointer" } },
                   h("input", { type: "checkbox", checked: !!checked[x.id], onChange: e => setChecked({ ...checked, [x.id]: e.target.checked }), style: { accentColor: "#b4552f" } }), "选中"),
          h("b", null, x.company || ""), h(Meta, null, (x.title || "").slice(0, 22) + " " + (x.salary || "")),
          !sent ? h("span", { style: { marginLeft: "auto" } }, editId === x.id
            ? h(Btn, { onClick: () => saveEdit(x.id) }, "保存")
            : h(Btn, { onClick: () => { setEditId(x.id); setEditText(x.message); } }, "✏ 改")) : null),
        editId === x.id
          ? h("textarea", { className: "jl-input", style: { width: "100%", minHeight: 90, marginTop: 6 }, value: editText, onChange: e => setEditText(e.target.value) })
          : h("div", { style: { margin: "6px 0" } }, x.message));
    }) : h(Empty, null, "暂无文案——在职位页勾选岗位点「生成文案」，或收藏★后点上方生成"));
}

function InterviewPane() {
  const iv = useJson("/api/interviews");
  const [openId, setOpenId] = React.useState(0);
  const renderPlan = raw => {
    let a; try { a = JSON.parse(raw || "null"); } catch { return null; }
    if (!a) return h(Empty, null, "尚无 AI 方案");
    return h("div", null,
      a.intro ? h("div", null, h("div", { className: "jl-sec" }, "🎤 自我介绍"), h("div", { className: "jl-plan" }, a.intro)) : null,
      (a.questions || []).length ? h("div", null, h("div", { className: "jl-sec" }, "📋 题组 " + a.questions.length + " 题"),
        a.questions.map((q, i) => h("div", { key: i, className: "jl-q" },
          h("div", null, h("b", null, i + 1 + ". " + q.question)),
          h(Meta, null, "考察：" + (q.focus || "")),
          h("div", { className: "jl-plan" }, "建议：" + (q.advice || "").slice(0, 220))))) : null,
      (a.risks || []).length ? h("div", null, h("div", { className: "jl-sec" }, "⚠ 风险点"), h("div", { className: "jl-plan" }, a.risks.map(r => "· " + r).join("\n"))) : null,
      a.score ? h("div", null, h("div", { className: "jl-sec" }, "📊 复盘 " + a.score + "/10"), h("div", { className: "jl-plan" },
        "好：" + (a.good || []).join("；") + "\n差：" + (a.bad || []).join("；") + "\n行动：" + (a.actions || []).join("；"))) : null);
  };
  return h("div", null,
    h("div", { style: { marginBottom: 8 } }, "对管家说「XX约我 X 面，帮我准备」或在 ", h(Link, { href: JOBLAI_BASE }, "Web UI"), " 生成"),
    iv.loading ? h(Spin) : (iv.data || []).length ? (iv.data || []).map(x => h("div", { key: x.id, className: "jl-card" },
      h("div", { style: { display: "flex", gap: 8, alignItems: "baseline" } },
        h("b", null, "#" + x.id + " " + (x.company || "")),
        h(Meta, null, (x.round || "") + (x.analysis ? " · 方案✓" : "")),
        h("span", { style: { marginLeft: "auto" } }, h(Btn, { onClick: () => setOpenId(openId === x.id ? 0 : x.id) }, openId === x.id ? "收起" : "查看"))),
      openId === x.id ? renderPlan(x.analysis) : null)) : h(Empty, null, "暂无面试记录"));
}

function ResumePane() {
  const r = useJson("/api/resumes");
  const setCore = async id => { await patch("/api/resumes/" + id + "/core"); r.reload(); };
  return h("div", null,
    h("div", { style: { marginBottom: 8 } }, "简历工坊（访谈生成/导入/打印版）在 ", h(Link, { href: JOBLAI_BASE }, "Web UI"), "，这里管理档案："),
    r.loading ? h(Spin) : (r.data || []).length ? (r.data || []).map(x => h("div", { key: x.id, className: "jl-row" },
      h("span", { className: "jl-fav" + (x.is_core ? " on" : "") }, x.is_core ? "⭐" : "☆"),
      h("span", { className: "jl-title" }, x.name),
      h(Meta, null, x.category || ""),
      x.is_core ? h(Chip, { accent: true }, "核心") : h(Btn, { onClick: () => setCore(x.id) }, "设核心"))) : h(Empty, null, "暂无简历档案"));
}
