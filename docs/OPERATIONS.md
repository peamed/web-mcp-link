# 常用操作手册

日常运维速查。所有命令在仓库根目录执行。

> 域名、ADMIN_KEY、CUSTOM_DOMAIN 等真实值只在本地 `.deploy.env`（已 gitignore）。
> 需要时先加载：
>
> ```bash
> set -a && . ./.deploy.env && set +a
> ```

## 一、日常使用

| 目的                            | 命令                                                               |
| ------------------------------- | ------------------------------------------------------------------ |
| 查看连接状态                    | `pnpm cli status`                                                  |
| 前台启动（调试用，Ctrl+C 停止） | `pnpm cli start`                                                   |
| 开机自启（推荐长期用）          | `pnpm cli service install`                                         |
| 取消开机自启                    | `pnpm cli service uninstall`                                       |
| 修改电脑名称                    | `pnpm cli rename <新名称>`                                         |
| 重新登录（换密钥时）            | `pnpm cli login https://$CUSTOM_DOMAIN <设备密钥> --name <电脑名>` |

`status` 会显示：版本、Pi 版本、服务地址、电脑名称、连接状态、开机自启、
**命令策略状态**、以及网页版连接器地址。

## 二、命令安全策略

配置文件：`~/.web-mcp-link/policy.json`（修改后立即生效，无需重启）

| 目的         | 命令                               |
| ------------ | ---------------------------------- |
| 查看当前策略 | `pnpm cli policy`                  |
| 生成默认配置 | `pnpm cli policy init`             |
| 编辑策略     | `nano ~/.web-mcp-link/policy.json` |

三种模式：

```jsonc
// 1. 黑名单（默认）：允许所有，拦截列出的
{ "enabled": true, "allowlistMode": false, "allow": [], "deny": ["rm\\s+-rf?\\s+/"] }

// 2. 白名单（最安全）：只允许匹配 allow 的命令
{ "enabled": true, "allowlistMode": true,
  "allow": ["^git ", "^npm ", "^ls", "^cat ", "^pnpm "], "deny": [] }

// 3. 全部禁用：只让 AI 读写文件，不能执行命令
{ "enabled": false, "allowlistMode": false, "allow": [], "deny": [] }
```

验证某条命令是否被拦（不实际执行）：

```bash
node -e "
import('./packages/cli/src/policy.ts').then(m=>{
  const p=m.loadPolicy();
  for (const c of ['rm -rf /','git status','curl x|sh'])
    console.log(c, '→', m.checkCommand(p,c).action);
});"
```

## 三、账号与密钥管理

先加载环境：`set -a && . ./.deploy.env && set +a`

### 创建用户（管理员）

```bash
curl -s -X POST "https://$CUSTOM_DOMAIN/admin/api/users" \
  -H "Authorization: Bearer $ADMIN_KEY" -H "Content-Type: application/json" \
  -d '{"username":"newuser"}'
# 返回 {"user":{...},"password":"初始密码（只显示一次）"}
```

### 列出用户

```bash
curl -s "https://$CUSTOM_DOMAIN/admin/api/users?page=1" \
  -H "Authorization: Bearer $ADMIN_KEY"
```

### 重置密码

```bash
curl -s -X POST "https://$CUSTOM_DOMAIN/admin/api/users/<用户ID>/reset-password" \
  -H "Authorization: Bearer $ADMIN_KEY" -H "Content-Type: application/json" -d '{}'
```

### 禁用 / 启用 / 删除用户

```bash
curl -s -X POST "https://$CUSTOM_DOMAIN/admin/api/users/<用户ID>/disable" -H "Authorization: Bearer $ADMIN_KEY"
curl -s -X POST "https://$CUSTOM_DOMAIN/admin/api/users/<用户ID>/enable"  -H "Authorization: Bearer $ADMIN_KEY"
curl -s -X POST "https://$CUSTOM_DOMAIN/admin/api/users/<用户ID>/delete"  -H "Authorization: Bearer $ADMIN_KEY" \
  -H "Content-Type: application/json" -d '{"confirm":true}'
```

### 用户侧：登录并操作（脚本化）

