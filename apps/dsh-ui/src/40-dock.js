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
