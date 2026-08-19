// v2 引导向导：未完成时接管 dock（四步：目录→简历→目标→试采集）
function WizardPane({ onDone }) {
  const ob = useJson("/api/onboarding");
  // 步骤持久化：刷新/重开 dock 回到上次所在步骤（不再被弹回欢迎页）
  const [step, setStepRaw] = React.useState(() => { const v = Number(ls("jl.wzStep", "0")); return v >= 0 && v <= 4 ? v : 0; });
  const setStep = n => { setStepRaw(n); try { localStorage.setItem("jl.wzStep", String(n)); } catch {} };
  const goal = useTask("goal");
  React.useEffect(() => { if (ob.data?.done && step !== 0) onDone?.(); }, [ob.data?.done]);

  if (ob.loading) return h(Spin);
  if (ob.error) return h(Empty, null, "JobLai 不可达：", ob.error);
  const S = ob.data.steps;

  const stepMeta = [[1, "工作目录"], [2, "求职目标"], [3, "创建简历"], [4, "试抓取"]];
  return h("div", null,
    // 步骤条
    h("div", { style: { display: "flex", gap: 4, margin: "2px 0 12px" } },
      stepMeta.map(([n, t]) => h("button", {
        key: n, className: "jl-tab" + (step === n ? " on" : ""),
        onClick: () => setStep(n),
        style: { flex: 1, fontSize: 11.5, padding: "6px 2px", borderBottom: S[n]?.done ? "2px solid #1f5c3f" : undefined },
      }, (S[n]?.done ? "✓" : n) + " " + t))),
    step === 0 ? h(WzWelcome, { ob: ob.data, start: () => setStep(ob.data.steps[1].done ? (ob.data.steps[2].done ? (ob.data.steps[3].done ? 4 : 3) : 2) : 1) })
      : step === 1 ? h(WzDir, { ob: ob.data, refresh: ob.reload, next: () => { ob.reload(); setStep(2); } })
      : step === 2 ? h(WzGoal, { key: ob.data.goal?.strategyCard ? "card" : "form", ob: ob.data, refresh: ob.reload, goal, next: () => { ob.reload(); setStep(3); } })
      : step === 3 ? h(WzResume, { ob: ob.data, refresh: ob.reload, next: () => { ob.reload(); setStep(4); } })
      : h(WzCollect, { ob: ob.data, done: onDone }));
}

function WzWelcome({ ob, start }) {
  return h("div", null,
    h("div", { style: { fontSize: 15, fontWeight: 700, margin: "10px 0 6px" } }, "👋 欢迎使用 JobLai 求职伴侣"),
    h("div", { className: "jl-plan" }, "4 步完成初始化（约 10 分钟），之后每天只需要看简报、挑岗位、发招呼：\n1️⃣ 选择求职工作目录\n2️⃣ 和 AI 确定求职目标与策略（生成求职策略卡）\n3️⃣ 创建简历（围绕定位优化，可上传 Word/PDF）\n4️⃣ 抓第一批 JD 并自动匹配打分"),
    h("div", { style: { display: "flex", gap: 8, marginTop: 14 } },
      h(Btn, { kind: "accent", onClick: start }, ob.done ? "重新查看引导" : "开始 →"),
      h(Btn, { onClick: async () => { await post("/api/onboarding/skip"); location.reload(); } }, "跳过，我自己摸索")));
}

function WzDir({ ob, next }) {
  const [dir, setDir] = React.useState(ob.workspace || "");
  const [msg, setMsg] = React.useState("");
  const [picking, setPicking] = React.useState(false);
  const save = async () => {
    setMsg("保存中…");
    const r = await post("/api/onboarding/workspace", { dir: dir.trim() });
    setMsg(r.ok ? "✅ 已设置（DSH 已建/复用对应工作区）" : "❌ " + r.error);
    if (r.ok) setTimeout(next, 600);
  };
  const pick = async () => {
    if (picking) return;
    setPicking(true); setMsg("已弹出选择窗口，请在对话框中选择文件夹…");
    const r = await post("/api/pick-directory");
    if (r.ok) { setDir(r.dir); setMsg("✅ 已选择，点「就用这个」确认"); }
    else setMsg(r.error === '未选择' ? "" : "❌ " + r.error);
    setPicking(false);
  };
  return h("div", null,
    h("div", { className: "jl-sec" }, "① 求职工作目录"),
    h("div", { className: "jl-plan" }, "简历、职位库、面试记录等所有数据都存这个目录（本地，不上传）。可以点「浏览」在弹出的窗口里选，或直接用下面默认目录。"),
    h("div", { style: { display: "flex", gap: 6, marginTop: 8 } },
      h("input", { className: "jl-input", style: { flex: 1 }, value: dir, onChange: e => setDir(e.target.value) }),
      h(Btn, { disabled: picking, onClick: pick }, picking ? "…" : "📂 浏览")),
    h("div", { style: { display: "flex", gap: 8, alignItems: "center", marginTop: 10 } },
      h(Btn, { kind: "accent", disabled: picking, onClick: save }, "就用这个"),
      h(Meta, null, msg)));
}