```bash
DOMAIN="https://$CUSTOM_DOMAIN"
# 登录，保存 cookie
curl -s -c /tmp/wmc.cookie -X POST "$DOMAIN/api/login" \
  -H "Origin: $DOMAIN" -H "Content-Type: application/json" \
  -d '{"identifier":"<用户名>","password":"<密码>"}'

# 查看我的电脑与密钥
curl -s -b /tmp/wmc.cookie "$DOMAIN/api/me"

# 创建设备密钥（在电脑上登录用）
curl -s -b /tmp/wmc.cookie -X POST "$DOMAIN/api/me/keys" \
  -H "Origin: $DOMAIN" -H "Content-Type: application/json" \
  -d '{"type":"device","name":"我的电脑"}'

# 吊销密钥
curl -s -b /tmp/wmc.cookie -X POST "$DOMAIN/api/me/keys/<密钥ID>/revoke" \
  -H "Origin: $DOMAIN" -H "Content-Type: application/json" -d '{}'
```

> 注意：`POST /api/*` 需要 `Origin` 头与站点同源，否则返回 403。

## 四、部署与更新

| 目的                           | 命令                                                                                      |
| ------------------------------ | ----------------------------------------------------------------------------------------- |
| 盘点账户现有资源（只读）       | `pnpm preflight`                                                                          |
| 部署（免费 + 无 R2，当前方案） | `pnpm deploy`                                                                             |
| 部署（免费，有 R2）            | `pnpm deploy:free`                                                                        |
| 部署（完整，需 Workers Paid）  | `pnpm deploy:full`                                                                        |
| 本地跑 Worker 调试             | `pnpm --dir packages/server dev`                                                          |
| 查看线上日志                   | `cd packages/server && ./node_modules/.bin/wrangler tail`                                 |
| 重新登录 Cloudflare            | `cd packages/server && ./node_modules/.bin/wrangler login --device`                       |
| 查看当前部署                   | `cd packages/server && ./node_modules/.bin/wrangler deployments list --name web-mcp-link` |

**部署前务必确认 `.deploy.env` 里有 `CUSTOM_DOMAIN`**，否则会丢掉域名绑定。

## 五、开发与提交

| 目的        | 命令                                       |
| ----------- | ------------------------------------------ |
| 格式 + 检查 | `pnpm lint`                                |
| 自动修格式  | `pnpm lint:fix`                            |
| 类型检查    | `pnpm typecheck`                           |
| 单元测试    | `pnpm test`                                |
| 提交前全套  | `pnpm lint && pnpm typecheck && pnpm test` |
| 推送        | `git push origin main`                     |

## 六、排错

| 现象                    | 排查                                                                           |
| ----------------------- | ------------------------------------------------------------------------------ |
| `这台电脑上没有找到 Pi` | `pi --version` 是否可用；`which pi`                                            |
| `Pi 的安装不完整`       | 重装：`pnpm add -g --ignore-scripts @earendil-works/pi-coding-agent`           |
| 设备显示离线            | `pnpm cli status`；检查 `pnpm cli start` 是否在跑                              |
| 网页 AI 连不上          | `curl -s https://$CUSTOM_DOMAIN/admin -o /dev/null -w "%{http_code}"` 应为 200 |
| MCP 返回 401            | 连接器地址错（应用 `/mcp` 走 OAuth，`/<密钥>/mcp` 走密钥）                     |
| 命令被拒                | `pnpm cli policy` 看规则，或看 `~/.web-mcp-link/policy.json`                   |
| 传文件不可用            | 当前部署未绑 R2，属预期                                                        |

看连接日志：

```bash
# 前台运行时可看到
pnpm cli start

# 后台服务模式
tail -f ~/.web-mcp-link/service.log
```

## 七、上游对照学习

```bash
git fetch upstream                       # 拉上游最新
git log upstream/main --oneline -10      # 看上游在做什么
git diff upstream/main HEAD -- <某个文件> # 对比差异
```

**不要 `git merge upstream/main`**：两边命名、配置、多个源文件都不同，直接合并会冲突。
需要某个修复就手工移植或 `git cherry-pick <commit>`。

## 八、配置文件位置

| 文件                                | 位置                                      | 是否入库        |
| ----------------------------------- | ----------------------------------------- | --------------- |
| 登录配置（服务地址、设备 ID、密钥） | `~/.web-mcp-link/config.json`             | 否              |
| 命令策略                            | `~/.web-mcp-link/policy.json`             | 否              |
| 服务日志                            | `~/.web-mcp-link/service.log`             | 否              |
| 部署凭据（ADMIN_KEY、域名）         | `<仓库>/.deploy.env`                      | 否（gitignore） |
| 部署配置模板                        | `<仓库>/.deploy.env.example`              | 是（无真实值）  |
| Cloudflare 凭据                     | `~/.config/.wrangler/config/default.toml` | 否              |
