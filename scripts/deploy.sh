#!/usr/bin/env bash
# 纯 CLI 部署 web-mcp-link 到 Cloudflare Workers，无需打开后台。
#
# 用法：
#   ./scripts/deploy.sh              # 使用默认配置（含邮件绑定，需 Workers Paid）
#   ./scripts/deploy.sh --free       # 免费套餐配置（去掉邮件绑定）
#   ./scripts/deploy.sh --nor2       # 不启用 R2（无绑卡），去掉临时文件传输
#
# 前提：已登录 wrangler（本脚本会检查并提示）
set -euo pipefail
cd "$(dirname "$0")/.."

SERVER_DIR="packages/server"
WRANGLER="$PWD/$SERVER_DIR/node_modules/.bin/wrangler"
CONFIG="wrangler.jsonc"

if [ ! -x "$WRANGLER" ]; then
  echo "❌ 未找到 wrangler，请先运行：pnpm --dir $SERVER_DIR install" >&2
  exit 1
fi

for arg in "$@"; do
  case "$arg" in
    --free) CONFIG="wrangler.free.jsonc" ;;
    --nor2) CONFIG="wrangler.nor2.jsonc" ;;
    -h|--help)
      sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) echo "未知参数：$arg" >&2; exit 1 ;;
  esac
done

echo "=== web-mcp-link 部署 ==="
echo "配置：$SERVER_DIR/$CONFIG"
echo

# 1. 检查登录状态
if ! "$WRANGLER" whoami 2>&1 | grep -q "You are not authenticated"; then
  echo "✅ 已登录 Cloudflare"
else
  echo "⚠️  尚未登录。请在终端执行（支持无浏览器环境）："
  echo
  echo "    cd $SERVER_DIR && ./node_modules/.bin/wrangler login --device"
  echo
  echo "    或使用 API Token（完全无交互）："
  echo "    export CLOUDFLARE_API_TOKEN=<你的 token>"
  echo "    export CLOUDFLARE_ACCOUNT_ID=<你的 account id>"
  echo
  echo "登录后重新运行本脚本。"
  exit 1
fi

# 2. 准备 ADMIN_KEY
if [ -f .deploy.env ]; then
  # shellcheck disable=SC1091
  source .deploy.env
fi
if [ -z "${ADMIN_KEY:-}" ]; then
  ADMIN_KEY="$(openssl rand -base64 32 | tr -d '/+=' | head -c 48)"
  printf 'ADMIN_KEY=%s\n' "$ADMIN_KEY" > .deploy.env
  chmod 600 .deploy.env
  echo "已生成 ADMIN_KEY 并保存到 .deploy.env"
fi

# 3. 部署（KV / R2 / Durable Objects 自动创建）
echo
echo "部署中（首次会自动创建 KV、R2 存储桶和 Durable Objects）..."
cd "$SERVER_DIR"
# 自定义域名只留在本地，不写进仓库
DOMAIN_ARGS=()
if [ -n "${CUSTOM_DOMAIN:-}" ]; then
  DOMAIN_ARGS=(--domain "$CUSTOM_DOMAIN")
  echo "自定义域名：$CUSTOM_DOMAIN"
else
  echo "未配置 CUSTOM_DOMAIN，仅使用 workers.dev 地址"
fi

DEPLOY_OUT="$("$WRANGLER" deploy -c "$CONFIG" ${DOMAIN_ARGS[@]+"${DOMAIN_ARGS[@]}"} 2>&1)" || {
  echo "$DEPLOY_OUT" >&2
  if echo "$DEPLOY_OUT" | grep -qi "send_email\|paid plan\|email"; then
    echo
    echo "💡 检测到邮件绑定相关错误。免费套餐请改用："
    echo "    ./scripts/deploy.sh --free"
  fi
  if echo "$DEPLOY_OUT" | grep -qi "r2.*not enabled\|enable R2"; then
    echo
    echo "💡 R2 需要先在后台启用一次（一次性操作，之后全用 CLI）："
    echo "    https://dash.cloudflare.com → R2 → Enable"
  fi
  exit 1
}
echo "$DEPLOY_OUT"

cd - > /dev/null

# 4. 设置 ADMIN_KEY 为 Secret
echo
echo "设置 ADMIN_KEY 为 Secret..."
printf '%s' "$ADMIN_KEY" | (cd "$SERVER_DIR" && "$WRANGLER" secret put ADMIN_KEY -c "$CONFIG")

# 账号页「添加电脑」显示的命令提示（可选）：源码运行与 npm 安装的命令不同
for name in CLI_COMMAND CLI_INSTALL_COMMAND CLI_PROJECT_PATH; do
  value="${!name:-}"
  if [ -n "$value" ]; then
    printf '%s' "$value" | (cd "$SERVER_DIR" && "$WRANGLER" secret put "$name" -c "$CONFIG" >/dev/null)
    echo "已设置 $name"
  fi
done

# 5. 提取 Worker 地址（只用本地变量，不读仓库配置）
if [ -n "${CUSTOM_DOMAIN:-}" ]; then
  WORKER_URL="https://$CUSTOM_DOMAIN"
else
  WORKER_URL="$(echo "$DEPLOY_OUT" | grep -oE 'https://[a-zA-Z0-9._-]+\.workers\.dev' | head -1)"
fi

echo
echo "✅ 部署完成"
echo
echo "   服务地址：${WORKER_URL:-（见上方输出）}"
echo "   ADMIN_KEY：$ADMIN_KEY（已保存到 .deploy.env）"
echo
echo "=== 下一步 ==="
echo "1. 创建用户：pnpm admin create <用户名>"
echo "2. 用户登录后添加电脑，拿到设备密钥"
echo "3. 本机连接："
echo "     pnpm cli login ${WORKER_URL:-<服务地址>} <设备密钥>"
echo "     pnpm cli start"
