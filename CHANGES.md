# web-mcp-link 改造说明

本项目是 [cr-zhichen/web-mcp-link](https://github.com/cr-zhichen/web-mcp-link) 的本地改造副本，保留原仓库全部功能，并针对个人使用场景做了**安全加固**与**部署简化**。

- 上游：`origin` 指向 `https://github.com/cr-zhichen/web-mcp-link.git`
- 当前基于：`c0f0ba2`（v0.12.1）
- 目标部署：Cloudflare Workers（沿用原架构，免费套餐）

## 改造内容

### 1. 命令安全策略（安全加固）

**问题**：web-mcp-link 默认让网页版 AI 运行任意 shell 命令，没有任何限制（Pi 本身没有权限弹窗机制，而项目未内置防护）。

**方案**：新增内置命令策略层，在 Pi 扩展钩子**之前**拦截 `run` 调用。

| 文件                              | 改动                                                               |
| --------------------------------- | ------------------------------------------------------------------ |
| `packages/cli/src/policy.ts`      | 新增。策略加载/检查/初始化，配置文件 `~/.web-mcp-link/policy.json` |
| `packages/cli/src/bridge.ts`      | 在 `run()` 中接入 `checkCommand()`                                 |
| `packages/cli/src/main.ts`        | 新增 `web-mcp-link policy [init]` 命令；`status` 展示策略状态      |
| `packages/cli/src/policy.test.ts` | 新增 5 个单元测试                                                  |

**策略配置**（`~/.web-mcp-link/policy.json`）：

```json
{
	"enabled": true,
	"allowlistMode": false,
	"allow": [],
	"deny": [
		"rm\\s+-rf?\\s+/(?:\\s|$)",
		":\\(\\)\\s*\\{\\s*:\\|\\s*:\\s*&\\s*\\};?:",
		"mkfs\\.",
		"dd\\s+if=.*of=/dev/"
	]
}
```

- `enabled: false` → 禁用所有命令执行
- `allowlistMode: true` + `allow` → 只允许匹配白名单的命令（最安全）
- `deny` → 黑名单正则，命中即拒绝（不区分大小写）

**用法**：

```bash
web-mcp-link policy          # 查看当前策略
web-mcp-link policy init     # 生成默认配置文件
web-mcp-link status          # 查看策略状态
```

修改配置后**无需重启**，下一次 `run` 调用即生效。

> ⚠️ 黑名单不是沙箱，只是辅助防线。真正的安全边界是：只授权信任的目录 + 长 token + 必要时关闭命令执行或启用白名单模式。

### 2. 部署与开发脚本（部署简化）

| 脚本                | 作用                                         |
| ------------------- | -------------------------------------------- |
| `scripts/check.sh`  | 环境检查：Node / pnpm / Pi / Wrangler        |
| `scripts/setup.sh`  | 首次初始化：安装依赖、生成默认策略、环境检查 |
| `scripts/dev.sh`    | 本地一键启动 Worker + CLI                    |
| `scripts/deploy.sh` | 纯 CLI 部署到 Cloudflare，无需打开后台       |

```bash
./scripts/setup.sh                    # 首次初始化
./scripts/check.sh                    # 检查环境
./scripts/dev.sh status               # 本地启动 Worker 后运行 CLI
./scripts/deploy.sh --free            # 纯 CLI 部署（免费套餐）
```

### 3. 纯 CLI 部署（部署简化）

**背景**：原流程要求在 Cloudflare 控制台点击 Import a repository、配构建目录、加 Secret。

**方案**：新增 `scripts/deploy.sh` 与 `packages/server/wrangler.free.jsonc`。

关键事实（已用 wrangler 4.164.0 实测）：

- `wrangler deploy` 的 `--x-provision` 与 `--x-auto-create` **默认均为 true**，因此
  `wrangler.jsonc` 里没有 id 的 `OAUTH_KV` 和没有 bucket_name 的 `TRANSFER_FILES`
  会在部署时**自动创建**，无需先在后台建资源。
- `wrangler login --device` 支持 OAuth 设备授权流，适合 WSL / 无浏览器 / SSH 环境。
- 也可以用 `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` 完全无交互。

**两个可跳过付费/绑卡项的部署变体**：

| 配置                  | 去掉的绑定                  | 适用场景                        |
| --------------------- | --------------------------- | ------------------------------- |
| `wrangler.jsonc`      | 无                          | 已开通 Workers Paid + R2        |
| `wrangler.free.jsonc` | `send_email`                | 免费套餐（仍有 R2）             |
| `wrangler.nor2.jsonc` | `send_email` + `r2_buckets` | **免费且没有信用卡**，不启用 R2 |

`--nor2` 是为「想用但无法开通 R2」的情况准备的：R2 订阅要求绑定支付方式，
没有信用卡就无法开通。此变体去掉文件传输能力，其余功能完整。

配套的代码降级（本仓库新增）：

- `src/mcp.ts`：`registerTransferTools` 接受 `R2Bucket | undefined`；
  未绑定时注册三个占位工具，调用返回明确提示而非运行时报错。
- `src/transfers.ts`：`/transfers` 路由与下载处理在缺少桶时返回 404。
- 结果：`create_upload` / `get_download_link` / `expire_file` 不可用，
  读写文件、`run`、`call`、Skills、Pi 委派、OAuth 全部正常。

> 应用自己的 `/admin` 页面仍要在浏览器打开一次来创建用户——那是 web-mcp-link 的页面，
> 不是 Cloudflare 后台。

### 实际部署记录

2026-12-04 用 `--nor2` 部署，Worker 与项目统一命名为 **web-mcp-link**。

部署细节（账户、域名、KV 命名空间 ID、ADMIN_KEY）**只保存在本地**，不写入仓库：

- `.deploy.env`（已 gitignore）保存 `ADMIN_KEY` 与 `CUSTOM_DOMAIN`
- 模板见 `.deploy.env.example`

上线后实测（地址用占位符表示）：

```text
GET  /                                       302 → /account
GET  /admin                                  200
GET  /.well-known/oauth-authorization-server 200（issuer 与访问域名一致）
POST /mcp（无令牌）                           401
```

## 验证结果

```text
biome check ........... 54 files, no fixes
typecheck ............. CLI + Server 通过
node --test ........... 17 tests, 17 pass, 0 fail
wrangler dry-run ...... 默认配置与 --free 配置均通过（gzip 243 KB）
Pi 兼容性 ............. Pi 1.7.0 下 11 个工具通过
```

## 保留的上游工作流

```bash
# 本地运行 Worker
pnpm --dir packages/server dev

# 从源码运行 CLI
node packages/cli/src/main.ts <命令>

# 部署（需先登录 Cloudflare）
pnpm --dir packages/server run deploy

# 同步上游改动
git fetch origin
git merge origin/main
```

## 后续可选项（尚未实现）

- 接 DSH：把 `delegate` 从本机 Pi 换成驱动 DSH SDK
- 去掉 Pi 依赖：让工具层直接实现文件/命令操作
- 严格目录授权：给 `run` 和 `call` 增加工具级目录白名单
- elicitation 确认：危险命令执行前向网页 AI 发起确认请求
