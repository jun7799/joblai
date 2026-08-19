# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目概述

JobLai（求职伴侣）：本地优先的 AI 求职助手，开源在 https://github.com/jun7799/joblai 。核心理念是**脑手分离**——「手」（job-server，确定性脚本：采集/发送/存储）不依赖「脑」（DeepSeek Harness 里的 LLM：匹配打分/文案/面试复盘）；DSH 挂掉时采集功能照常工作。

## 常用命令

```bash
# 启动服务（Node 22 必须，--experimental-sqlite 必须）
node --experimental-sqlite apps/job-server/src/index.js    # http://127.0.0.1:8601

# 构建 DSH dock 插件（改 apps/dsh-ui/src/ 后必跑；含语法门禁，失败不写产物）
node apps/dsh-ui/scripts/build.mjs    # 构建并自动部署到 ~/.dsh/profiles/web/node_modules/@joblai/dsh-ui

# 注入 DSH 插件名单（DSH 升级后重跑；--restore 还原）
node scripts/install-dsh-ui.mjs

# 数据库检查（node:sqlite，绕过服务直接查）
node --experimental-sqlite -e "const {DatabaseSync}=require('node:sqlite'); ..."

# DSH 重启（改 preset 人设后需要）：杀掉 dsh web 进程再起
# Windows 计划任务注册（管理员）：scripts/register-schedule.bat
```

**Node 路径坑**：本机 nvm 的 node22 在 `D:\Users\44162\AppData\Local\nvm\v22.20.0\node.exe`；当前 shell 的 PATH 常被截断，git 在 `/d/Program Files/Git/cmd/git.exe`、gh 在 `/c/Program Files/GitHub CLI/gh.exe`（gh 需 git 在 PATH 前缀才能识别仓库）。PowerShell 下给 gh 配 PATH：`$env:PATH = "D:\Program Files\Git\cmd;$env:PATH"`。

## 三大件与数据流

```
job-web (8601)          DSH Web UI (3080)
  原生JS 六tab            @joblai/dsh-ui 插件（slot 注入 dock 侧栏）
     │ REST                  + joblai skill（~/.agents/skills，对话驱动）
     ▼                      + 求职管家 preset（~/.dsh/.agent-presets/joblai/）
job-server（手·零npm依赖）
  ├─ jobs/  业务模块（collect→enrich→match 一条龙；greet-draft→greet-send）
  ├─ dsh/   DshClient（RPC：session.create/prompt/history；会话统一归 JobLai 工作区）
  ├─ store.js  node:sqlite 五表（jobs/greetings/interviews/resumes/funnel_events）
  └─ 内置 cdp-proxy → 用户 Chrome（Boss 登录态）
config.json  运行时配置（向导/策略写入，不入库）
data/  joblai.db + resumes/（工作目录）
```

## 关键架构决策（改代码前必读）

1. **采集三连一条龙**：collect.mjs 收尾自动调 enrich（列表页薪资被 Boss 安全字体加密→详情页取真值+JD 全文）再自动调 match（LLM 百分制打分）。单按钮跑完，`stats._newIds` 传本批新岗 id 给 match，防历史无 JD 岗混入。
2. **匹配只评有 JD 的岗**（`jd_detail != ''`），分批 15 个/批循环到清空。llm_score 为 0-100 可带小数；排序「时间天粒度 DESC → AI 分 DESC」。
3. **打招呼双模式**（Boss 2026-08 改版）：「立即沟通」=详情页弹 startchat-dialog；「继续沟通」=跳转 chat 页旧选择器。发送后回写 jobs 状态+greetings 标记，已发送置灰三层防重（UI 禁选/草稿态校验/后端过滤）。
4. **DSH 会话归属**：`getDsh(config)` 工厂（onboarding.mjs）确保工作区存在并让所有 LLM 会话（策略卡/匹配/文案/面试/桥）带 workspaceId 归入「💼 JobLai 求职」工作区。
5. **向导检测驱动**：步骤完成靠检测产物（核心简历存在？策略卡生成？）非按钮点击；状态读磁盘优先（`readConfig()`）——saveOnboarding 系列只写盘，内存 config 会滞后。策略卡带 `basedOnResume` 标记，简历就位后提示一键刷新。
6. **简历：LLM 管内容、代码管排版**——dsh.ask 生成 md，`resume-template.mjs`（本地渲染器，Claude 风 A4 打印模板）出 html。GLM 长 HTML 输出会 `<pre>` 偷懒，不要尝试让 LLM 排版。

