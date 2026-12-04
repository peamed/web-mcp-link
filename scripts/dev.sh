#!/usr/bin/env bash
# 本地开发一键启动：同时运行 Worker（本地模式）和 CLI。
# 用法：./scripts/dev.sh [cli 参数，例如 login/status]
set -euo pipefail
cd "$(dirname "$0")/.."

if ! command -v pnpm > /dev/null 2>&1; then
  echo "❌ 需要 pnpm" >&2
  exit 1
fi

# 检查是否已登录（config 存在）
if [ ! -f "$HOME/.web-mcp-link/config.json" ]; then
  echo "尚未登录。请先运行："
  echo "  pnpm --dir packages/server dev     # 另开一个终端启动本地 Worker"
  echo "  node packages/cli/src/main.ts login http://127.0.0.1:8787 <密钥>"
  exit 1
fi

PIDS=""
cleanup() {
  if [ -n "$PIDS" ]; then
    kill $PIDS 2>/dev/null || true
  fi
}
trap cleanup EXIT

echo "启动本地 Worker..."
pnpm --dir packages/server dev > /tmp/web-mcp-link-worker.log 2>&1 &
WORKER_PID=$!
PIDS="$WORKER_PID"

sleep 3
if ! kill -0 "$WORKER_PID" 2>/dev/null; then
  echo "❌ Worker 启动失败，查看 /tmp/web-mcp-link-worker.log" >&2
  exit 1
fi

echo "Worker 已启动（日志：/tmp/web-mcp-link-worker.log）"
echo "启动 CLI（参数：$*）..."
node packages/cli/src/main.ts "$@"
