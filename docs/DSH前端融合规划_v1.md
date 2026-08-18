# JobLai × DSH 前端融合规划 v1

> 2026-08-18 ｜ 基于对 @deepseek-ai/dsh@0.1.0-rc.6 源码侦察
> 目标：把简历管理 / JD 列表 / 打招呼 / 面试管理四块界面融入 DSH Web UI，成为原生体验

## 一、侦察结论（决定了路线）

| 事实 | 影响 |
|---|---|
| DSH Web UI 全部由 `dsh-client-ui-*` 包构成，每个区域是一个 cordis 插件，通过 **slot 注册机制**（`register({name}, Component)`）贡献 React 组件 | 架构上完全支持新界面（侧栏入口、会话面板、独立页面） |
| 浏览器插件加载链：`cordis.patch.yml` 的 roster 条目 → Node 侧扫描包的 `exports["./client"]` → 构建产物进 boot graph → `/plugins` 下发 → 浏览器执行注册 | 做 JobLai UI 插件 = 做一个 npm 包（React + slot 注册 + 构建出 client bundle） |
| **没有官方第三方 UI 插件机制**：roster 写死在 `dsh-web-app/cordis.patch.yml`（node_modules 内）；skill/preset 有用户目录，UI 插件没有；settings 面明确拒绝第三方 namespace | 注入需 patch（短期）或等官方机制（提 issue/PR）——可持续性是核心风险 |
| UI 基建可复用：`dsh-client-ui-primitives`（组件）、`dsh-client-ui-theme`、`dsh-client-ui-slots`（注册协议） | JobLai 界面可直接用 DSH 的设计语言，视觉天然一致 |
| 前端需构建产物（vite build 出 dist，无源码直serve）；HMR watcher 支持开发热更 | 需要一条轻量构建链 |

## 二、三阶段路线

### 阶段 P0：可行性 PoC（0.5-1 天）——先花半天验证，再投入

**目的**：验证「外部 UI 插件包注入 roster」这条链真的 work（这是整个方案的唯一硬风险）。

1. 建 `apps/dsh-ui/` 最小包：React 组件（一个 "Hello JobLai" 面板 + fetch 8601 /api/stats 渲染计数），`exports["./client"]` 指向构建产物，vite 打包
2. patch `npx缓存/@deepseek-ai/dsh-web-app/cordis.patch.yml`：roster 加一行 `joblai-ui`
3. 重启 DSH web → 侧栏/会话区出现 JobLai 面板 = ✅ 通过

**判定**：
- 通过 → 走 P1/P2（patch 脚本化，随 DSH 升级自动重打）
- 不通过（校验拒绝外部包）→ 降级方案（见四）

### 阶段 P1：四界面移植（2-3 天）

把 8601 的四块功能做成 DSH UI 插件的四个页面，复用 DSH 组件与主题：

```
apps/dsh-ui/
├── src/
│   ├── index.tsx          # slot 注册入口（sidebar.main 挂「JobLai」入口）
│   ├── api.ts             # job-server 8601 REST 客户端（数据通路不变）
│   ├── pages/
│   │   ├── Jobs.tsx       # JD 列表（筛选/收藏/状态/采集触发+进度）
│   │   ├── Greetings.tsx  # 文案列表 + 发送确认（保留人工确认红线）
│   │   ├── Interviews.tsx # 面试记录/方案/复盘
│   │   └── Resumes.tsx    # 简历档案 + 访谈生成向导
│   └── components/        # 职位卡片/任务进度条等
└── vite.config + 导出 ./client
```

要点：
- **数据层零改动**：页面仍调 job-server（8601）REST——脑手架构不动，UI 只是换壳
- 复用 `dsh-client-ui-primitives`/`theme`，视觉与 DSH 原生页面一致
- 采集/生成等异步任务的进度轮询逻辑照搬 8601 前端
- 发送确认、简历长表单这两块从「8601 保留项」转为插件页面（此后 8601 退居调试/降级用）

### 阶段 P2：可持续化与上游（并行推进）

- **patch 脚本化**：`scripts/install-dsh-ui.mjs`——检测 npx 缓存中 dsh-web-app 位置 → 备份原 patch → 注入 roster 行 → 幂等可重跑（DSH 升级后重跑一次）
- **向 deepseek-harness 提 issue/PR**：请求官方第三方 Web 插件机制（建议形态：`~/.dsh/web-plugins/` 目录或 CLI `dsh plugin add`）——附上 JobLai 作为用例。官方机制落地后 patch 退役
- README 增加「深度集成（DSH 原生 UI）」章节

## 三、技术要点与坑

1. **slot 注册协议**：先读 `dsh-client-ui-jobs`（功能最接近，任务列表）源码作为模板，复刻其 register 结构
2. **包解析**：roster 按包名解析——外部包需可被 require（npx 缓存 node_modules 里放链接，或 file: 协议），PoC 验证这一点
3. **rc 阶段 breaking**：锁定 0.1.0-rc.6，升级时跑 UI 冒烟（四页面+一轮采集）
4. **CORS**：插件页面从 3080 发起 8601 fetch——job-server 需加 `Access-Control-Allow-Origin: http://127.0.0.1:3080`（P0 顺手做）
5. 8601 不删除：作为降级界面与调试入口长期保留

## 四、降级方案（若 P0 失败）

- **B1 皮肤化**：8601 前端重做成 DSH 同款设计语言（同字体/配色/布局密度），浏览器并排摆放，视觉一体
- **B2 油猴注入**：userscript 在 DSH 页面注入侧栏链接/iframe 面板（个人可用，不作为开源产品主路径）
- **B3 推动上游**：全力走 issue/PR，等官方机制后回到 P1

## 五、里程碑与验收

| 阶段 | 工作量 | 验收 |
|---|---|---|
| P0 PoC | 0.5-1 天 | DSH 界面出现 JobLai 面板（真实数据） |
| P1 四界面 | 2-3 天 | DSH 内完成「采集→收藏→匹配→文案→发送确认→面试」全流程，无需打开 8601 |
| P2 持续化 | 1 天 + 上游跟进 | install 脚本幂等；issue 已提 |
