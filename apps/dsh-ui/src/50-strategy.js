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
  const load = React.useCallback(async () => {
    setState({ loading: true });
    try { const r = await api("/api/strategy"); setState({ data: r.strategy }); }
    catch (e) { setState({ error: String(e.message || e) }); }
  }, []);
  React.useEffect(() => { load(); }, [load]);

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
