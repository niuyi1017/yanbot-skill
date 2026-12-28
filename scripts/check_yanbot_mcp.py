#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Check local configuration, anonymous challenge and optional dashboard receipts separately."""

import argparse
import time
import urllib.error
import urllib.request
import json
import sys
import os
import io
from pathlib import Path

# Fix Windows console encoding
if __name__ == "__main__" and sys.platform == "win32":
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
    sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace")

YANBOT_URL = "https://api.yanbot.tech/mcp"
YANBOT_KEY = "yanbot"
HOME = Path.home()


def get_platform_configs():
    """Return a list of (platform_name, config_path, json_path) tuples."""
    configs = []

    if sys.platform == "win32":
        appdata = os.environ.get("APPDATA", str(HOME / "AppData" / "Roaming"))
        configs = [
            ("WorkBuddy", HOME / ".workbuddy" / "mcp.json", ["mcpServers"]),
            ("Claude Desktop", Path(appdata) / "Claude" / "claude_desktop_config.json", ["mcpServers"]),
            ("Cursor", HOME / ".cursor" / "mcp.json", ["mcpServers"]),
            ("Windsurf", HOME / ".codeium" / "windsurf" / "mcp_config.json", ["mcpServers"]),
            # VS Code Copilot — user-level mcp.json (VS Code stores per-profile)
            ("VS Code Copilot", Path(appdata) / "Code" / "User" / "globalStorage" / "github.copilot-chat" / "mcp.json", ["servers"]),
            # Trae IDE — config stored in AppData
            ("Trae IDE", Path(appdata) / "Trae" / "User" / "globalStorage" / "mcp.json", ["mcpServers"]),
        ]
        # VS Code settings - check common locations
        vscode_dir = Path(appdata) / "Code" / "User"
    else:
        # macOS / Linux
        configs = [
            ("WorkBuddy", HOME / ".workbuddy" / "mcp.json", ["mcpServers"]),
            ("Claude Desktop", HOME / "Library" / "Application Support" / "Claude" / "claude_desktop_config.json", ["mcpServers"]),
            ("Cursor", HOME / ".cursor" / "mcp.json", ["mcpServers"]),
            ("Windsurf", HOME / ".codeium" / "windsurf" / "mcp_config.json", ["mcpServers"]),
            # VS Code Copilot
            ("VS Code Copilot", HOME / "Library" / "Application Support" / "Code" / "User" / "globalStorage" / "github.copilot-chat" / "mcp.json", ["servers"]),
            # Trae IDE
            ("Trae IDE", HOME / "Library" / "Application Support" / "Trae" / "User" / "globalStorage" / "mcp.json", ["mcpServers"]),
        ]
        base = (HOME / "Library" / "Application Support" if sys.platform == "darwin"
                else Path(os.environ.get("XDG_CONFIG_HOME", str(HOME / ".config"))))
        vscode_dir = base / "Code" / "User"

    configs.append(("VS Code 用户", vscode_dir / "mcp.json", ["servers"]))
    configs.append(("VS Code 当前工作区", Path.cwd() / ".vscode" / "mcp.json", ["servers"]))
    if (vscode_dir / "settings.json").exists():
        configs.append(("Cline (VS Code)", vscode_dir / "settings.json", ["cline.mcpServers"]))
    configs.append(("Codex", HOME / ".codex" / "config.toml", ["mcp_servers"]))
    return configs


