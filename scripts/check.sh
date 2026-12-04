#!/usr/bin/env bash
# 环境检查：确认 Node、pnpm、Pi、Wrangler 是否就绪。
set -uo pipefail

echo "=== web-mcp-link 环境检查 ==="
echo

fail=0
check() {
  local name="$1" cmd="$2" min="$3"
  if command -v "$cmd" > /dev/null 2>&1; then
    local ver
    ver="$($cmd --version 2>&1 | head -1)"
    echo "  ✅ $name: $ver"
  else
    echo "  ❌ $name: 未安装（需要 $min）"
    fail=1
  fi
}

check "Node.js" node ">=22.19"
check "pnpm" pnpm ">=10"
check "Pi" pi ">=0.99"

# Wrangler 走项目本地依赖，不依赖全局安装
if [ -x packages/server/node_modules/.bin/wrangler ] || [ -x node_modules/.bin/wrangler ]; then
  echo "  ✅ Wrangler: 已在项目本地安装"
else
  echo "  ⚠️  Wrangler: 未安装（运行 pnpm install 后会有）"
fi

echo
if [ "$fail" -eq 0 ]; then
  echo "✅ 环境就绪"
else
  echo "❌ 有依赖未满足，请先安装缺失项："
  echo "   - Node.js: https://nodejs.org"
  echo "   - pnpm:    corepack enable && corepack prepare pnpm@10.17.0 --activate"
  echo "   - Pi:      npm install -g --ignore-scripts @earendil-works/pi-coding-agent"
fi
exit "$fail"
