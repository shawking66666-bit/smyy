#!/bin/bash
# Agent Platform 后端启动脚本
# 在 backend 目录执行：./start_with_monitor.sh

PROJECT_DIR="/opt/smyy/agent-platform-java"
JAVA_BIN="/opt/java21/bin/java"
JAR_FILE="/opt/smyy/agent-platform-java/backend/target/agent-platform-backend-0.1.0-SNAPSHOT.jar"
PORT="18081"
PID_FILE="/opt/smyy/agent-platform-java/backend/backend.pid"
LOG_FILE="/opt/smyy/agent-platform-java/backend/backend.log"
ENV_FILE="/etc/agent-platform/backend.env"

cd "$PROJECT_DIR" || exit 1

if [ -f "$ENV_FILE" ]; then
    set -a
    source "$ENV_FILE"
    set +a
fi

if [ ! -x "$JAVA_BIN" ]; then
    echo "Java 不存在或不可执行：$JAVA_BIN"
    exit 1
fi

if [ ! -f "$JAR_FILE" ]; then
    echo "JAR 不存在：$JAR_FILE"
    exit 1
fi

# 停止 PID 文件记录的旧进程
if [ -f "$PID_FILE" ]; then
    OLD_PID=$(cat "$PID_FILE")
    if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then
        echo "停止旧进程：$OLD_PID"
        kill "$OLD_PID" 2>/dev/null
        sleep 2
        if kill -0 "$OLD_PID" 2>/dev/null; then
            kill -9 "$OLD_PID" 2>/dev/null
        fi
    fi
    rm -f "$PID_FILE"
fi

# 停止命令行中运行本项目 JAR 的遗留进程
for CMD_FILE in /proc/[0-9]*/cmdline; do
    [ -r "$CMD_FILE" ] || continue
    OLD_PID=${CMD_FILE#/proc/}
    OLD_PID=${OLD_PID%/cmdline}
    [ "$OLD_PID" = "$$" ] && continue
    CMD_LINE=$(tr '\000' ' ' < "$CMD_FILE" 2>/dev/null)
    case "$CMD_LINE" in
        *"$JAR_FILE"*)
            echo "停止遗留进程：$OLD_PID"
            kill "$OLD_PID" 2>/dev/null
            ;;
    esac
done

sleep 2

echo "以端口 $PORT 启动后端..."
nohup "$JAVA_BIN" -Dserver.port="$PORT" -jar "$JAR_FILE" >> "$LOG_FILE" 2>&1 < /dev/null &
APP_PID=$!
echo "$APP_PID" > "$PID_FILE"
echo "启动命令已提交，PID：$APP_PID"
echo "日志文件：$LOG_FILE"

sleep 3
if kill -0 "$APP_PID" 2>/dev/null; then
    echo "进程仍在运行，PID：$APP_PID"
else
    echo "进程已退出，启动失败。最近日志："
    tail -30 "$LOG_FILE"
    rm -f "$PID_FILE"
    exit 1
fi