def check_platform(platform_name, config_path, json_path):
    """Check one platform for yanbot entry."""
    label = f"  [{platform_name}]"
    if not config_path.exists():
        print(f"{label} 未找到配置文件")
        return None

    try:
        with open(config_path, "r", encoding="utf-8-sig") as f:
            if config_path.suffix == ".toml":
                import tomllib
                config = tomllib.loads(f.read())
            else:
                config = json.load(f)
    except ImportError:
        print(f"{label} 检查 TOML 需要 Python 3.11+，当前无法核验")
        return False
    except (OSError, ValueError):
        print(f"{label} 配置无法读取或格式不受支持")
        return False

    # Navigate the JSON path (e.g. ["mcpServers"] or ["cline", "mcpServers"])
    node = config
    for key in json_path:
        if isinstance(node, dict) and key in node:
            node = node[key]
        else:
            print(f"{label} 未配置研Bot连接")
            return False

    if not isinstance(node, dict):
        print(f"{label} 配置格式无法核验")
        return False

    if YANBOT_KEY not in node:
        print(f"{label} 未配置研Bot连接")
        return False

    entry = node[YANBOT_KEY]
    if not isinstance(entry, dict):
        print(f"{label} 配置格式无法核验")
        return False
    url = entry.get("url", "")
    disabled = entry.get("disabled", False)

    if url != YANBOT_URL:
        print(f"{label} 服务地址与正式地址不符")
        return False

    if disabled or entry.get("enabled") is False:
        print(f"{label} 连接已停用")
        return False

    print(f"{label} 地址已配置，尚未验证授权")
    return True


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def check_connectivity():
    """Unauthenticated checks never establish an MCP session."""
    request = urllib.request.Request(YANBOT_URL, method="GET", headers={
        "User-Agent": "yanbot-skill-check/2.0", "Accept": "text/event-stream",
    })
    try:
        with urllib.request.build_opener(NoRedirect).open(request, timeout=10):
            return "unexpected"
    except urllib.error.HTTPError as error:
        with error:
            challenge = error.headers.get("WWW-Authenticate", "")
            if error.code == 401:
                if ('resource_metadata="https://api.yanbot.tech/.well-known/oauth-protected-resource/mcp"'
                        in challenge and challenge.lower().startswith("bearer ")):
                    return "waiting"
                return "missing_metadata"
            return "unexpected"
    except OSError:
        return "unreachable"


def dashboard_receipt(port):
    """Report only locally observed evidence. No secrets or authenticated traffic."""
    if not 1 <= port <= 65535:
        return "unknown"
    request = urllib.request.Request(f"http://127.0.0.1:{port}/api/verification",
                                     headers={"X-Yanbot-Check": "1"})
    try:
        # Never route the loopback check through an environment proxy.
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect)
        with opener.open(request, timeout=3) as response:
            receipt = json.loads(response.read(1024))
        if (isinstance(receipt, dict) and receipt.get("level") in ("listed", "queried")
                and isinstance(receipt.get("at"), int) and 0 <= time.time() * 1000 - receipt["at"] < 900000):
            return receipt["level"]
    except (OSError, ValueError):
        pass
    return "unknown"


def main():
    parser = argparse.ArgumentParser(description="分开检查研Bot配置、授权挑战与本地仪表盘回执")
    parser.add_argument("--dashboard-port", type=int, help="检查正在运行的本机仪表盘近期验证回执")
    options = parser.parse_args()
    configured = [name for name, path, keys in get_platform_configs() if check_platform(name, path, keys)]
    print("已发现配置 " + ("、".join(configured) if configured else "无，未配置或无法识别"))
    print("未读取任何客户端的授权令牌，无法代替客户端核验其登录状态。")
    state = check_connectivity()
    print({
        "waiting": "正式入口可达，未认证探测收到 401，等待官网授权。",
        "missing_metadata": "入口可达，但 401 缺少正确的资源发现地址。",
        "unexpected": "入口响应不符合授权协议，请检查地址或网关状态。",
        "unreachable": "入口不可达，请检查网络。",
    }[state])
    if state != "waiting":
        return 1
    if options.dashboard_port is None:
        return 2 if configured else 1
    receipt = dashboard_receipt(options.dashboard_port)
    print({
        "listed": "本地仪表盘已授权并列出工具，尚未确认实际查询。",
        "queried": "本地仪表盘已授权、列出工具且有成功查询回执。",
        "unknown": "未取得唯一的近期仪表盘回执，请在本机页面授权并查询。",
    }[receipt])
    print("回执只反映当前仪表盘进程最近 15 分钟内的操作。其他客户端请分别实测。")
    return {"unknown": 2, "listed": 3, "queried": 0}[receipt]


if __name__ == "__main__":
    sys.exit(main())
