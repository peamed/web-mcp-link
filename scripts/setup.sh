#!/usr/bin/env bash
# 首次初始化：安装依赖、生成命令策略、检查环境。
set -euo pipefail
cd "$(dirname "$0")/.."

echo "=== web-mcp-link 初始化 ==="
echo

if [ -d .git ]; then
  echo "提示：这是 git 仓库；origin 指向上游 cr-zhichen/web-mcp-link。"
fi

echo "[1/3] 安装依赖..."
pnpm install
pnpm --dir packages/server install

echo
echo "[2/3] 生成默认命令安全策略..."
node packages/cli/src/main.ts policy init || echo "（策略已存在或 CLI 尚未就绪，跳过）"

echo
echo "[3/3] 环境检查..."
./scripts/check.sh || true

echo
echo "=== 下一步 ==="
echo "1. 部署：pnpm cf:login && pnpm preflight && pnpm deploy:cf"
echo "2. 连接电脑：pnpm cli login <服务地址> <密钥>，然后 pnpm cli start"
echo "3. 加固命令：pnpm cli policy，编辑 ~/.web-mcp-link/policy.json"
echo "4. 接入网页 AI：账号页「连接网页版 AI」"
