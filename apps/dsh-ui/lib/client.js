/**
 * JobLai DSH UI 插件 — client bundle（手写 CJS factory 格式，协议同 dsh-client-ui-jobs）
 * 挂载点：conversation.session.header.actions（会话头操作区）
 * PoC v0.1：JobLai 入口按钮 + 面板（真实拉取 job-server 8601 数据 + 四功能页签占位）
 */
window.__ModuleLoader__.load({
	id: "@joblai/dsh-ui",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		const React = require("react");

		const JOBLAI_BASE = "http://127.0.0.1:8601";
		const e = React.createElement;

		async function api(path, opts) {
			const r = await fetch(JOBLAI_BASE + path, opts);
			if (!r.ok) throw new Error("HTTP " + r.status);
			return r.json();
		}

		function useJson(path, deps) {
			const [state, setState] = React.useState({ loading: true });
			React.useEffect(() => {
				let dead = false;
				setState({ loading: true });
				api(path).then(v => { if (!dead) setState({ data: v }); })
					.catch(err => { if (!dead) setState({ error: String(err.message || err) }); });
				return () => { dead = true; };
			}, deps || []);
			return state;
		}

		/* ── 面板页签 ── */
		const TABS = [
			{ key: "jobs", label: "职位" },
			{ key: "greet", label: "打招呼" },
			{ key: "interview", label: "面试" },
			{ key: "resume", label: "简历" },
		];

		function JobsPane() {
			const st = useJson("/api/stats");
			const list = useJson("/api/jobs?page_size=8&sort=newest&min_score=4");
			if (st.loading) return e("div", null, "加载中…");
			if (st.error) return e("div", { style: { color: "var(--dsw-alias-label-danger, #c33)" } },
				"JobLai 服务不可达（" + st.error + "）——请启动 start.bat");
			const s = st.data;
			return e("div", null,
				e("div", { style: { display: "flex", gap: 8, marginBottom: 8, flexWrap: "wrap" } },
					e("span", { className: "jl-chip jl-chip-accent" }, "全部 " + s.total),
					s.todayNew ? e("span", { className: "jl-chip jl-chip-accent" }, "今日新增 +" + s.todayNew) : null,
					(s.byStatus || []).slice(0, 4).map(x => e("span", { key: x.status, className: "jl-chip" }, x.status + " " + x.n))),
				list.loading ? e("div", null, "职位加载中…") : e("div", { className: "jl-list" },
					(list.data.items || []).map(j => e("div", { key: j.id, className: "jl-row" },
						e("a", { href: j.url, target: "_blank", rel: "noopener", className: "jl-link" },
							"[" + j.score + (j.llm_score ? "/" + j.llm_score : "") + "] " + j.title),
						e("span", { className: "jl-meta" }, (j.company || "").slice(0, 14) + " · " + (j.salary || "") + " · " + (j.city || ""))))),
				e("div", { style: { marginTop: 8, fontSize: 11, opacity: 0.7 } },
					"完整管理：", e("a", { href: JOBLAI_BASE, target: "_blank", className: "jl-link" }, "JobLai Web（8601）")));
		}

		function GreetPane() {
			const g = useJson("/api/greetings");
			if (g.loading) return e("div", null, "加载中…");
			const gs = (g.data || []).slice(0, 5);
			return e("div", null, gs.length ? gs.map(x => e("div", { key: x.id, className: "jl-card" },
				e("div", { className: "jl-meta" }, (x.company || "") + " · " + (x.title || "").slice(0, 20)),
				e("div", null, (x.message || "").slice(0, 90) + "…")))
				: e("div", { style: { opacity: 0.7 } }, "暂无文案草稿——对管家说「生成文案」或在 Web UI 生成"));
		}

		function InterviewPane() {
			const iv = useJson("/api/interviews");
			if (iv.loading) return e("div", null, "加载中…");
			const items = (iv.data || []).slice(0, 6);
			return e("div", null, items.length ? items.map(x => e("div", { key: x.id, className: "jl-card" },
				e("div", null, "#" + x.id + " " + (x.company || "") + " · " + (x.title || "").slice(0, 18)),
				e("div", { className: "jl-meta" }, (x.round || "") + " · " + (x.analysis ? "方案✓" : "待生成"))))
				: e("div", { style: { opacity: 0.7 } }, "暂无面试记录——对管家说「XX约我面试，帮我准备」"));
		}

		function ResumePane() {
			const r = useJson("/api/resumes");
			if (r.loading) return e("div", null, "加载中…");
			const rs = r.data || [];
			return e("div", null, rs.length ? rs.map(x => e("div", { key: x.id, className: "jl-card" },
				(x.is_core ? "⭐ " : "") + x.name, e("span", { className: "jl-meta" }, " " + (x.category || ""))))
				: e("div", { style: { opacity: 0.7 } }, "暂无简历档案"));
		}

		/* ── 入口按钮 + 弹层面板 ── */
		function JobLaiAction(props) {
			const [open, setOpen] = React.useState(false);
			const [tab, setTab] = React.useState("jobs");
			React.useEffect(() => {
				if (!open) return;
				const close = (ev) => { if (!ev.target.closest || !ev.target.closest(".joblai-root")) setOpen(false); };
				document.addEventListener("mousedown", close);
				return () => document.removeEventListener("mousedown", close);
			}, [open]);
			const style = document.getElementById("joblai-ui-style");
			if (!style) {
				const el = document.createElement("style");
				el.id = "joblai-ui-style";
				el.textContent = `
.jl-panel{position:fixed;top:52px;right:16px;width:430px;max-height:72vh;overflow:auto;z-index:9999;
  border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));border-radius:12px;padding:14px 16px;
  background:var(--dsw-specific-menu,#1e1e22);box-shadow:0 12px 36px rgba(0,0,0,.4);
  color:var(--dsw-alias-label-primary,#eee);font-size:13px}
.jl-chip{display:inline-block;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));
  border-radius:6px;padding:1px 8px;font-size:11.5px;opacity:.9}
.jl-chip-accent{border-color:#b4552f66;color:#e08a63}
.jl-row{display:flex;justify-content:space-between;gap:10px;padding:4px 0;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.07))}
.jl-link{color:#e08a63;text-decoration:none}
.jl-meta{color:var(--dsw-alias-label-tertiary,#999);font-size:11px}
.jl-card{border:1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.07));border-radius:8px;padding:6px 10px;margin:6px 0}
.jl-tabbtn{background:none;border:none;color:var(--dsw-alias-label-tertiary,#999);cursor:pointer;font-size:12.5px;padding:4px 10px;border-radius:6px}
.jl-tabbtn.on{color:var(--dsw-alias-label-primary,#eee);background:var(--dsw-alias-surface-l2,rgba(255,255,255,.08))}`;
				document.head.appendChild(el);
			}
			return e("div", { className: "joblai-root", style: { display: "inline-flex" } },
				e("button", {
					className: "jl-tabbtn", onClick: () => setOpen(!open),
					title: "JobLai 求职伴侣",
				}, "💼 JobLai"),
				open ? e("div", { className: "jl-panel" },
					e("div", { style: { display: "flex", gap: 4, marginBottom: 10, borderBottom: "1px solid var(--dsw-alias-border-l1,rgba(255,255,255,.07))", paddingBottom: 8 } },
						TABS.map(t => e("button", {
							key: t.key, className: "jl-tabbtn" + (tab === t.key ? " on" : ""),
							onClick: () => setTab(t.key),
						}, t.label))),
					tab === "jobs" ? e(JobsPane) : tab === "greet" ? e(GreetPane)
						: tab === "interview" ? e(InterviewPane) : e(ResumePane)) : null);
		}

		const inject = ["slots"];
		function apply(ctx) {
			ctx.slots.inject("conversation.session.header.actions", () =>
				ctx.slots.register({
					name: "conversation.session.header.actions",
					id: "joblai-entry",
					order: 90,
				}, JobLaiAction));
		}
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
