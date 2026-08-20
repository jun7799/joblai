/**
 * JobLai DSH UI 插件 — 由 scripts/build.mjs 生成（勿手改，改 src/）
 * 组成：00-base.js + 10-api.js + 20-style.js + 30-pages.js + 40-dock.js + 50-strategy.js + 60-wizard.js
 */
window.__ModuleLoader__.load({
	id: "@joblai/dsh-ui",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		//#region src/00-base.js
		// 基础：React 绑定 + h helper + 语义小组件
		const React = require("react");
		const h = (type, props, ...kids) => React.createElement(type, props, ...kids.flat(9).filter(k => k != null && k !== false && k !== true));
		
		const Btn = ({ kind, children, ...p }) => h("button", { className: "jl-btn" + (kind ? " jl-btn-" + kind : ""), ...p }, children);
		const Chip = ({ accent, children, ...p }) => h("span", { className: "jl-chip" + (accent ? " jl-chip-accent" : ""), ...p }, children);
		const Empty = ({ children }) => h("div", { className: "jl-empty" }, children);
		const Spin = ({ label }) => h("div", { className: "jl-empty" }, "⟳ " + (label || "加载中…"));
		const Meta = ({ children }) => h("span", { className: "jl-meta" }, children);
		const Link = ({ href, children, ...p }) => h("a", { href, target: "_blank", rel: "noopener", className: "jl-link", ...p }, children);
		
		// 错误边界：页签渲染崩溃时显示错误而非拖垮整个 dock
		class ErrBoundary extends React.Component {
		  constructor(p) { super(p); this.state = { err: null }; }
		  static getDerivedStateFromError(err) { return { err }; }
		  componentDidCatch(err) { try { console.error("[JobLai]", err); } catch {} }
		  render() {
		    if (this.state.err) return h("div", { className: "jl-empty" }, "❌ 页面渲染出错：", String(this.state.err.message || this.state.err));
		    return this.props.children;
		  }
		}
		
		// 日志视图：全量显示、可滚动回看历史；智能跟随——用户在底部时自动滚到新内容，
		// 往上翻看历史时不抢滚动位置，滚回底部附近自动恢复跟随
		function LogView({ lines, max = 240 }) {
		  const ref = React.useRef(null);
		  const stick = React.useRef(true);
		  const onScroll = () => {
		    const el = ref.current;
		    if (!el) return;
		    stick.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 30;   // 是否贴近底部
		  };
		  React.useEffect(() => {
		    const el = ref.current;
		    if (el && stick.current) el.scrollTop = el.scrollHeight;
		  }, [lines]);
		  return h("div", {
		    ref, className: "jl-log", onScroll,
		    style: { maxHeight: max, overflowY: "auto", minHeight: lines.length ? undefined : 0 },
		  }, (lines || []).join("\n"));
		}
		
		//#endregion
		
		//#region src/10-api.js
		// API 客户端 + hooks + 异步任务管理（8601）
		const JOBLAI_BASE = "http://127.0.0.1:8601";
		
		async function api(path, opts) {
		  const r = await fetch(JOBLAI_BASE + path, opts);
		  if (!r.ok) throw new Error("HTTP " + r.status);
		  return r.json();
		}
		const post = (path, body) => api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
		const patch = (path, body) => api(path, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
		
		function useJson(path) {
		  const [state, setState] = React.useState({ loading: true, path });
		  const [tick, setTick] = React.useState(0);
		  React.useEffect(() => {
		    let dead = false;
		    setState({ loading: true, path });
		    api(path).then(v => { if (!dead) setState({ data: v, path }); })
		      .catch(err => { if (!dead) setState({ error: String(err.message || err), path }); });
		    return () => { dead = true; };
		  }, [path, tick]);
		  return { ...state, reload: () => setTick(t => t + 1) };
		}
		
		/* ── 异步任务（collect/enrich/match/draft）模块级单例，多页共享 ── */
		const TASKS = { collect: "/api/collect", enrich: "/api/enrich", match: "/api/match", draft: "/api/greet-draft", goal: "/api/goal-advisor", send: "/api/greet-send" };
		const taskState = {};   // key → {running, logs, result, error, listeners:Set}
		function emit(k) { (taskState[k].listeners || []).forEach(fn => fn()); }
		function startTask(key, body) {
		  let st = taskState[key];
		  if (!st) st = taskState[key] = { listeners: new Set() };
		  if (st.running) return;
		  st.running = true; st.logs = []; st.error = null; st.result = null;
		  emit(key);
		  post(TASKS[key], body || {}).then(() => {
		    const timer = setInterval(async () => {
		      try {
		        const s = await api(TASKS[key] + "/status");
		        st.logs = (s.logs || []).map(l => "[" + l.step + "] " + l.msg);
		        if (!s.running) {
		          clearInterval(timer);
		          st.running = false; st.result = s.lastResult; st.error = s.error || null;
		          emit(key);
		        } else emit(key);
		      } catch (e) { /* 抖动忽略 */ }
		    }, 2000);
		  }).catch(e => { st.running = false; st.error = String(e.message || e); emit(key); });
		}
		function useTask(key) {
		  const [, force] = React.useState(0);
		  React.useEffect(() => {
		    if (!taskState[key]) taskState[key] = { listeners: new Set() };
		    const fn = () => force(x => x + 1);
		    taskState[key].listeners.add(fn);
		    return () => taskState[key].listeners.delete(fn);
		  }, [key]);
		  return { ...(taskState[key] || {}), start: (body) => startTask(key, body) };
		}
		const summarize = {
		  collect: r => r ? `新增 ${r.new}，更新 ${r.updated}，补全 ${r.enriched ?? 0}` : "",
		  enrich: r => r ? `检查 ${r.checked}，修复 ${r.fixed}` : "",
		  match: r => r ? `匹配 ${r.matched} 个（${r.model}）` : "",
		  draft: r => r ? `生成 ${r.saved} 条文案` : "",
		  goal: r => r ? "策略卡已生成" : "",
		  send: r => r ? (r.dryRun ? `彩排完成：链路正常 ${r.ok} 条` : `发送成功 ${r.ok}，跳过 ${r.skip}`) : "",
		};
		
		//#endregion
		
		//#region src/20-style.js
		// 样式：DSH 变量锚定 + dock/面板/表格全套
		(function injectStyle() {
		  if (document.getElementById("joblai-ui-style")) return;
		  const el = document.createElement("style");
		  el.id = "joblai-ui-style";
		  el.textContent = `
		/* ── 右侧 dock ── */
		.jl-dock{position:fixed;top:0;right:0;bottom:0;z-index:9500;display:flex;flex-direction:column;
		  background:var(--dsw-specific-menu,#17171b);border-left:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));
		  box-shadow:-8px 0 28px rgba(0,0,0,.35);color:var(--dsw-alias-label-primary,#e8e8ea);font-size:13px}
		.jl-dock-resize{position:absolute;left:0;top:0;bottom:0;width:6px;cursor:col-resize;z-index:2}
		.jl-dock-resize:hover,.jl-dock-resize.on{background:rgba(180,85,47,.5)}
		.jl-dock-head{display:flex;align-items:center;gap:6px;padding:10px 12px 8px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.08))}
		.jl-dock-title{font-weight:700;letter-spacing:.04em;margin-right:auto}
		.jl-dock-body{flex:1;overflow-y:auto;min-height:0;padding:10px 12px 16px}
		/* 把手（收起态） */
		.jl-handle{position:fixed;right:0;top:42%;z-index:9500;writing-mode:vertical-rl;letter-spacing:.2em;
		  padding:12px 5px;border-radius:8px 0 0 8px;cursor:pointer;font-size:12px;font-weight:600;
		  background:#b4552f;color:#fff;box-shadow:-4px 0 14px rgba(0,0,0,.35)}
		.jl-handle:hover{background:#c96a44}
		.jl-cdp-fix{cursor:pointer;color:var(--accent,#e08a63);font-size:11px;text-decoration:underline}
		/* ── 页签 ── */
		.jl-tabs{display:flex;gap:2px;padding:0 12px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.08))}
		.jl-tab{background:none;border:none;cursor:pointer;font-size:12.5px;padding:8px 12px;color:var(--dsw-alias-label-tertiary,#999);border-bottom:2px solid transparent}
		.jl-tab:hover{color:var(--dsw-alias-label-secondary,#ccc)}
		.jl-tab.on{color:var(--dsw-alias-label-primary,#eee);border-bottom-color:#e08a63}
		/* ── 通用 ── */
		.jl-btn{background:none;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));border-radius:7px;
		  color:var(--dsw-alias-label-secondary,#ccc);cursor:pointer;font-size:12px;padding:4px 10px}
		.jl-btn:hover:not(:disabled){border-color:#b4552f;color:#e08a63}
		.jl-btn:disabled{opacity:.45;cursor:default}
		.jl-btn-accent{background:#b4552f;border-color:#b4552f;color:#fff}
		.jl-btn-accent:hover:not(:disabled){background:#c96a44;color:#fff}
		.jl-chip{display:inline-block;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));border-radius:6px;
		  padding:1px 8px;font-size:11px;opacity:.92;white-space:nowrap}
		.jl-chip-accent{border-color:#b4552f66;color:#e08a63}
		.jl-meta{color:var(--dsw-alias-label-tertiary,#8a8a92);font-size:11px}
		.jl-link{color:#e08a63;text-decoration:none}
		.jl-link:hover{text-decoration:underline}
		.jl-empty{color:var(--dsw-alias-label-tertiary,#8a8a92);padding:14px 2px;font-size:12.5px}
		.jl-row{display:flex;align-items:baseline;gap:8px;padding:6px 0;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.06))}
		.jl-card{border:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.08));border-radius:9px;padding:8px 10px;margin:7px 0;line-height:1.6}
		.jl-fav{cursor:pointer;font-size:15px;color:#5a5a62;user-select:none}
		.jl-fav.on{color:#e08a63}
		.jl-score{display:inline-block;min-width:22px;text-align:center;font-weight:700;border-radius:5px;padding:0 4px;font-size:11.5px}
		.jl-s5{background:#1f5c3f;color:#fff}.jl-s4{background:#b4552f;color:#fff}.jl-s3{background:rgba(255,255,255,.12);color:#ccc}.jl-s2,.jl-s1{background:rgba(255,255,255,.07);color:#999}
		.jl-ai{color:#e08a63;font-size:11px;font-weight:600;font-family:Consolas,monospace}
		.jl-input,select.jl-sel{background:rgba(255,255,255,.05);border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));
		  border-radius:7px;color:var(--dsw-alias-label-primary,#eee);font-size:12px;padding:4px 8px;outline:none}
		.jl-input:focus{border-color:#b4552f88}
		select.jl-sel option{background:#1e1e24}
		.jl-taskbar{border:1px solid #b4552f44;border-radius:9px;padding:7px 10px;margin:8px 0;font-size:11.5px}
		.jl-log{font-family:Consolas,monospace;font-size:10.5px;color:var(--dsw-alias-label-tertiary,#8a8a92);
		  white-space:pre-wrap;margin-top:5px;line-height:1.55}
		.jl-status{border:none;background:transparent;color:var(--dsw-alias-label-secondary,#bbb);cursor:pointer;font-size:11.5px;padding:0}
		.jl-status option{background:#1e1e24}
		.jl-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
		.jl-sec{font-weight:600;margin:10px 0 4px;font-size:12.5px;color:var(--dsw-alias-label-secondary,#ccc)}
		.jl-plan{background:rgba(255,255,255,.035);border-radius:8px;padding:8px 10px;margin:6px 0;font-size:12.5px;line-height:1.7;white-space:pre-wrap}
		.jl-q{margin:8px 0;padding:7px 10px;border-left:2px solid #b4552f66;border-radius:0 8px 8px 0;background:rgba(255,255,255,.03)}
		.jl-pager{display:flex;gap:8px;align-items:center;justify-content:center;padding:10px 0}
		.jl-dock ::-webkit-scrollbar{width:8px}
		.jl-dock ::-webkit-scrollbar-thumb{background:rgba(255,255,255,.12);border-radius:4px}
		`;
		  document.head.appendChild(el);
		})();
		
		//#endregion
		
		//#region src/30-pages.js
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
		
		//#endregion
		
		//#region src/40-dock.js
		// 右侧 Dock：resize / 隐藏把手 / popout 全屏 + 插件注册
		const TABS = [
		  { key: "jobs", label: "职位" },
		  { key: "greet", label: "打招呼" },
		  { key: "interview", label: "面试" },
		  { key: "resume", label: "简历" },
		];
		const LS = { width: "jl.width", open: "jl.open", tab: "jl.tab" };
		const ls = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
		
		function JobLaiEntry() {
		  const [open, setOpen] = React.useState(ls(LS.open, "0") === "1");
		  const [tab, setTab] = React.useState(ls(LS.tab, "jobs"));
		  const [width, setWidth] = React.useState(Number(ls(LS.width, "420")) || 420);
		  const [dragging, setDragging] = React.useState(false);
		  const [showSettings, setShowSettings] = React.useState(false);
		  const [wizard, setWizard] = React.useState(null);   // null=未判定 true=向导中 false=完成/跳过
		  const ob = useJson("/api/onboarding");
		  React.useEffect(() => {
		    if (!ob.loading && !ob.error) setWizard(!ob.data.done && !ob.data.skipped);
		  }, [ob.loading, ob.data?.done, ob.data?.skipped]);
		
		  React.useEffect(() => { try { localStorage.setItem(LS.open, open ? "1" : "0"); } catch {} }, [open]);
		  React.useEffect(() => { try { localStorage.setItem(LS.tab, tab); } catch {} }, [tab]);
		
		  // dock 与 DSH 布局联动：展开时 DSH 应用区整体右收（body 动态 padding），拖动实时同步；
		  // 同 DOM 前提下的"挤压式"侧栏——聊天区不再被覆盖
		  React.useEffect(() => {
		    document.body.style.paddingRight = open ? width + "px" : "";
		    document.body.style.transition = "padding-right .15s ease";
		    return () => { document.body.style.paddingRight = ""; };
		  }, [open, width]);
		
		  const startDrag = down => {
		    down.preventDefault();
		    setDragging(true);
		    const move = ev => { setWidth(Math.max(320, Math.min(760, window.innerWidth - ev.clientX))); };
		    const up = () => {
		      setDragging(false);
		      try { localStorage.setItem(LS.width, String(Math.max(320, Math.min(760, window.innerWidth - ev.clientX)))); } catch {}
		      document.removeEventListener("mousemove", move);
		      document.removeEventListener("mouseup", up);
		    };
		    document.addEventListener("mousemove", move);
		    document.addEventListener("mouseup", up);
		  };
		
		  const popout = () => window.open(JOBLAI_BASE, "_blank", "width=1200,height=850");
		
		  if (!open) return h("div", { className: "jl-handle", onClick: () => setOpen(true), title: "展开 JobLai" }, "JobLai");
		
		  return h("div", { className: "jl-dock", style: { width: width + "px" } },
		    h("div", { className: "jl-dock-resize" + (dragging ? " on" : ""), onMouseDown: startDrag, title: "拖拽调整宽度" }),
		    h("div", { className: "jl-dock-head" },
		      h("span", { className: "jl-dock-title" }, "💼 JobLai"),
		      h("button", { className: "jl-btn" + (showSettings ? " jl-btn-accent" : ""), onClick: () => setShowSettings(!showSettings), title: "抓取与匹配策略" }, "⚙"),
		      h("button", { className: "jl-btn", onClick: popout, title: "独立窗口打开完整版" }, "⤢"),
		      h("button", { className: "jl-btn", onClick: () => setOpen(false), title: "收起" }, "»")),
		    showSettings
		      ? h("div", { className: "jl-dock-body" }, h(ErrBoundary, null, h(StrategyPane)))
		      : wizard === true
		      ? h("div", { className: "jl-dock-body" }, h(ErrBoundary, null, h(WizardPane, { onDone: () => { ob.reload(); setWizard(false); } })))
		      : h("div", { style: { display: "flex", flexDirection: "column", flex: 1, minHeight: 0 } },
		          h("div", { className: "jl-tabs" },
		            TABS.map(t => h("button", {
		              key: t.key, className: "jl-tab" + (tab === t.key ? " on" : ""), onClick: () => setTab(t.key),
		            }, t.label))),
		          h("div", { className: "jl-dock-body" },
		            h(ErrBoundary, { key: tab },
		              tab === "jobs" ? h(JobsPane) : tab === "greet" ? h(GreetPane)
		                : tab === "interview" ? h(InterviewPane) : h(ResumePane)))));
		}
		
		const inject$ = ["slots"];
		function apply(ctx) {
		  ctx.slots.inject("conversation.session.header.actions", () =>
		    ctx.slots.register({
		      name: "conversation.session.header.actions",
		      id: "joblai-entry",
		      order: 90,
		    }, JobLaiEntry));
		}
		exports.apply = apply;
		exports.inject = inject$;
		
		//#endregion
		
		//#region src/50-strategy.js
		// 设置视图：策略配置（dock 头部 ⚙ 切换）
		const STRATEGY_DEFS = [
		  { key: 'keywords', label: '搜索关键词（逗号分隔）', type: 'csv' },
		  { key: 'cities', label: '城市（逗号分隔）', type: 'csv' },
		  { key: 'max_per_city', label: '每城市抓取上限（5-100）', type: 'int' },
		  { key: 'min_salary_k', label: '薪资下限 K（0=不过滤）', type: 'int' },
		  { key: 'exclude_keywords', label: '标题排除词（逗号分隔）', type: 'csv' },
		  { key: 'match_auto', label: '采集后自动 LLM 匹配', type: 'bool' },
		  { key: 'greet_daily_limit', label: '打招呼每日上限（1-50）', type: 'int' },
		];
		
		function StrategyPane() {
		  const [state, setState] = React.useState({ loading: true });
		  const [msg, setMsg] = React.useState("");
		  const ob = useJson("/api/onboarding");
		  const card = ob.data?.goal?.strategyCard;
		  const load = React.useCallback(async () => {
		    setState({ loading: true });
		    try { const r = await api("/api/strategy"); setState({ data: r.strategy }); }
		    catch (e) { setState({ error: String(e.message || e) }); }
		  }, []);
		  React.useEffect(() => { load(); }, [load]);
		
		  const regenCard = async () => {
		    const form = ob.data?.goal?.form || {};
		    const positions = prompt("目标岗位（必填）：", form.positions || "AI产品经理");
		    if (!positions) return;
		    const cities = prompt("期望城市：", form.cities || "广州、深圳") || "";
		    const salary = prompt("期望薪资：", form.salary || "") || "";
		    const highlights = prompt("想强调的方向：", form.highlights || "") || "";
		    const r = await post("/api/goal-advisor", { form: { positions, cities, salary, highlights } });
		    if (r.ok) { ob.reload(); }
		  };
		
		  if (state.loading) return h(Spin);
		  if (state.error) return h(Empty, null, "不可达：", state.error);
		  const s = state.data;
		
		  const save = async () => {
		    setMsg("保存中…");
		    const body = {};
		    for (const d of STRATEGY_DEFS) {
		      const el = document.getElementById("jlst-" + d.key);
		      if (!el) continue;
		      body[d.key] = d.type === "bool" ? el.checked : d.type === "int" ? Number(el.value) : el.value;
		    }
		    const r = await post("/api/strategy", body);
		    setMsg(r.ok ? "✅ 已保存并即时生效" : "❌ " + r.error);
		    if (r.ok) { try { window.dispatchEvent(new Event("joblai-strategy-saved")); } catch {} setTimeout(() => setMsg(""), 4000); }
		  };
		
		  return h("div", null,
		    // ── 求职策略卡（置顶）──
		    h("div", { className: "jl-sec" }, "🎯 求职策略卡"),
		    card ? h("div", { className: "jl-plan" },
		      h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "baseline" } },
		        h("b", null, card.positioning || ""),
		        h(Btn, { onClick: regenCard }, card.basedOnResume ? "↻ 重新生成" : "基于简历刷新")),
		      "\n🔑 ", (card.keywords || []).join("、"), " ｜💰 ", card.salaryAnchor || "", " ｜📍 ", (card.cities || []).join("、"),
		      card.basedOnResume ? "" : "\n⚠ 此卡生成时还没有核心简历",
		      (card.strategy || []).length ? "\n\n📋 投递策略：\n" + card.strategy.map(s => "· " + s).join("\n") : "",
		      (card.resumeRisks || []).length ? "\n\n⚠ 简历风险：\n" + card.resumeRisks.map(s => "· " + s).join("\n") : "") : h("div", { className: "jl-plan", style: { color: "var(--ink-3)" } },
		      "尚未生成策略卡。", h(Btn, { kind: "accent", onClick: regenCard, style: { marginLeft: 8 } }, "🎯 生成")),
		    h("div", { style: { height: 14 } }, ""),
		    // ── 采集策略表单 ──
		    h("div", { style: { display: "grid", gridTemplateColumns: "1fr", gap: 9 } },
		      STRATEGY_DEFS.map(d => {
		        const v = s[d.key];
		        return d.type === "bool"
		          ? h("label", { key: d.key, style: { display: "flex", gap: 6, alignItems: "center", fontSize: 12, cursor: "pointer" } },
		              h("input", { id: "jlst-" + d.key, type: "checkbox", defaultChecked: !!v }), d.label)
		          : h("label", { key: d.key, style: { display: "flex", flexDirection: "column", gap: 3, fontSize: 12 } },
		              h(Meta, null, d.label),
		              h("input", { id: "jlst-" + d.key, className: "jl-input", defaultValue: d.type === "csv" ? (v || []).join(", ") : String(v) }));
		      })),
		    h("div", { style: { display: "flex", gap: 8, alignItems: "center", marginTop: 12 } },
		      h(Btn, { kind: "accent", onClick: save }, "保存策略"),
		      h(Meta, null, msg || "也可在 DSH 对话里对管家说，例如「每城市抓 50 个」")));
		}
		
		//#endregion
		
		//#region src/60-wizard.js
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
		
		  const stepMeta = [[1, "工作目录"], [2, "求职目标"], [3, "上传简历"], [4, "试抓取"]];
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
		    h("div", { className: "jl-plan" }, "4 步完成初始化（约 10 分钟），之后每天只需要看简报、挑岗位、发招呼：\n1️⃣ 选择求职工作目录\n2️⃣ 和 AI 确定求职目标与策略（生成求职策略卡）\n3️⃣ 上传简历（Word/PDF/md，或让 AI 访谈生成）\n4️⃣ 抓第一批 JD 并自动匹配打分"),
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
		
		  if (ob.steps[3].done) return h("div", null, h("div", { className: "jl-sec" }, "③ 上传简历"), h("div", { className: "jl-plan" }, "✅ 已有核心简历。想优化它？在 DSH 对话里找管家继续协作。"), h(Btn, { onClick: next }, "下一步 →"));
		
		  return h("div", null,
		    h("div", { className: "jl-sec" }, "③ 上传简历（围绕你的定位）"),
		    mode === 0 ? h("div", null,
		      h("div", { className: "jl-card", style: { cursor: "pointer" }, onClick: () => setMode(1) }, "📄 ", h("b", null, "上传已有简历"), h("div", { className: "jl-meta" }, "Word / PDF / 旧版 md——上传解析预览后存档，再到 DSH 里让 AI 给优化意见")),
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
		
		//#endregion
		
		return module.exports;
	}
});
