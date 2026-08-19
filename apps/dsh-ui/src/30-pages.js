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
  const st = useJson("/api/stats");
  const cfg = useJson("/api/config");
  const p = new URLSearchParams({ page_size: "15", sort: "newest", page: String(page),
    min_llm: score === "pending" ? "0" : score, pending: score === "pending" ? "1" : "0" });
  if (status) p.set("status", status);
  if (city) p.set("city", city);
  if (q) p.set("q", q);
  if (favOnly) p.set("fav_only", "1");
  const list = useJson("/api/jobs?" + p.toString());
  const collect = useTask("collect"), enrich = useTask("enrich"), match = useTask("match");
  const refreshAll = () => { list.reload(); st.reload(); };
  React.useEffect(() => { refreshAll(); }, [collect.result, enrich.result, match.result]);

  const onFav = async id => { await patch("/api/jobs/" + id, { favorite: "toggle" }); list.reload(); };
  const onStatus = async (id, v) => { await patch("/api/jobs/" + id, { status: v }); refreshAll(); };

  return h("div", null,
    // 统计
    st.loading ? h(Spin) : st.error ? h(Empty, null, "JobLai 不可达：", st.error) :
      h("div", { style: { display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 } },
        h(Chip, { accent: true }, "全部 " + st.data.total),
        st.data.todayNew ? h(Chip, { accent: true }, "今日 +" + st.data.todayNew) : null,
        (st.data.byStatus || []).slice(0, 5).map(x => h(Chip, { key: x.status }, x.status + " " + x.n))),
    // 任务按钮
    h("div", { style: { display: "flex", gap: 6, margin: "8px 0", flexWrap: "wrap" } },
      h(Btn, { kind: "accent", disabled: collect.running, onClick: () => collect.start(), title: "采集一轮（自动补全薪资+JD，2-4分钟）" }, collect.running ? "采集中…" : "采集"),
      h(Btn, { disabled: enrich.running, onClick: () => enrich.start({ limit: 20 }) }, enrich.running ? "补全中…" : "补全"),
      h(Btn, { disabled: match.running, onClick: () => match.start({ limit: 10 }), title: "LLM 匹配评估" }, match.running ? "匹配中…" : "智能匹配")),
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
          h("span", { className: "jl-fav" + (j.favorite ? " on" : ""), onClick: () => onFav(j.id), title: "ID " + j.id }, j.favorite ? "★" : "☆"),
          llm != null ? h("span", { className: "jl-ai", title: j.llm_reason || "" }, llm.toFixed(llm % 1 ? 1 : 0)) : h(Meta, { title: "尚未跑AI匹配" }, "—"),
          h(Link, { href: j.url, className: "jl-link jl-title" }, j.title),
          h("span", { className: "jl-meta", style: { whiteSpace: "nowrap" } }, (j.salary || "") + " " + (j.city || "")),
          h("select", { className: "jl-status", value: j.status, onChange: e => onStatus(j.id, e.target.value) },
            STATUS_LIST.map(s => h("option", { key: s }, s)))),
        reason ? h("div", { className: "jl-meta", style: { padding: "1px 0 2px 30px" }, title: j.llm_reason }, "↳ " + reason.slice(0, 60) + (reason.length > 60 ? "…" : "")) : null);
    }),
    // 分页
    list.data && list.data.total > 15 ? h("div", { className: "jl-pager" },
      h(Btn, { disabled: page <= 1, onClick: () => setPage(page - 1) }, "‹ 上一页"),
      h(Meta, null, page + " / " + Math.ceil(list.data.total / 15)),
      h(Btn, { disabled: page >= Math.ceil(list.data.total / 15), onClick: () => setPage(page + 1) }, "下一页 ›")) : null);
}

function GreetPane() {
  const g = useJson("/api/greetings");
  const draft = useTask("draft");
  const [copied, setCopied] = React.useState(0);
  const copy = t => { navigator.clipboard.writeText(t); setCopied(1); setTimeout(() => setCopied(0), 1500); };
  return h("div", null,
    h("div", { style: { display: "flex", gap: 6, margin: "4px 0 10px" } },
      h(Btn, { kind: "accent", disabled: draft.running, onClick: () => draft.start() }, draft.running ? "生成中…" : "生成文案（收藏岗）"),
      h(Link, { href: JOBLAI_BASE }, "去 Web 确认发送 →")),
    draft.running || draft.result || draft.error ? h("div", { className: "jl-taskbar" },
      draft.running ? "⏳ DSH 生成文案中…" : draft.error ? "❌ " + draft.error : "✅ " + summarize.draft(draft.result),
      h("div", { className: "jl-log" }, (draft.logs || []).slice(-6).join("\n"))) : null,
    copied ? h(Chip, { accent: true }, "已复制") : null,
    g.loading ? h(Spin) : (g.data || []).length ? (g.data || []).map(x => h("div", { key: x.id, className: "jl-card" },
      h("div", null, h("b", null, x.company || ""), h(Meta, null, " · " + (x.title || "").slice(0, 22) + " " + (x.salary || ""))),
      h("div", { style: { margin: "6px 0" } }, x.message),
      h("div", { style: { display: "flex", gap: 6 } },
        h(Btn, { onClick: () => copy(x.message) }, "复制"),
        x.result && x.result !== "草稿" ? h(Chip, null, x.result) : h(Chip, { accent: true }, "草稿")))) : h(Empty, null, "暂无文案——先收藏★岗位，或点上方生成"));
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
