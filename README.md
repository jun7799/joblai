# JobLai · 求职伴侣

本地优先的 AI 求职助手：**采集 → 匹配 → 打招呼 → 面试复盘 → 漏斗分析**。手（确定性脚本）+ 脑（[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 里的 LLM）分层架构，数据全部留在本机。

## 功能

| 模块 | 能力 | 引擎 |
|---|---|---|
| 职位采集 | 按关键词×城市抓 Boss 直聘，规则打分去重入库 | 手（脚本） |
| 详情补全 | 列表页薪资被 Boss 安全字体加密——开详情页回填**真实薪资+JD 正文** | 手 |
| 智能匹配 | 简历 vs JD 的 LLM 匹配评估（1-5 分+理由+风险） | 脑（DSH） |
| 打招呼 | LLM 定制文案（引用简历数字）→ 人工勾选 → **对象验证后**批量发送（每日上限+随机间隔） | 脑+手 |
| 面试准备 | 按岗位+轮次生成自我介绍稿、题组、被挑战点预测 | 脑 |
| 面试复盘 | 粘贴面试文字记录 → AI 逐题点评+改进建议（录音请先自行转写） | 脑 |
| 漏斗 | 每日收录/打招呼时间序列 + 状态分布 | 手 |
| 定时 | 每日自动采集+补全（随机延迟防风控） | 手 |

## 快速开始（Windows）

1. **Node.js 22+**（nvm：`nvm install 22`；`start.bat` 与 `scripts/register-schedule.bat` 里的 `NODE22` 路径按需改）
2. **Chrome 开远程调试**：`chrome://inspect/#remote-debugging` 勾选 *Allow remote debugging*（可能需重启 Chrome），并登录 [Boss 直聘](https://www.zhipin.com)
3. **装 DSH（脑，可选但推荐）**：`npx @deepseek-ai/dsh web` → 打开 `127.0.0.1:3080` 配置你的模型 API Key（支持任意 OpenAI 兼容 provider）
4. 双击 `start.bat` → `http://127.0.0.1:8601`
5. 复制 `config.json`（首启自动从 example 生成），配置关键词/城市/核心简历路径

**零 npm 依赖**：服务端纯 Node 内置模块（含 `node:sqlite`）。DSH 未启动时采集/列表/收藏可用，LLM 功能（文案/匹配/面试）自动降级提示。

## 首次使用路径

```
采集一轮 → 补全详情 → 挑选（收藏★）→ 智能匹配 → 生成文案 → 彩排（dryRun）→ 真实发送
   → 收到邀约：填岗位ID → 生成面试准备 → 面试后粘贴记录 → AI 复盘 → 看漏斗调整方向
```

## ⚠ 风险与边界（必读）

- **账号风控**：采集与打招呼是自动化操作，存在被 Boss 限流/封禁风险。默认已保守（采集 ≤2 次/天、打招呼每日上限 20、全程随机间隔），**风险自担**。
- **对象验证**：发送前自动校验聊天对象与公司关键词匹配，不匹配一律跳过——但仍请自行抽查。
- **数据本地**：SQLite 单文件在本机，不外传；Boss 登录态只在你自己的 Chrome 里。
- **模型自适配**：LLM 环节经 DSH 由你配置模型。不同模型执行质量差异大（本文 prompt 在 GLM-5.2 验证），表现不佳请更换模型，见 DSH `~/.dsh/settings.yaml`。
- 仅供个人求职使用，请遵守目标网站服务条款。

## 配置（config.json）

| 键 | 说明 |
|---|---|
| `search.keywords` / `cities` | 搜索词与城市（城市须为 Boss 搜索页顶部标签） |
| `search.max_per_city` | 每城市抓取上限（动态滚动，抓够即停，默认 30） |
| `search.min_salary_k` | 真实薪资下限（K），详情页核价低于则自动标「不合适」（0=关） |
| `search.exclude_keywords` | 标题排除词数组（如 实习/硬件/外包） |
| `match.auto` | 采集后自动对新增岗位跑 LLM 匹配打分（0-100，需 DSH） |
| `resume.path` | 核心简历（md），文案/匹配/面试的基准 |
| `cdp.base` / `dsh.base` | 手（CDP proxy）与脑（DSH）的地址 |
| `greet.daily_limit` / `interval_sec` | 打招呼每日上限与随机间隔（勿调高） |
| `score_rules` | null=默认规则打分；可自定义 JSON |

**采集链路**（单按钮全自动）：抓取（按上限/排除词过滤）→ 详情页补全（真实薪资+JD，低于薪资下限自动标不合适）→ LLM 匹配打分（0-100 一位小数 + 推荐理由 + 风险点）。

## 定时任务

管理员运行 `scripts/register-schedule.bat` → 每天 08:07 自动采集+补全（内置 0-10 分钟随机延迟）。日志：`data/daily.log`。删除：`schtasks /delete /tn JobLai-Daily /f`。

## 架构

```
job-web (8601, 原生JS三视图)
   │ REST
job-server (手) ── SQLite ── scripts/daily.mjs (计划任务)
   │ CDP proxy(3456)          │ RPC
   ▼                          ▼
你的 Chrome(登录Boss)      DSH(脑, 3080, 任意模型)
```

- **手**：`apps/job-server/src/jobs/`（collect / enrich / greet-draft / greet-send / interview / match），全部可独立运行
- **脑**：`src/dsh/client.js`，经 DSH RPC 派 LLM 任务，换模型零改动
- 历史数据迁移：`scripts/migrate-from-md.mjs`（Boss 职位 markdown 总表 → SQLite）

## Roadmap

- [x] M0 DSH 契约验证（沙箱回环实测通过）
- [x] M1 采集 + SQLite + JD 列表 + 收藏/日期/今日新增
- [x] M1.5 详情补全（真实薪资 + JD 正文）
- [x] M2 打招呼全链路（文案生成 → 彩排 → 确认发送 → 状态回写）
- [x] M3 面试准备/复盘 + LLM 智能匹配
- [x] M4 定时任务 + 漏斗 + 配置检查 + 开源收尾
- [ ] v2：公司调研、DSH agent-preset（面试官/复盘师人设）、题库沉淀

## License

MIT

## DSH 对话驱动（脑手双向）

装上 skill 后，直接在 DSH Web UI（3080）对话式操作 JobLai：

```powershell
# 安装（把仓库内 skill 链接/复制到 DSH 的用户技能目录）
xcopy /E /I skills\joblai "%USERPROFILE%\.agents\skills\joblai"
```

然后对 DSH 说：「JobLai 今天有什么新职位」「跑一轮采集」「收藏的岗位匹配一下」「大黄鹅约我面试了帮我准备一面」——agent 会自己调 skill 命令并总结结果。打招呼**发送**永远留给 Web UI 人工确认。

## DSH 对话优先模式（推荐入口）

安装 preset + skill 后，**日常以 DSH 为主界面**：

```powershell
# 安装 preset（求职管家 agent 人设）
xcopy /E /I presets\joblai "%USERPROFILE%\.dsh\.agent-presets\joblai"
# 安装 skill（v2 全功能 CLI）
xcopy /E /I skills\joblai "%USERPROFILE%\.agents\skills\joblai"
```

DSH Web UI（3080）→ 新建会话选 **「JobLai · 求职管家」**，然后对话即操作：

- 「给我一份今日求职简报」→ 自动查库，表格呈现高分新职位 + 下一步建议
- 「收藏 #3009，然后匹配一下」→ 收藏 + 触发 LLM 匹配
- 「富途约我二面了」→ 找到岗位 → 生成面试准备方案
- 「这周求职情况如何」→ 漏斗 + 转化分析

**8601 Web UI 保留两块必图形界面的操作**：打招呼发送确认（安全红线，绝不代发）、简历工坊（长表单）。其余 90% 操作在 DSH 对话完成。
