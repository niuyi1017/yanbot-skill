# 研Bot Skill

用自然语言查询中国考研院校、历年复试和录取数据、研招网招生目录、院校公告和历史调剂样本。使用研Bot官网账号授权后，可以按获准范围对比院校，核对考试口径和招生年份。

**已有连接保留原地址 `https://api.yanbot.tech/mcp`，启用新版服务后须重新授权。** 在客户端手动选择登录，在系统浏览器中确认研Bot官网、应用名称、当前账号和需要的权限。无需安装教师工作台。请勿在对话或配置文件中填写密码、验证码、Cookie 或令牌。

## 直接提问

- 杭电计算机近三年的最低录取分和录取人数是多少？
- 2027 年哪些全日制计算机专业同时考 408 和数学一？
- 350 分，杭电和南昌大学的计算机怎么选？把历年分数、今年的考试科目和报考限制都列出来。
- 山东大学最近发复试通知了吗？附上公告原文。
- 去年哪些学校收过 081200 的校外调剂？哪些有今年的正式公告？

单项查询会读取对应的数据。择校、调剂等复合请求会结合多个查询结果，标明年份、数据口径、证据来源和待核验项。研Bot站内提供报告保存和作文批改。

## 安装与更新

将本仓库完整安装到客户端识别的技能目录，目录名为 `yanbot-skill`。WorkBuddy 的用户级目录为 `~/.workbuddy/skills/`。Codex 的用户级目录为 `~/.agents/skills/`，项目级目录为 `.agents/skills/`。其他客户端使用各自的技能导入入口。

可以把下面这段话发给支持本地技能的 Agent。

> 帮我把 https://github.com/niuyi1017/yanbot-skill 安装到当前客户端识别的技能目录，文件夹名为 yanbot-skill，保留完整仓库结构。请确认客户端能发现该 Skill，并使用现有研Bot MCP 连接。如果我还没有接入，请按 references/mcp-setup.md 配置。

已有 Git 克隆可在技能目录运行 `git pull --ff-only`。通过复制或导入安装时，更新整个技能目录中的发行文件，至少包含 `SKILL.md`、`references/`、`scripts/`、`server.js`、`oauth-client.js` 和 `public/`。保留 `public/user/` 中的自定义页面。刷新客户端或打开一个新会话来验证新版技能。

## 检查技能与 MCP

1. 在客户端技能列表确认 `yanbot-skill` 可用。可以先显式选择 Skill，验证客户端能读取它。
2. 对照[官网接入页](https://website.yanbot.tech/?mcp=1)，按平台阅读 [MCP 接入与配置](references/mcp-setup.md)，确认客户端支持 OAuth、已登记并完成官网授权。旧版请先升级。可以在官网拒绝授权，后续需要时再从客户端登录。切换账号前断开旧连接，在[官网应用管理](https://website.yanbot.tech/?apps=1)撤销旧授权。
3. 确认当前会话列出获准工具并完成一次真实查询，例如按学校代码 `10335` 查询院校。可运行 `python3 scripts/check_yanbot_mcp.py` 辅助检查配置和网络。未认证的 HTTP 401 只表示入口要求授权，脚本无法替其他客户端验证登录。

## 本地仪表盘

在技能目录运行 `node server.js`，用系统浏览器打开 [本机仪表盘](http://127.0.0.1:3000/)，点击「前往研Bot授权」。仪表盘使用单独的客户端，授权凭证仅保存在 Node 进程内存中，重启后需要再授权。启动、退出、切换账户和自定义页面见 [Dashboard 和自定义页面](references/dashboard.md)。

## 工具维护

[授权工具速查](references/public-mcp-tools.md)记录外部 Agent 可申请的只读工具。发布时，以获授权会话的分页 `tools/list` 核对工具名称和参数。新增、改名或修改参数时，同步检查根目录技能、速查表和 [触发验收用例](evals/trigger-cases.md)。本地测试使用 `node --test scripts/dashboard.test.js`（Node 20+）和 `python3 scripts/test_check_yanbot_mcp.py`，外部服务使用测试替身。

## License

MIT
