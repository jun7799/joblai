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
