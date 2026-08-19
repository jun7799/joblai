# JobLai · 求职伴侣

> 本地优先的 AI 求职助手：**采集 → 匹配打分 → 打招呼文案 → 一键发送 → 面试准备与复盘 → 漏斗分析**。
> 「手」（确定性脚本）+「脑」（[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 里的 LLM）分层架构，数据全部留在本机，不上传任何服务器。

[![License: MIT](https://img.shields.io/badge/License-MIT-orange.svg)](LICENSE)

---

## ✨ 它能做什么

| 模块 | 能力 | 需要什么 |
|---|---|---|
| 职位采集 | 按关键词×城市抓 Boss 直聘，自动补全**真实薪资+JD 全文**（列表页薪资被加密，详情页才准） | Chrome |
| AI 匹配 | LLM 逐岗评估简历匹配度（0-100 分+推荐理由+风险点），采集完自动打分 | DSH（可选） |
| 打招呼 | 职位列表勾选 → 批量生成定制文案（引用简历数字）→ **人工确认后**一键发送（对象验证防发错、每日限额） | Chrome + DSH |
| 面试 | 按岗位+轮次生成面试准备方案（自我介绍/题组/风险预测）；面试后粘贴记录做 AI 复盘 | DSH（可选） |
| 简历工坊 | 上传 Word/PDF 解析存档；或跳转 DSH 与 AI 协作优化/访谈生成 | 无 |
| 求职策略卡 | 表单+简历 → AI 生成定位/关键词/薪资锚/投递策略，自动预填采集配置 | DSH（可选） |
| 新手向导 | 4 步引导（工作目录→目标→简历→试抓取），检测驱动 | 无 |
| 定时任务 | 每天自动采集+补全+打分（随机延迟防风控） | Chrome 常开 |

**没有 DSH 也能用**：采集、真实薪资补全、职位管理、收藏、状态流转、简历档案全部可用；LLM 相关功能（匹配打分/文案/面试/策略卡）需要 DSH——安装脚本会引导你装。

## 🚀 快速开始（Windows 一键）

```
前置：Chrome 浏览器（登录 Boss 直聘）
1. 下载本项目（git clone 或 Code→Download ZIP）
2. 双击 install.bat
3. 浏览器自动打开 http://127.0.0.1:8601
```

install.bat 会自动：检查 Node 22 → 生成配置 → 部署 DSH 插件与 skill → 启动服务。每步幂等，重复运行安全。

**macOS / Linux**：`bash install.sh`

## 📦 三种安装形态

### A. 已有 DSH 的用户
运行 `install.bat`（或手动）：插件部署到 `~/.dsh/profiles/web/node_modules/@joblai/dsh-ui`、skill 到 `~/.agents/skills/joblai`。DSH Web UI 侧栏会出现「💼 JobLai」工作区，功能以 dock 侧栏形式嵌入 DSH 界面（可拖宽、DSH 聊天区自动让位）。

### B. 没有 DSH 的用户
一样运行 `install.bat`——先用「无 DSH」模式（采集/管理可用）。想要 AI 功能时：
```
npx @deepseek-ai/dsh web        # 拉起 DSH（3080 端口），首次按引导配置你的模型 API Key
# 然后重新运行 install.bat 补装插件（或 node scripts/install-dsh-ui.mjs）
```
DSH 支持任意 OpenAI 兼容 provider（智谱/DeepSeek/OpenAI/本地模型均可）。

### C. 借助 AI 助手部署（Claude Code / 其他 Agent）

<details>
<summary>👉 把这段话直接交给你的 AI 助手执行</summary>

```markdown
请帮我部署 JobLai 求职助手（当前目录就是项目根）：
1. 检查 Node.js 22：`node --version` 不是 v22 就先装（winget install OpenJS.NodeJS.LTS 或 nvm install 22）
2. 复制 config.example.json 为 config.json，把 search.keywords 改成我的求职方向（问我要）
3. 运行 `node apps/dsh-ui/scripts/build.mjs`（构建 DSH 侧栏插件并自动部署）
3. 若 ~/.dsh 存在（已装 DSH）：运行 `node scripts/install-dsh-ui.mjs`（注入 DSH 插件名单）
   若不存在：告知我先跑 `npx @deepseek-ai/dsh web` 并在 3080 页面配好模型 API Key，再回来执行本步
4. 若 ~/.agents 存在：把 skills/joblai 复制到 ~/.agents/skills/joblai
5. 后台启动：`node --experimental-sqlite apps/job-server/src/index.js`，验证 http://127.0.0.1:8601/api/health 返回 ok
6. 提醒我：Chrome 需开启远程调试（chrome://inspect/#remote-debugging 勾选 Allow remote debugging）并登录 zhipin.com
7. 打开 http://127.0.0.1:8601 走新手向导（选目录→定目标→传简历→试抓取）
```
</details>

## 🧭 使用：从向导到日常

**首次（向导 4 步，约 10 分钟）**：①选工作目录（本地数据都存这）→ ②求职目标（AI 生成策略卡，关键词自动预填）→ ③上传简历（Word/PDF 解析，或去 DSH 与 AI 协作优化）→ ④试抓取（自动补全+打分，看到第一批带 AI 分的职位）。

**日常（每天 10 分钟）**：
```
看「今日新增」→ 按分数浏览（同天内高分在前）→ 勾选心仪岗位
→ ✍ 生成打招呼文案(N≤10) → 打招呼页审改文案 → 勾选 → 彩排(可选) → 发送
→ 收到邀约：生成面试准备方案 → 面试后粘贴记录做复盘 → 漏斗页看转化调方向
```

**DSH 用户额外姿势**：在 DSH 对话里直接说「JobLai 今天有什么新职位」「把每城市上限改成 50」「收藏的岗位匹配一下」「XX 约我面试帮我准备」——AI 管家自己调接口。

## ⚙️ 配置（config.json）

| 键 | 说明 | 默认 |
|---|---|---|
| `search.keywords` / `cities` | 搜索词与城市 | AI产品经理 / 广州、深圳 |
| `search.max_per_city` | 每城市抓取上限（抓够即停） | 30 |
| `search.min_salary_k` | 真实薪资下限（K），低于自动标「不合适」 | 15 |
| `search.exclude_keywords` | 标题排除词 | 实习/硬件/外包 |
| `match.auto` | 采集后自动 LLM 打分 | true |
| `greet.daily_limit` | 打招呼每日上限（风控） | 20 |
| `resume.path` | 核心简历（向导③自动写入） | — |

所有项均可在 Web UI「⚙ 策略」页改（保存即生效），或对 DSH 管家说人话改。

## ⚠️ 必读：风险与边界

- **账号风控**：采集与打招呼是自动化操作，存在被 Boss 直聘限流/封号风险。默认已保守（采集≤2次/天、发送每日限额、全程随机间隔、发送前强制人工确认+对象验证），**风险自担**。
- **薪资说明**：Boss 列表页薪资被安全字体加密（显示为乱码），JobLai 自动开详情页取真实值——你看到的薪资都是详情页核实过的。
- **模型自适配**：LLM 功能经 DSH 由你配置模型，不同模型生成质量差异大（本项目在 GLM-5.2 验证）。表现不佳请换模型。
- **数据本地**：SQLite 单文件 + 简历/记录存工作目录；Boss 登录态只在你自己的 Chrome 里。
- 仅供个人求职使用，请遵守目标网站服务条款。

## ❓ 常见问题

<details>
<summary>职位抓回来了但都是「待评估」没分数？</summary>

LLM 匹配需要 DSH 在运行（3080 端口）。确认 DSH 启动后点「智能匹配」补分。
</details>
<details>
<summary>打招呼提示「沟通弹窗未出现」？</summary>

Chrome 未开远程调试或未登录 Boss。地址栏进 `chrome://inspect/#remote-debugging` 勾选 Allow remote debugging（可能需重启 Chrome），并确认 zhipin.com 已登录。
</details>
<details>
<summary>PDF 简历解析失败？</summary>

PDF 解析依赖 markitdown（`pip install markitdown`）。装不了就先用文本工具把简历内容复制出来，走「直接粘贴」。
</details>
<details>
<summary>每天自动采集怎么设置（Windows）？</summary>

管理员运行 `scripts/register-schedule.bat`（每天 08:07，内置随机延迟）。日志 `data/daily.log`。
</details>

## 🏗️ 架构（贡献者向）

```
job-web (8601, 原生JS 6-tab)            DSH Web UI (3080)
      │ REST                                  │ slot 注入（@joblai/dsh-ui）
job-server（手·零npm依赖）                  ├─ 💼 dock 侧栏（拖宽→DSH聊天区让位）
 ├─ jobs/ collect/enrich/match/greet…       ├─ joblai skill（对话驱动 ~/.agents/skills）
 ├─ dsh/  RPC 客户端（会话归入专属工作区）   └─ 求职管家 preset
 ├─ store.js  node:sqlite
 └─ cdp 内置 proxy → 用户 Chrome（Boss 登录态）
scripts/  install·定时任务·历史迁移   apps/dsh-ui/  6源文件concat构建（含语法门禁）
```

设计要点：**手不依赖脑**（DSH 挂了采集照常）、脑换模型零改动、LLM 管内容/代码管排版（简历渲染器）、第三方 UI 插件注入实测可行（DSH 0.1.0-rc.6）。

## 更新与卸载

```
更新：git pull → 重跑 install.bat（幂等）
卸载：关掉 node 进程，删项目目录 + %USERPROFILE%\.agents\skills\joblai（+ .dsh 里的 @joblai）
```

## License

MIT — 仅供学习研究与个人求职使用。
