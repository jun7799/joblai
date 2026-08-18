---
name: joblai
description: JobLai 求职伴侣控制台：查职位库统计/最新职位、触发采集/详情补全/智能匹配/生成打招呼文案/面试准备。当用户提到求职、职位、Boss直聘、打招呼、面试准备、投递、JobLai 时使用此 skill。
version: 1.0.0
---

# JobLai 求职伴侣

JobLai 是本机运行的求职管理系统（Web UI: http://127.0.0.1:8601，job-server API）。
本 skill 让你在对话中直接查询与驱动 JobLai。

## 使用前提

- JobLai 服务在运行（若未运行，提示用户双击 `D:\求职\求职助手\start.bat`，然后停止）
- 采集/补全/发送类操作还需要用户 Chrome 已开远程调试并登录 Boss 直聘

## 命令（node 运行 scripts/cli.mjs，在后台执行注意长任务）

| 命令 | 作用 | 输出 |
|---|---|---|
| `node cli.mjs stats` | 职位库统计 | 总数/今日新增/各状态分布 |
| `node cli.mjs jobs [条数] [--min-score N] [--fav]` | 最新职位 | 列表（ID/分数/AI分/职位/公司/薪资/城市） |
| `node cli.mjs collect` | 触发一轮采集（异步） | started + 提示稍后用 stats 查看 |
| `node cli.mjs enrich` | 触发详情补全（异步，修薪资+JD） | started |
| `node cli.mjs match` | 触发 LLM 智能匹配（异步） | started |
| `node cli.mjs draft` | 对收藏岗位生成打招呼文案（异步） | started + 提示去 Web UI 查看 |
| `node cli.mjs interview <岗位ID> [轮次]` | 生成面试准备方案（异步） | started |
| `node cli.mjs greetings` | 查看已生成的打招呼文案 | 文案列表 |

## 对话示例

- 「JobLai 今天有什么新职位」→ `node cli.mjs jobs 20` 后总结高分的
- 「跑一轮采集」→ `node cli.mjs collect`，告知约 1-2 分钟后可用 stats 查看
- 「收藏的岗位帮我匹配一下」→ `node cli.mjs match`
- 「大黄鹅约我面试了，帮我准备一面」→ 先 `node cli.mjs jobs 30` 找到岗位 ID，再 `node cli.mjs interview <ID> 一面`，完成后从 interviews 表读方案（Web UI 查看）
- 「现在投递情况怎么样」→ `node cli.mjs stats` 总结漏斗

## 注意

- collect/enrich/match/draft/interview 都是**异步任务**，启动后需 1-3 分钟完成；用对应 status 接口或让用户看 Web UI 进度
- 打招呼**发送**必须由用户在 Web UI 人工确认，本 skill 不代发（风控红线）
- 所有数据在本机 SQLite，不涉及隐私外传
