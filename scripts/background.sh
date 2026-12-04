#!/usr/bin/env bash
# 不依赖 systemd 的后台运行：适合 WSL、容器等没有用户级 systemd 的环境。
# 常规 Linux/macOS 优先用 pnpm cli service install（开机自启）。
set -euo pipefail
cd "$(dirname "$0")/.."

ROOT="$(pwd)"
DATA_DIR="${HOME}/.web-mcp-link"
LOG_DIR="$ROOT/.tmp/logs"
PID_FILE="$LOG_DIR/bg.pid"
LOG_FILE="$LOG_DIR/bg.log"
mkdir -p "$LOG_DIR"

running() {
  [ -f "$PID_FILE" ] || return 1
  local pid
  pid="$(cat "$PID_FILE" 2>/dev/null || true)"
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null
}

case "${1:-start}" in
  start)
    if running; then
      echo "已在后台运行（pid $(cat "$PID_FILE")）"
      exit 0
    fi
    if [ ! -f "$DATA_DIR/config.json" ]; then
      echo "还没有登录。先运行：pnpm cli login <服务地址> <设备密钥>" >&2
      exit 1
    fi
    nohup node packages/cli/src/main.ts start > "$LOG_FILE" 2>&1 &
    echo $! > "$PID_FILE"
    sleep 2
    if running; then
      echo "已启动（pid $(cat "$PID_FILE")）"
      echo "日志：$LOG_FILE"
    else
      echo "启动失败，日志：" >&2
      tail -20 "$LOG_FILE" >&2
      rm -f "$PID_FILE"
      exit 1
    fi
    ;;
  stop)
    if ! running; then
      echo "未在运行"
      rm -f "$PID_FILE"
      exit 0
    fi
    pid="$(cat "$PID_FILE")"
    kill "$pid" 2>/dev/null || true
    for _ in $(seq 1 20); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.2
    done
    kill -9 "$pid" 2>/dev/null || true
    rm -f "$PID_FILE"
    echo "已停止（pid $pid）"
    ;;
  restart)
    "$0" stop
    "$0" start
    ;;
  status)
    if running; then
      echo "运行中（pid $(cat "$PID_FILE")）"
      echo "日志：$LOG_FILE"
    else
      echo "未在运行"
      rm -f "$PID_FILE"
      exit 1
    fi
    ;;
  logs)
    tail -n "${2:-50}" "$LOG_FILE"
    ;;
  *)
    echo "用法：scripts/background.sh [start|stop|restart|status|logs]" >&2
    exit 1
    ;;
esac
