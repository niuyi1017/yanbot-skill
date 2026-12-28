# 研Bot 仪表盘和自定义页面

用户明确要求打开研Bot网页或开发研Bot仪表盘页面时，使用本页。仪表盘在本机运行，作为独立公共客户端 `yanbot-skill` 经官网授权。Node 进程通过 `https://api.yanbot.tech/mcp` 读取当前账号获准的数据。桌面客户端和本机仪表盘各自登录。

## 启动仪表盘

1. 确认 `node --version` 显示 Node.js 16 或更高版本。
2. 将下列命令中的 `SKILL_DIR` 指向包含 `SKILL.md`、`server.js`、`oauth-client.js` 和 `public/` 的安装目录。WorkBuddy 的常见位置是 `~/.workbuddy/skills/yanbot-skill/`。
3. 使用后台启动命令。若已有研Bot仪表盘在运行，直接使用它的地址。

Windows PowerShell。

```powershell
Start-Process node -ArgumentList 'server.js' -WorkingDirectory $Env:SKILL_DIR -WindowStyle Hidden
```

macOS 或 Linux。

```bash
cd "$SKILL_DIR" && node server.js &
```

默认服务只监听 `127.0.0.1:3000`。若端口被占用，在启动命令的环境中把 `PORT` 设为 `3001` 并使用对应地址。不要转发到局域网、外部代理或共享工作区。

```text
http://127.0.0.1:3000/
```

Windows 用 `Start-Process` 打开地址，macOS 用 `open`，Linux 用 `xdg-open`。请保持浏览器访问地址中的 `127.0.0.1`，服务校验 Host 和同源请求。

## 在系统浏览器中授权

1. 用户主动点击「前往研Bot授权」，在系统浏览器里登录或注册研Bot官网账号。核对应用名和账号后选取本次权限。回到本机页面后，顶部列出已获准范围。院校权限可在首页输入学校代码 `10335` 查询。只使用页面实际提供的功能。
2. 用户拒绝时保持未连接。若关闭了授权页，可重新打开仪表盘点击「取消本次请求」。超时、收到 401 或刷新失败后，用户需主动再次授权。页面不会自动发起登录。网络异常时检查正式 API 和授权服务是否可达。
3. 点击「切换账号或权限」会断开本机旧连接并清理页面结果。要彻底撤销旧授权请先点击「退出并撤销授权」，或在[官网已授权应用](https://website.yanbot.tech/?apps=1)核实后撤销。改用目标账号登录，重新确认权限。官网上的其他应用授权分别管理。
4. 仪表盘按 V4 可见范围查询，每次分数或调剂查询最多返回 50 个分组。分页只浏览本次返回范围。请核对年份、版本、匹配数和覆盖提示，不用局部样本推算全国总量或当前调剂缺额。

本机代理核对受保护资源元数据、发行方 `https://teacher-api.yanbot.tech` 和回调参数，使用授权码、PKCE S256、一次性 state 和随机端口回调 `http://127.0.0.1:<端口>/oauth/callback`。授权、换票和刷新均固定资源地址。授权有效期内，只有获准持续访问时才可按需刷新。令牌只保留在 Node 进程内存中，页面拿不到令牌。停止服务会清空临时会话，重启后需要重新授权。排查时请勿复制含参数的回调 URL、Cookie、凭证或网络日志。

## 自定义页面

1. 根据用户要求确定页面名称及用途。已有相同文件名时，按用户指定的目标编辑或选择新的文件名。
2. 从 [public/template.html](../public/template.html) 复制模板到 `public/user/<页面名>.html`。目录不存在时先创建。该目录由 Git 忽略，更新 Skill 时保留其中的页面。
3. 修改标题、导航、筛选条件和结果区。保留 `../common.css`，在 `body` 末尾引入 `../common.js`，并在导航中保留 `id="badge"` 的连接状态元素。页面使用现有公共资源和本地接口即可。
4. 用 `YB.pollStatus(badgeEl, onReady)` 等待用户完成授权，就绪后用 `YB.hasTool(name)` 检查工具，再通过 `YB.callTool(toolName, args)` 查询。工具的名称、用法与口径见[授权工具速查](public-mcp-tools.md)。自定义页面与仪表盘同源，只有审查过的本地代码才能放入目录，不引入外部脚本或跨账号缓存。
5. 在运行中的服务访问 `http://127.0.0.1:3000/user/<页面名>.html`，检查样式、筛选、分页和空结果。若用户还要求加入内置导航，在 `public/index.html`、`public/feeds.html` 和 `public/data.html` 的导航中添加 `href="/user/<页面名>.html"`，保留各内置页面自己的 `active` 状态。

### 页面接口

`YB.callTool` 自动附带当前本地会话版本，经同源 `POST /api/call` 发送查询，解析本地代理的 `{ ok, data }` 并返回 `data`。例如在就绪回调中查询标题或作者带「调剂」的资讯。

```js
if (!YB.hasTool('query_feeds')) return YB.showEmpty(resultEl, '本次授权不包含公告查询');
const data = await YB.callTool('query_feeds', {
  keyword: '调剂',
  page: 1,
  pageSize: 20,
});
YB.renderTable(resultEl, data.list, [
  { key: 'title', label: '标题' },
  { key: 'isoDate', label: '发布时间', fmt: value => YB.formatDate(value) },
]);
YB.renderPagination(paginationEl, data.pagination, loadData);
```

| 公共函数 | 用途 |
| --- | --- |
| `YB.pollStatus(badgeEl, onReady)` | 轮询 `/api/status`，刷新状态徽章，就绪后加载数据。 |
| `YB.renderTable(el, rows, colDefs, opts)` | 渲染结果表格。用 `sortKey` 和 `opts.onSort` 绑定排序。 |
| `YB.renderPagination(el, pagination, onPage)` | 根据接口分页字段渲染分页按钮。 |
| `YB.showLoading(el)`、`YB.showError(el, message)`、`YB.showEmpty(el, message)` | 显示加载、错误和空结果。 |
| `YB.esc(value)` | 转义来自接口的文本。自定义 `fmt` 返回 HTML 时，对插入的外部文本做转义。 |
| `YB.formatDate(value)`、`YB.formatScore(value)`、`YB.formatNum(value)` | 按内置样式格式化时间、分数和数字。 |
| `YB.debounce(fn, ms)`、`YB.renderTagChip(key)` | 对连续输入做防抖，或渲染资讯标签。 |

访问返回 404 时，核对 `public/user/` 下的文件名和 URL。`YB is not defined` 时，核对 `../common.js` 的路径和加载顺序。页面没有对应工具时先核对授权范围。运行 `python3 scripts/check_yanbot_mcp.py --dashboard-port 3000` 可检查当前进程近期的列工具或查询回执，含义见[接入说明](mcp-setup.md)。
