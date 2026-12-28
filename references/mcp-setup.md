# 安装和修复研Bot MCP

用户明确要求安装、接入、配置或修复研Bot MCP 时，按本页处理。安装请求已包含配置意图，可以直接检查和配置当前客户端。

保留地址 `https://api.yanbot.tech/mcp`，使用 Streamable HTTP 和研Bot官网 OAuth 授权。配置 URL 只完成连接设置。登录和授权由用户明确发起，不能将口令、验证码、Cookie 或 Bearer 令牌写入聊天、配置、命令行或日志。

## 检查并配置目标客户端

1. 使用用户指定的客户端。用户未指定时，优先根据运行环境识别当前客户端，无法识别时再询问。
2. 先读取现有配置或检查 MCP 面板。已启用且指向正确服务的 `yanbot` 条目可以进入授权。发现旧固定凭证时请用户从对应应用移除并撤销。
3. 需要修复时，只合并 `yanbot` 条目，保留其他连接、字段和原有结构。客户端提供配置界面时，优先从界面打开或修改对应的配置。

### 先核对客户端登记

当前服务代码为 VS Code、Claude Code 和本地仪表盘预设了不同的客户端登记。上线情况和实际可用版本以[官网接入页](https://website.yanbot.tech/?mcp=1)及授权实测为准。

- VS Code Copilot 使用下方 HTTP 配置，通过 MCP 服务管理入口启动并手动登录，回到 Copilot Chat 检查工具。登记的客户端标识为 `https://vscode.dev/oauth/client-metadata.json`。
- Claude Code 只在支持预配置 OAuth 的版本中使用指定的客户端标识 `yanbot-claude-code` 与回调端口 `43671`（对应 `http://localhost:43671/callback`），在 MCP 管理菜单登录。Claude Desktop 需要独立适配。
- [本机仪表盘](dashboard.md)使用单独的 `yanbot-skill`，直接从本机页面手动授权。

### 各平台配置排查表

下表保留旧版连接排查位置。除上方列出的预设登记外，其他平台的 OAuth 兼容性与登记均待确认，不能仅凭可填写 URL 判定已支持。只有在当前版本和实际登记匹配后才按表中入口设置，在对应面板登录或重新连接。无授权入口请升级或等候适配，禁止借用其他应用编号或凭证。

| 客户端 | 配置入口和格式 | 连接和授权操作入口 |
| --- | --- | --- |
| WorkBuddy | `~/.workbuddy/mcp.json` 的 `mcpServers`。`yanbot` 条目使用 `url`，启用时可设 `disabled: false`。 | 在连接器管理中信任 `yanbot`，刷新对话。 |
| Codex | 用 `codex mcp list` 检查现有连接。首次添加用 `codex mcp add yanbot --url https://api.yanbot.tech/mcp`，修复时编辑对应配置中的 `mcp_servers.yanbot`。 | 确认 `yanbot` 已启用后，新建会话检查工具。 |
| Claude Desktop | Windows `%APPDATA%/Claude/claude_desktop_config.json`，macOS `~/Library/Application Support/Claude/claude_desktop_config.json`。编辑时遵循该版本实际使用的配置结构。 | 重新打开客户端后，在对话的工具列表中查看 `yanbot`。 |
| Cursor | `~/.cursor/mcp.json` 的 `mcpServers`，`yanbot` 条目使用 `url`。 | 在 Cursor Settings → MCP 确认连接状态，必要时刷新。 |
| Windsurf | `~/.codeium/windsurf/mcp_config.json`。MCP Servers 面板可核对当前配置格式。 | 在 Windsurf Settings → MCP Servers 确认启用，必要时重启。 |
| Cline | 在 Cline 的 MCP 面板打开当前版本的配置，保留已经工作的连接格式。 | 在 Cline 的 MCP 面板确认已连接。 |
| VS Code Copilot | 工作区 `.vscode/mcp.json` 或 `MCP: Open User Configuration` 打开的用户级文件。使用 `servers`，条目包含 `type: "http"` 和 `url`。 | 在 Copilot Chat 的工具列表中启用 `yanbot`，必要时新建对话。 |
| Trae IDE | Settings → MCP → 手动添加，按面板要求填写 URL 或合并 `mcpServers` 配置。 | 在 MCP 服务列表确认连接，再从 Agent 对话检查工具。 |
| 通义灵码 | 个人设置 → MCP 服务，使用当前客户端支持的远程 MCP 配置方式填写名称 `yanbot` 和服务地址。 | 确认连接后切换到智能体模式，检查工具是否可用。 |

使用 `mcpServers` 和 `url` 的客户端可按以下结构合并。

```json
{
  "mcpServers": {
    "yanbot": {
      "url": "https://api.yanbot.tech/mcp"
    }
  }
}
```

VS Code Copilot 配置示例。

```json
{
  "servers": {
    "yanbot": {
      "type": "http",
      "url": "https://api.yanbot.tech/mcp"
    }
  }
}
```

## 验证、重新登录与换号

1. 首次连接或迁移旧配置时，保留 URL，在目标应用的 MCP 管理入口断开旧会话，重新启用并手动选择登录。用系统浏览器在研Bot官网登录或注册，待审核账号按官网提示处理。核对应用名、域名、账号和申请的范围，只勾选需要的权限。授权完成后回到原客户端刷新工具或新建会话。无需下载教师工作台。
2. 用户在官网选择拒绝，即停止本次连接。若关闭了授权页，在客户端取消等待。不要自动重试。超时、凭证失效或服务返回 401 时，让用户从该客户端重新登录。403 或工具缺失时，先确认应用获准范围，再按需申请权限。授予部分权限仍可使用其余获准工具。
3. 切换之前从原应用断开连接并清理保存的登录状态，在[官网应用管理](https://website.yanbot.tech/?apps=1)撤销旧授权。选择目标账号重新登录，重新加载工具，不复用旧缓存、会话或查询结果。只断开客户端连接可能保留官网授权。
4. 先检查当前会话是否列出本次获准工具，再执行一次只读查询。具有院校查询权限时可用 `query_schools({"schoolCode":"10335","pageSize":1})`，核对返回学校代码。其他范围按[工具速查](public-mcp-tools.md)选择实际可用工具验证。记录验证的客户端、日期、权限和受影响的功能，不记录凭证、授权码、回调地址或查询原文。

## 排查连接

| 现象 | 处理 |
| --- | --- |
| 入口不可达 | 检查网络、HTTPS 证书和原 URL。检查客户端是否支持远程 Streamable HTTP。 |
| 401、要求授权 | 手动登录。旧版无 OAuth、资源发现、PKCE 或资源参数支持时先升级。 |
| 客户端未登记、回调不匹配或授权范围不支持 | 对照[官网接入页](https://website.yanbot.tech/?mcp=1)核实具体客户端、版本和当前登记，记录错误类别。若登记不匹配，暂停该应用接入。 |
| 已登录仍缺少工具 | 核对当前账号、授权范围、工作区信任、智能体模式和当前会话的工具开关。换号后刷新工具，必要时断开并重新登录。 |
| 429 或服务异常 | 遵循服务提示等待，稍后手动重试。保留可核验的部分，说明失败范围。 |

在 Skill 目录运行以下 Python 3.8+ 脚本。Windows 可将 `python3` 换为 `py -3`。

```bash
python3 scripts/check_yanbot_mcp.py
python3 scripts/check_yanbot_mcp.py --dashboard-port 3000
```

脚本检查能识别的本地配置和正式入口的未认证挑战。不读取客户端密钥库，无法判断某个桌面客户端是否已登录。401 只表示可达待授权。第二条还检查本机仪表盘进程最近 15 分钟内唯一有效会话留下的验证回执，不主动发起查询。多个浏览器会话、过期回执或未启动仪表盘均无法确认该回执。

- 退出码 1 表示未发现可核验的配置且无仪表盘核验，或入口不可达、挑战异常。以输出区分原因。
- 退出码 2 表示入口待授权或没有可用仪表盘回执。
- 退出码 3 表示仪表盘近期已授权并列出工具，仍缺实际查询回执。
- 退出码 0 表示仪表盘近期已获授权、列出工具且有成功查询回执。其他客户端仍要逐一实测。