function WzResume({ ob, next, refresh }) {
  const [mode, setMode] = React.useState(0);  // 0=选择 1=上传 2=粘贴 3=dsh
  const [parsed, setParsed] = React.useState(null);
  const [msg, setMsg] = React.useState("");
  const [busy, setBusy] = React.useState(false);   // 防重复操作：上传/存档/发起DSH期间锁定
  const fileRef = React.useRef(null);

  const upload = async ev => {
    const f = ev.target.files?.[0];
    if (!f) return;
    if (busy) return;
    setBusy(true); setMsg("解析中…");
    const b64 = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.readAsDataURL(f); });
    const r = await post("/api/resume/parse-file", { filename: f.name, contentBase64: b64 });
    if (r.ok) { setParsed({ name: f.name.replace(/\.[^.]+$/, ''), text: r.text }); setMsg("✅ 解析成功（" + r.text.length + ' 字）——检查下方内容后存档'); }
    else setMsg("❌ " + r.error);
    setBusy(false);
  };
  const saveParsed = async () => {
    if (busy) return;
    setBusy(true);
    const r = await post("/api/resumes/import", { name: parsed.name + "_原简历", content: parsed.text });
    if (r.ok) {
      await patch("/api/resumes/" + r.id + "/core");
      setMsg("✅ 原简历已存档并设为核心（后续在 DSH 里继续优化）");
      setTimeout(next, 900);
    } else setMsg("❌ " + r.error);
    setBusy(false);
  };
  const savePaste = async () => {
    if (busy) return;
    setBusy(true);
    const t = document.getElementById("wz-paste").value;
    if (t.trim().length < 50) { setMsg("内容太短"); setBusy(false); return; }
    const r = await post("/api/resumes/import", { name: "我的简历", content: t });
    if (r.ok) { await patch("/api/resumes/" + r.id + "/core"); setMsg("✅ 已存档并设为核心"); setTimeout(next, 800); }
    setBusy(false);
  };
  const goDsh = async () => {
    if (busy) return;
    setBusy(true);
    const c = ob.goal?.strategyCard;
    const ctx = c ? ("求职定位：" + c.positioning + "；目标岗位：" + (ob.goal.form?.positions || "") + "；薪资锚：" + (c.salaryAnchor || "") + "；简历风险点（协作时重点解决）：" + (c.resumeRisks || []).join("、")) : "";
    const r = await post("/api/dsh-launch", { task: "resume", context: ctx });
    setMsg(r.ok ? r.hint : "❌ " + r.error);
    if (r.ok) window.open(r.url, "_blank");
    setTimeout(() => setBusy(false), 5000);   // 5s 冷却防连点（后端 60s 幂等兜底）
  };

  if (ob.steps[3].done) return h("div", null, h("div", { className: "jl-sec" }, "③ 创建简历（围绕你的定位）"), h("div", { className: "jl-plan" }, "✅ 已有核心简历。想优化它？在 DSH 对话里找管家继续协作。"), h(Btn, { onClick: next }, "下一步 →"));

  return h("div", null,
    h("div", { className: "jl-sec" }, "③ 创建简历（围绕你的定位）"),
    mode === 0 ? h("div", null,
      h("div", { className: "jl-card", style: { cursor: "pointer" }, onClick: () => setMode(1) }, "📄 ", h("b", null, "我已有简历"), h("div", { className: "jl-meta" }, "Word / PDF / 旧版 md——上传解析后存档，再到 DSH 里让 AI 给优化意见")),
      h("div", { className: "jl-card", style: { cursor: "pointer" }, onClick: () => setMode(3) }, "💬 ", h("b", null, "从零开始（推荐，在 DSH 对话里完成）"), h("div", { className: "jl-meta" }, "AI 逐题访谈 → 初稿 → 协作优化 → 自动存档")),
      h("div", { className: "jl-card", style: { cursor: "pointer" }, onClick: () => setMode(2) }, "📋 ", h("b", null, "直接粘贴简历文本"), h("div", { className: "jl-meta" }, "已经有现成文本，贴进来直接存档"))) :
    mode === 1 ? h("div", null,
      h("input", { ref: fileRef, type: "file", accept: ".docx,.pdf,.md,.txt", style: { display: "none" }, onChange: upload }),
      h(Btn, { kind: "accent", disabled: busy, onClick: () => fileRef.current?.click() }, busy ? "处理中…" : "选择简历文件（docx/pdf/md）"),
      parsed ? h("div", { className: "jl-plan", style: { marginTop: 10, maxHeight: 180, overflow: "auto" } }, parsed.text.slice(0, 1500) + (parsed.text.length > 1500 ? "\n…" : "")) : null,
      parsed ? h(Btn, { kind: "accent", disabled: busy, onClick: saveParsed, style: { marginTop: 8 } }, busy ? "存档中…" : "存档并设为核心") : null,
      h("div", { style: { marginTop: 8 } }, h(Btn, { onClick: () => setMode(0) }, "« 返回"))) :
    mode === 2 ? h("div", null,
      h("textarea", { id: "wz-paste", className: "jl-input", style: { width: "100%", minHeight: 160, marginTop: 6 }, placeholder: "粘贴简历全文…" }),
      h("div", { style: { display: "flex", gap: 8, marginTop: 8 } }, h(Btn, { kind: "accent", disabled: busy, onClick: savePaste }, busy ? "存档中…" : "存档并设为核心"), h(Btn, { disabled: busy, onClick: () => setMode(0) }, "« 返回"))) :
    h("div", null,
      h("div", { className: "jl-plan" }, "点下面按钮：会在 DSH 里自动开一个「简历协作」会话并写好开场白，AI 会先问「你已经有简历了吗」，然后逐步陪你完成。定稿后记得让它存档（resume-save）。"),
      h(Btn, { kind: "accent", disabled: busy, style: { marginTop: 10 }, onClick: goDsh }, busy ? "发起中…" : "🚀 去 DSH 开始简历协作"),
      h("div", { style: { marginTop: 10 } }, h(Btn, { onClick: () => { refresh(); setMsg(""); } }, "我已经完成了，刷新检测 »"))),
    msg ? h("div", { className: "jl-meta", style: { marginTop: 8 } }, msg) : null);
}

