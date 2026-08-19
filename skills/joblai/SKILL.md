---
name: joblai
description: JobLai 求职伴侣控制台（v2 全功能）：职位库统计/查询/收藏/状态流转、采集、智能匹配、打招呼文案、面试准备与复盘、简历档案、漏斗。当用户提到求职、职位、Boss直聘、打招呼、投递、面试、简历、JobLai 时使用此 skill。
version: 2.0.0
---

# JobLai 求职伴侣 skill（v2）

JobLai 是本机求职管理系统（Web UI: http://127.0.0.1:8601）。本 skill 覆盖除「发送确认」外的全部操作。

## 前提

- JobLai 在运行（未运行时提示用户双击 `D:\求职\求职助手\start.bat` 后停止）
- 采集/补全需 Chrome 开远程调试并登录 Boss；风控红线：采集 ≤2 次/天

## 命令速查（node 运行 scripts/cli.mjs）

**查询类（立即返回）**：`stats`｜`jobs [n] [--min-score N] [--fav] [--status S]`｜`greetings`｜`send-quota`｜`interviews`｜`interview-show <记录ID>`｜`funnel [天数]`｜`resumes`

**操作类（立即返回）**：`fav <岗位ID>`｜`status <岗位ID> <新状态>`｜`resume-core <简历ID>`｜
`strategy`（查看抓取策略）｜`strategy-set <键>=<值>`（修改策略：keywords/cities/max_per_city/min_salary_k/exclude_keywords/match_auto/greet_daily_limit，数组值用逗号分隔）

**策略调整对话示例**：
- 「每城市抓 50 个」→ `strategy-set max_per_city=50`
- 「排除掉外包和实习岗位」→ `strategy-set exclude_keywords=实习,硬件,外包`
- 「薪资低于 18K 的不要」→ `strategy-set min_salary_k=18`
- 「加个城市：珠海」→ 先 `strategy` 看当前城市，把新城市加进列表后 `strategy-set cities=广州,深圳,珠海`
- 「现在策略是什么」→ `strategy` 原样汇报

**异步任务类（启动后 1-4 分钟完成，提醒用户稍后查询或看 Web UI）**：
`collect`（采集+自动补全薪资JD）｜`match`（LLM匹配）｜`draft`（生成文案）｜`interview <岗位ID> [轮次]`（面试准备）｜`review <记录ID>`（面试复盘）

## 典型对话流

- **每日简报**「今天有什么新职位」→ `stats` + `jobs 15 --min-score 4` → 表格呈现 + 建议下一步
- **相中岗位**「帮我收藏前两个，然后匹配一下」→ `fav <id>` ×2 → `match` → 稍后 `jobs --fav` 看 AI 分
- **准备打招呼**「给收藏的生成文案」→ `draft` → 完成后 `greetings` 展示 → **提醒：发送需在 Web UI 勾选确认**（绝不代发）
- **约面试了**「XX 公司约我二面」→ `jobs 30` 找 ID → `interview <id> 二面` → 完成后 `interview-show` 给出方案要点
- **面完了**「复盘一下」→ 用户在 Web UI 粘贴记录（或告知记录ID已填）→ `review <id>`
- **周复盘**「这周求职情况如何」→ `funnel 7` + `stats` → 转化分析 + 建议

## 铁律

- 打招呼**发送**只能由用户在 Web UI 人工确认，本 skill 不代发
- 异步任务完成前不要反复触发同一命令
- 岗位ID从 jobs 命令输出获取，不要凭空猜测
