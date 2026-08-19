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
