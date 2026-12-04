#!/usr/bin/env bash
# 部署前预检查：盘点账户现有资源，避免与已有配置冲突。
# 只读操作，不会创建或修改任何东西。
set -uo pipefail
cd "$(dirname "$0")/.."

SERVER_DIR="packages/server"
W="$PWD/$SERVER_DIR/node_modules/.bin/wrangler"
WORKER_NAME="web-mcp-link"

if [ ! -x "$W" ]; then
  echo "❌ 未找到 wrangler，请先运行：pnpm --dir $SERVER_DIR install" >&2
  exit 1
fi

cd "$SERVER_DIR"

echo "=== Cloudflare 账户预检查 ==="
echo

# 1. 登录状态
WHO="$("$W" whoami 2>&1)"
if echo "$WHO" | grep -q "You are not authenticated"; then
  echo "❌ 尚未登录。先执行："
  echo "    cd $SERVER_DIR && ./node_modules/.bin/wrangler login --device"
  exit 1
fi
echo "$WHO" | grep -v "WARNING\|Proxy environment\|^$" | head -12

echo
echo "--- 现有资源盘点 ---"

# 2. Worker 是否已存在
echo
echo "[Worker: $WORKER_NAME]"
DEPLOY="$("$W" deployments list --name "$WORKER_NAME" 2>&1)"
if echo "$DEPLOY" | grep -qiE "not found|does not exist|10007"; then
  echo "  ✅ 不存在，可以安全创建"
else
  echo "  ⚠️  已存在同名 Worker！部署会覆盖它。"
  echo "$DEPLOY" | grep -v "WARNING\|Proxy environment" | head -12 | sed 's/^/     /'
fi

# 3. KV 命名空间
echo
echo "[KV 命名空间]"
KV="$("$W" kv namespace list 2>&1)"
if echo "$KV" | grep -q "OAUTH_KV"; then
  echo "  ⚠️  已存在名为 OAUTH_KV 的命名空间（部署会复用它或新建，请确认）"
  echo "$KV" | grep -i "OAUTH_KV" | head -5 | sed 's/^/     /'
else
  echo "  ✅ 未发现 OAUTH_KV，部署时将自动创建"
fi
echo "  账户现有命名空间数：$(echo "$KV" | grep -c '"id"' 2>/dev/null || echo 0)"

# 4. R2 存储桶
echo
echo "[R2 存储桶]"
R2="$("$W" r2 bucket list 2>&1)"
if echo "$R2" | grep -qiE "no buckets|does not exist"; then
  echo "  ✅ 暂无存储桶或 R2 未启用"
elif echo "$R2" | grep -qiE "not enabled|enable R2|10042|permission"; then
  echo "  ⚠️  R2 可能未启用。需要先在后台启用一次："
  echo "     https://dash.cloudflare.com → R2 → Enable"
  echo "$R2" | head -6 | sed 's/^/     /'
else
  echo "  ℹ️  现有存储桶："
  echo "$R2" | grep -v "WARNING\|Proxy environment" | head -15 | sed 's/^/     /'
  echo "  （部署时会自动创建 TRANSFER_FILES 对应的桶）"
fi

# 5. Durable Objects
echo
echo "[Durable Objects]"
DO="$("$W" deployments status --name "$WORKER_NAME" 2>&1)"
echo "  ℹ️  DO 由 migrations 自动创建，无需手动配置"
echo "     类：Registry、UserHub（SQLite 存储）"

echo
echo "--- 账户级注意事项 ---"
echo "  • Durable Objects（SQLite 版）免费套餐可用"
echo "  • R2 需在后台启用一次（产品开通要求）"
echo "  • send_email 绑定需 Workers Paid；免费套餐请用：./scripts/deploy.sh --free"

echo
echo "=== 检查完成 ==="
echo "确认无冲突后执行："
echo "    ./scripts/deploy.sh --free    # 免费套餐"
echo "    ./scripts/deploy.sh           # 已开通 Workers Paid"