## DSH 集成（改 apps/dsh-ui/ 时）

- **构建协议**：src/ 按文件名序 concat 成单 factory bundle（`window.__ModuleLoader__.load` 格式，react 运行时 require 不打包）。改完必须 `node apps/dsh-ui/scripts/build.mjs`——内含语法门禁（new Function 校验，失败中止不覆盖部署）。
- **组件签名铁律**：React 函数组件必须 `(props)` + `props.children` 解构。**禁止 `(props, ...kids)` rest 签名**——React 只传一个参数，rest 收到空对象进 children 产生 `{}` 空对象，React #31 静默吞掉整棵组件树（本项目踩过两次的 P1 血泪坑）。
- **dock 挤压式布局**：展开时 body 动态 `padding-right` 与 width 实时同步（DSH 聊天区让位），收起复位——改 dock 宽度逻辑时保持该 effect 同步。
- **DSH 响应解析**：`assistant/message` 事件正文在 `data.message.content[]`（两层！），必须 `.filter(b=>b.type==='text')` 排除 reasoning 块，否则思考过程混进结果。
- **preset 的 agent.cordis.yml 是 YAML**：persona text 块结尾必须干净回到顶格 `- id:`（块尾杂散空格行会导致 mount 报 bad indentation，踩过两次）。
- 改 skill（`skills/joblai/`）后同步部署副本 `~/.agents/skills/joblai/`（cli.mjs 是 .mjs，ESM，无 require）。

## 状态与任务框架

- api.js 的 `startTask(state, label, fn)`：单例锁异步任务（collect/enrich/match/draft/send/goal 共 6 个 state）。前端 useTask hook 轮询 status——**注意闭包快照陷阱**：组件里拿到的 task 对象是渲染时快照，`task.running` 永远不更新，轮询完成判定必须 fetch 服务器 status。
- 前端刷新链：父组件传 `refresh=ob.reload` 给子组件（不能传 data 快照再调 reload——undefined 被静默吞掉）。
- 任务日志 `(x/N)` 进度格式由 enrich/match 的 onLog 输出，前端 LogView 智能跟随（底部自动滚、上翻让位）。

## node:sqlite 坑（反复踩）

- **严格参数模式**：语句收到多余键直接报 `Unknown named parameter`——count 语句只传筛选键，不传 limit/offset/sort。
- 列不存在：`ALTER TABLE ... ADD COLUMN` 包 try-catch 幂等补列（llm_score/resumes.html_path 等增量列都这么加）。
- llm_score 列 INTEGER 声明但存小数（SQLite 弱类型放行），旧 1-5 分数已清理。

## Boss 直聘反爬要点

- 列表页薪资安全字体加密（"-K"/"71-1K" 都是乱码形态）→ 只信详情页 `parseSalaryMin()`；乱码薪资不覆盖已验证旧值（collect 的 UPDATE CASE WHEN）。
- 风控红线：采集 ≤2 次/天（定时任务内置 0-10 分钟随机延迟）、打招呼每日 20 上限+8-15s 随机间隔、发送前强制人工确认+对象关键词验证。
- 点「立即沟通」本身即建立会话——dryRun 彩排非零副作用，同岗位彩排一次即可。

## 配置字段（config.json）

strategy.mjs 的 `STRATEGY_FIELDS` 是白名单（类型/范围校验），三通道写入（8601 面板/dock ⚙/DSH 对话 strategy-set）共用 `POST /api/strategy`，落盘后同步内存 config。向导状态在 `config.onboarding`（workspace/goal/dshWorkspaceId/skipped）。
