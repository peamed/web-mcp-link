# web-mcp-link

让 Claude / ChatGPT / Gemini 网页版直接操作你的电脑：读写文件、执行命令、调用 [Pi](https://pi.dev) 的 Skills 和扩展。

服务端跑在 Cloudflare Workers，本机 `web-mcp-link` 命令行向外连接，无需公网 IP 或端口映射。

```
网页版 AI ──HTTPS + OAuth──> Cloudflare Worker ──WebSocket──> 本机 CLI ──> Pi ──> 文件/命令
```

## 部署

```bash
pnpm setup                                          # 装依赖、生成默认策略
cd packages/server && ./node_modules/.bin/wrangler login --device && cd ../..
pnpm preflight                                      # 只读盘点账户资源
pnpm deploy                                         # 免费套餐 + 无 R2
```

`pnpm deploy` 会自动创建 KV、Durable Objects 并设置 `ADMIN_KEY`。

| 命令               | 配置                  | 去掉的绑定                  | 适用              |
| ------------------ | --------------------- | --------------------------- | ----------------- |
| `pnpm deploy`      | `wrangler.nor2.jsonc` | `send_email` + `r2_buckets` | 免费且无信用卡    |
| `pnpm deploy:free` | `wrangler.free.jsonc` | `send_email`                | 免费套餐，有 R2   |
| `pnpm deploy:full` | `wrangler.jsonc`      | 无                          | Workers Paid + R2 |

**域名**：不写入仓库。在本地 `.deploy.env` 设置 `CUSTOM_DOMAIN`（模板见 `.deploy.env.example`），部署时以 `--domain` 传入。**漏了会丢域名绑定。**

**Secret**：`ADMIN_KEY` 必填。改配置：`cd packages/server && ./node_modules/.bin/wrangler secret put ADMIN_KEY`。

## 连接电脑

需要 [Pi](https://pi.dev) ≥ 0.99 与 Node ≥ 22.19。

```bash
pnpm cli login https://<服务地址> <设备密钥> --name <电脑名>
pnpm cli start                 # 前台运行
pnpm cli service install       # 开机自启（长期用）
```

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
pnpm cli service install       # 开机自启
pnpm cli service uninstall     # 取消自启
pnpm cli rename <名称>          # 改电脑名
pnpm cli login <地址> <密钥>    # 登录 / 换密钥
pnpm cli policy                # 查看命令策略
pnpm cli policy init           # 生成策略配置
```

开发：

```bash
pnpm lint && pnpm typecheck && pnpm test
pnpm lint:fix                  # 自动修格式
```

排查：

```bash
cd packages/server && ./node_modules/.bin/wrangler tail         # 线上日志
cd packages/server && ./node_modules/.bin/wrangler deployments list --name web-mcp-link
tail -f ~/.web-mcp-link/service.log                             # 本机服务日志
```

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

管理员（`ADMIN_KEY`）通过 API 操作用户：

```bash
set -a && . ./.deploy.env && set +a

# 建用户，返回初始密码（只显示一次）
curl -s -X POST "https://$CUSTOM_DOMAIN/admin/api/users" \
  -H "Authorization: Bearer $ADMIN_KEY" -H "Content-Type: application/json" \
  -d '{"username":"newuser"}'

# 重置密码
curl -s -X POST "https://$CUSTOM_DOMAIN/admin/api/users/<用户ID>/reset-password" \
  -H "Authorization: Bearer $ADMIN_KEY" -H "Content-Type: application/json" -d '{}'
```

也可以在浏览器打开 `https://<服务地址>/admin` 操作。

## 功能限制

当前 `--nor2` 部署未绑定 R2，临时文件传输不可用：

`create_upload`、`get_download_link`、`expire_file` 会返回提示。其余功能（读写文件、`run`、读图、Skills、Pi 委派、OAuth）正常。

## 配置位置

| 文件                        | 路径                          | 入库 |
| --------------------------- | ----------------------------- | ---- |
| 登录配置                    | `~/.web-mcp-link/config.json` | 否   |
| 命令策略                    | `~/.web-mcp-link/policy.json` | 否   |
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