function WzGoal({ ob, goal, next, refresh }) {
  const [form, setForm] = React.useState(() => ({
    positions: "", cities: "", salary: "", highlights: "",
    ...(ob.goal?.form || {}),          // 二次修改：预填上次输入
  }));
  const card = ob.goal?.strategyCard;
  const set = k => ev => setForm({ ...form, [k]: ev.target.value });
  const run = async () => {
    if (!form.positions.trim()) return;
    await goal.start({ form });
    // 不能依赖闭包里的 goal 快照（它不会更新）——轮询服务器真实状态
    const t = setInterval(async () => {
      try {
        const s = await api("/api/goal-advisor/status");
        if (!s.running) { clearInterval(t); refresh(); }
      } catch { /* 抖动继续轮询 */ }
    }, 3000);
  };
  const regen = async () => {
    await post("/api/onboarding/reset-goal");
    refresh();   // strategyCard 清空 → 回到表单二次修改
  };
  if (card) {
    const stale = !card.basedOnResume && ob.steps[3] && ob.steps[3].done;   // 无简历版 + 核心简历已就位
    return h("div", null,
      h("div", { className: "jl-sec" }, "② 求职策略卡"),
      stale ? h("div", { className: "jl-taskbar", style: { borderColor: "#b4882f66" } },
        "📌 这张卡生成时你还没有核心简历——「简历风险」与「薪资锚」基于表单推测。",
        h("div", { style: { marginTop: 6 } }, h(Btn, { kind: "accent", disabled: goal.running, onClick: run }, goal.running ? "刷新中…" : "基于核心简历刷新策略卡"))) : null,
      h("div", { className: "jl-plan" }, "🎯 定位：", h("b", null, card.positioning), "\n🔑 搜索关键词：", (card.keywords || []).join("、"), "\n📍 城市：", (card.cities || []).join("、"), "｜💰 ", card.salaryAnchor || "",
        "\n\n📋 投递策略：\n" + (card.strategy || []).map(x => "· " + x).join("\n"), "\n⚠ 简历风险：\n" + (card.resumeRisks || []).map(x => "· " + x).join("\n"), card.basedOnResume ? "" : "\n（以上风险基于表单推测，简历定稿后建议刷新）"),
      h(Meta, null, "关键词已自动填入采集配置（可在 ⚙ 策略面板改）。想深聊定位？"),
    h("div", { style: { display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" } },
      h(Btn, { kind: "accent", onClick: next }, "下一步 →"),
      h(Btn, { onClick: regen }, "↻ 重新生成（改输入）"),
      h(Btn, { onClick: async () => { const r = await post("/api/dsh-launch", { task: "goal", context: "定位：" + card.positioning }); if (r.ok) window.open(r.url, "_blank"); } }, "和管家深聊定位")));
  }
  return h("div", null,
    h("div", { className: "jl-sec" }, "② 求职目标与定位"),
    h("div", { className: "jl-plan" }, "回答 4 个问题，AI 结合你的简历生成「求职策略卡」，并自动配置采集关键词。"),
    h("label", { style: fL }, "目标岗位（必填，如：AI产品经理/HR数字化方向）", h("input", { disabled: goal.running, className: "jl-input", style: { width: "100%" }, value: form.positions, onChange: set("positions") })),
    h("label", { style: fL }, "期望城市（如：广州、深圳）", h("input", { disabled: goal.running, className: "jl-input", style: { width: "100%" }, value: form.cities, onChange: set("cities") })),
    h("label", { style: fL }, "期望薪资（如：18-28K）", h("input", { disabled: goal.running, className: "jl-input", style: { width: "100%" }, value: form.salary, onChange: set("salary") })),
    h("label", { style: fL }, "最想强调的方向/优势", h("textarea", { disabled: goal.running, className: "jl-input", style: { width: "100%", minHeight: 54 }, value: form.highlights, onChange: set("highlights") })),
    goal.running ? h("div", { className: "jl-taskbar" }, "⏳ AI 正在生成你的求职策略卡（约 1 分钟）…", h(LogView, { lines: goal.logs || [], max: 140 })) : null,
    h("div", { style: { display: "flex", gap: 8, alignItems: "center", marginTop: 10 } },
      h(Btn, { kind: "accent", disabled: goal.running, onClick: run }, goal.running ? "生成中…" : "生成我的求职策略卡"),
      goal.error ? h(Meta, null, "❌ " + goal.error) : null));
}
const fL = { display: "flex", flexDirection: "column", gap: 3, fontSize: 12, margin: "8px 0" };

function WzCollect({ ob, done }) {
  const collect = useTask("collect");
  const cdp = useJson("/api/cdp-status");
  const cfg = useJson("/api/config");
  const st = useJson("/api/strategy");
  const [showCfg, setShowCfg] = React.useState(false);
  React.useEffect(() => {
    const refresh = () => { cfg.reload(); st.reload(); };
    window.addEventListener("joblai-strategy-saved", refresh);
    return () => window.removeEventListener("joblai-strategy-saved", refresh);
  }, []);
  const s = st.data?.strategy;
  const kwN = (cfg.data?.keywords || []).length, cityN = (cfg.data?.cities || []).length;
  const est = s ? (s.max_per_city * Math.min(cityN, 3) * Math.min(kwN, 3)) : 0;
  return h("div", null,
    h("div", { className: "jl-sec" }, "④ 试抓取与匹配"),
    h("div", { className: "jl-plan" }, "抓第一批 JD（自动补全真实薪资+JD全文+AI匹配打分）。需要你的 Chrome 已开远程调试并登录 Boss 直聘。"),
    h("div", { style: { margin: "8px 0", display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" } },
      h(Chip, { accent: true }, "Chrome CDP " + (cdp.loading ? "?" : cdp.data?.ok ? "✅" : "❌ 未连接")),
      cfg.data ? h(Meta, null, `${(cfg.data.keywords || []).join("、")} × ${(cfg.data.cities || []).join("、")}${s ? " · 上限" + s.max_per_city + "/城 · 预计约 " + est + " 条（补全+匹配约 " + Math.max(2, Math.ceil(est * 3.5 / 60)) + " 分钟）" : ""}`) : null),
    // 策略配置（默认收起）
    h("div", { style: { border: "1px solid rgba(255,255,255,.1)", borderRadius: 9, margin: "8px 0" } },
      h("button", { className: "jl-tab", style: { width: "100%", textAlign: "left" }, disabled: collect.running, onClick: () => setShowCfg(!showCfg) },
        (showCfg ? "▾" : "▸") + " ⚙ 抓取策略" + (collect.running ? "（抓取中锁定）" : "（关键词/城市/上限/排除词，点此" + (showCfg ? "收起" : "展开修改") + "）")),
      showCfg && !collect.running ? h("div", { style: { padding: "4px 10px 10px" }, key: String(st.data?.strategy?.keywords) }, h(StrategyPane)) : null),
    h("div", { style: { display: "flex", gap: 8, marginTop: 8 } },
      h(Btn, { kind: "accent", disabled: collect.running || !cdp.data?.ok, onClick: () => collect.start() }, collect.running ? "抓取中…" : "🚀 抓一轮试试"),
      ob.steps[4].done || collect.result ? h(Btn, { kind: "accent", onClick: done }, "完成，开始使用 →") : null),
    collect.running && collect.logs ? (() => {
      const pl = collect.logs.slice().reverse().find(l => /\(\d+\/\d+\)/.test(l));
      return pl ? h("div", { style: { margin: "4px 0" } }, h(Chip, { accent: true }, pl.slice(0, 60))) : null;
    })() : null,
    (collect.running || collect.result || collect.error) && collect.logs ? h(LogView, { lines: collect.logs, max: 220 }) : null);
}
