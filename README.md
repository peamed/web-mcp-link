# web-mcp-link

让 Claude / ChatGPT / Gemini 网页版直接操作你的电脑：读写文件、执行命令、调用 [Pi](https://pi.dev) 的 Skills 和扩展。

服务端跑在 Cloudflare Workers，本机 `web-mcp-link` 命令行向外连接，无需公网 IP 或端口映射。

```
网页版 AI ──HTTPS + OAuth──> Cloudflare Worker ──WebSocket──> 本机 CLI ──> Pi ──> 文件/命令
```

## 部署

```bash
pnpm setup          # 装依赖、生成默认策略
pnpm cf:login       # 登录 Cloudflare（设备码，支持无浏览器）
pnpm preflight      # 只读盘点账户资源
pnpm deploy:cf         # 免费套餐 + 无 R2
```

`pnpm deploy:cf` 会自动创建 KV、Durable Objects 并设置 `ADMIN_KEY`。

| 命令                  | 配置                  | 去掉的绑定                  | 适用              |
| --------------------- | --------------------- | --------------------------- | ----------------- |
| `pnpm deploy:cf`      | `wrangler.nor2.jsonc` | `send_email` + `r2_buckets` | 免费且无信用卡    |
| `pnpm deploy:cf:free` | `wrangler.free.jsonc` | `send_email`                | 免费套餐，有 R2   |
| `pnpm deploy:cf:full` | `wrangler.jsonc`      | 无                          | Workers Paid + R2 |

**域名**：不写入仓库。在本地 `.deploy.env` 设置 `CUSTOM_DOMAIN`（模板见 `.deploy.env.example`），部署时以 `--domain` 传入。**漏了会丢域名绑定。**

**Secret**：`ADMIN_KEY` 必填。改配置：`pnpm cf:secret`。

账号页「添加电脑」显示的命令可通过两个变量定制（部署时从 `.deploy.env` 读取并设为 Secret）：

| 变量                  | 作用              | 默认                       |
| --------------------- | ----------------- | -------------------------- |
| `CLI_COMMAND`         | 登录/启动命令前缀 | `web-mcp-link`             |
| `CLI_INSTALL_COMMAND` | 安装命令          | `pnpm add -g web-mcp-link` |

## 连接电脑

需要 [Pi](https://pi.dev) ≥ 0.99 与 Node ≥ 22.19。

```bash
pnpm cli login https://<服务地址> <设备密钥> --name <电脑名>
```

运行方式三选一：

| 方式     | 命令                       | 说明                           |
| -------- | -------------------------- | ------------------------------ |
| 前台     | `pnpm cli start`           | 调试用，关终端即断             |
| 后台服务 | `pnpm cli service install` | systemd / launchd，开机自启    |
| 后台进程 | `pnpm cli start -d`        | 不依赖 systemd，适合 WSL、容器 |

后台服务的管理：

```bash
pnpm cli service start|stop|restart|status
pnpm cli service uninstall     # 取消
```

后台进程的管理（WSL 用这个）：

```bash
pnpm cli start -d              # 后台启动
pnpm cli stop                  # 停止
pnpm cli status                # 状态含后台进程
pnpm cli logs [行数]           # 查看日志
```

> WSL 默认没有 systemd 用户会话，`pnpm cli service install` 会失败，请用 `pnpm cli start -d`。

设备密钥在账号页「我的电脑 → 添加电脑」生成。

Pi 可用 pnpm 或 npm 全局安装：

```bash
pnpm add -g --ignore-scripts @earendil-works/pi-coding-agent
```

## 网页版 AI 接入

账号页「连接网页版 AI」→ 选 Claude / ChatGPT / Gemini → 添加连接器 → 授权电脑。

- OAuth 地址：`https://<服务地址>/mcp`（推荐）
- 不支持 OAuth 的客户端：账号页生成 `https://<服务地址>/<密钥>/mcp`，身份验证选「无」

## 常用命令

```bash
pnpm cli status                # 状态（版本、Pi、连接、策略）
pnpm cli start                 # 前台运行
pnpm cli service install       # 后台服务 + 开机自启
pnpm cli service status        # 后台服务状态
pnpm cli service uninstall     # 取消后台服务
pnpm cli start -d              # 后台进程（WSL/无 systemd）
pnpm cli stop                  # 停止后台进程
pnpm cli logs                  # 后台进程日志
pnpm cli rename <名称>          # 改电脑名
pnpm cli login <地址> <密钥>    # 登录 / 换密钥
pnpm cli policy                # 查看命令策略
pnpm cli policy init           # 生成策略配置
pnpm cli ui                    # 本机配置界面（浏览器打开）
pnpm cli ui --port 3200 --open # 指定端口并自动打开浏览器
```

开发：

```bash
pnpm lint && pnpm typecheck && pnpm test
pnpm lint:fix                  # 自动修格式
```

排查：

```bash
pnpm cf:tail                    # 线上日志
pnpm cf:list                    # 当前部署
pnpm cli logs                   # 后台进程日志（.tmp/logs/bg.log）
pnpm wr <任意 wrangler 命令>     # 其他 wrangler 操作
```

## 本机配置界面

不想敲命令时，用浏览器配置：

```bash
pnpm cli ui --open
```

页面里可以：登录（服务地址、设备密钥、电脑名称）、查看连接状态与 Pi、启动/停止后台进程、
开机自启、编辑命令策略、导出/导入配置文件。只监听 `127.0.0.1`，接口带随机 token，其他网页无法调用。

### 团队分发包（自带 Node）

```bash
node packages/cli/build.ts --bundle --target windows   # 只生成 Windows 分发包
node packages/cli/build.ts --bundle --target wsl       # 只生成 WSL 分发包
```

生成 `packages/cli/dist/windows/` 或 `packages/cli/dist/wsl/`，含 `node`、`main.js`、
`启动配置界面.cmd`（WSL 为 `.sh`）。团队用户解压后双击「启动配置界面」即可，**无需安装 Node**。
`--target` 不写时只构建当前平台；`--target all` 才两个平台都生成。
分发包里的 Node 默认从 nodejs.org 下载；也可以指定本地运行时：

```bash
node packages/cli/build.ts --bundle --target windows \
  --node-win "/mnt/d/Program Files/Node/node.exe"
```

### 单文件可执行（Node SEA）

```bash
node packages/cli/build.ts --sea --target windows   # dist/sea/windows/web-mcp-link.exe
node packages/cli/build.ts --sea --target wsl       # dist/sea/wsl/web-mcp-link
```

每个平台单独生成一个可执行文件（内含 Node 与 CLI），同样带双击启动器，无需安装 Node。
在 WSL 里构建 Windows 单文件时，用 `--node-win` 指定 Windows 的 `node.exe`，blob 会由它自己生成
（Node 版本必须与目标二进制一致）。

配置保存在用户目录 `~/.web-mcp-link/`（Windows：`%USERPROFILE%\.web-mcp-link\`）。
运行时仍需本机安装 Pi（https://pi.dev）。

## 多账号（profile）

一台机器可以同时属于多个账号，例如主账号用于自己、另开一个只给 agent 用。每个 profile 的配置、日志、后台服务互相独立，可同时运行。

```bash
# 主账号（默认 profile）
pnpm cli login <服务地址> <主账号设备密钥>
pnpm cli start -d

# agent 账号（独立 profile）
pnpm cli --profile agent login <服务地址> <agent账号设备密钥>
pnpm cli --profile agent start -d
```

`--profile <名称>` 也可用环境变量 `WEB_MCP_LINK_PROFILE`。名称只能是小写字母、数字、`-`、`_`。

| 项       | 默认 profile                  | 具名 profile                                  |
| -------- | ----------------------------- | --------------------------------------------- |
| 配置     | `~/.web-mcp-link/config.json` | `~/.web-mcp-link/profiles/<名称>/config.json` |
| 命令策略 | `~/.web-mcp-link/policy.json` | 同目录；不存在时沿用默认 profile 的           |
| 日志     | `.tmp/logs/default/`          | `.tmp/logs/<名称>/`                           |
| 后台服务 | `web-mcp-link`                | `web-mcp-link-<名称>`                         |

```bash
pnpm cli --profile agent status          # 查看该 profile 状态
pnpm cli --profile agent stop            # 停止
pnpm cli --profile agent logs            # 日志
pnpm cli --profile agent policy          # 该 profile 的策略
pnpm cli --profile agent service install # 独立的后台服务
```

每个 profile 有独立的 deviceId，因此在账号页显示为不同的电脑。

## Pi 的 MCP 与 Skill

网页 AI 通过 `call` 只能用 Pi 已经装好的东西。给 Pi 装 MCP 服务器或 Skill 后，**重启 CLI** 才会生效：

```bash
pnpm cli stop && pnpm cli start -d
```

MCP（配置 `~/.pi/agent/mcp.json`）：

```bash
pi mcp add filesystem -- npx -y @modelcontextprotocol/server-filesystem ~/projects
pi mcp add docs --url https://example.com/mcp --bearer-token-env-var DOCS_TOKEN
pi mcp list
```

默认 `exposure` 是 `codemode`，工具对模型不可见。要让网页 AI 直接调用，在条目里加 `"exposure": "direct"`。

Skill（目录含 `SKILL.md`）：

```bash
mkdir -p ~/.pi/agent/skills/my-skill   # 用户级
# 或 <项目>/.pi/skills/my-skill        # 项目级，需要项目信任，SDK 场景通常不生效
```

装好后 `open_session` 会列出 Skills，`list_capabilities` 会列出 MCP 工具（名称为 `mcp__<服务器>__<工具>`）。

## 命令策略

`run` 默认拦截破坏性命令。配置在 `~/.web-mcp-link/policy.json`，改完立即生效。

```jsonc
// 黑名单（默认）
{ "enabled": true, "allowlistMode": false, "allow": [], "deny": ["rm\\s+-rf?\\s+/"] }

// 白名单（最安全）
{ "enabled": true, "allowlistMode": true, "allow": ["^git ", "^npm ", "^ls "], "deny": [] }

// 禁用命令
{ "enabled": false, "allowlistMode": false, "allow": [], "deny": [] }
```

黑名单不是沙箱。真正的边界是：只授权信任的目录 + 长 ADMIN_KEY + 必要时用白名单。

## 账号管理

用管理脚本（读取本地 `.deploy.env`）：

```bash
pnpm admin list                  # 列出用户
pnpm admin create <用户名>        # 建用户，输出初始密码
pnpm admin reset <用户>           # 重置密码
pnpm admin show <用户>            # 看电脑与授权应用
pnpm admin disable <用户>         # 禁用（设备立即断开）
pnpm admin enable <用户>          # 启用
pnpm admin delete <用户>          # 删除（需输入 yes 确认）
```

`<用户>` 可以填用户名或 16 位用户 ID。也可以在浏览器打开 `https://<服务地址>/admin`。

重置密码后，用户下次登录必须先修改密码才能创建设备密钥。

## 功能限制

`--nor2` 部署使用 Cloudflare KV（`TRANSFER_KV`）替代 R2 进行临时文件传输，无需绑卡，单文件上限 **25 MB**（R2 部署为 50 MB），文件保留 24 小时自动过期。其余功能（读写文件、`run`、读图、Skills、Pi 委派、OAuth）正常。

## 配置位置

| 文件                        | 路径                          | 入库 |
| --------------------------- | ----------------------------- | ---- |
| 登录配置                    | `~/.web-mcp-link/config.json` | 否   |
| 命令策略                    | `~/.web-mcp-link/policy.json` | 否   |
| 日志与任务输出              | `.tmp/logs/`                  | 否   |
| 部署凭据（ADMIN_KEY、域名） | `.deploy.env`                 | 否   |
| 部署凭据模板                | `.deploy.env.example`         | 是   |

## 出处与致谢

派生自 **cr-zhichen/pi-bridge**（MIT，起点 `c0f0ba2` / v0.12.1）。架构、协议、OAuth 均来自上游，本仓库只做命名统一、命令策略、部署简化、无 R2 降级。详见 [NOTICE.md](NOTICE.md) 与 [CHANGES.md](CHANGES.md)。

上游只作对照，不合并：

```bash
git fetch upstream
git diff upstream/main HEAD -- <文件>
```

## 许可证

[MIT](LICENSE) — 原始版权声明 `Copyright (c) 2026 cr-zhichen` 依许可证要求保留。
