#!/bin/sh
set -eu
cd "$(dirname "$0")"
case "${1:-}" in
    --local)
        if ! command -v redis-cli >/dev/null 2>&1 ||
           [ "$(redis-cli -h 127.0.0.1 -p 6379 PING 2>/dev/null)" != PONG ]; then
            printf '%s\n' 'Redis 尚未就緒。請在另一個終端機執行 redis-server --bind 127.0.0.1 --port 6379。' >&2
            exit 1
        fi
        cd app
        npm ci
        exec npm start
        ;;
    '') ;;
    *)
        printf '%s\n' '用法：./start.sh [--local]' >&2
        exit 2
        ;;
esac

if ! docker compose version >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
    printf '%s\n' 'Docker Compose 或 Docker 引擎尚未就緒。使用本機 Redis 時請執行 ./start.sh --local。' >&2
    exit 1
fi
docker compose up -d --build
for attempt in $(seq 1 60); do
    if curl -fsS --max-time 2 http://127.0.0.1:8080/ >/dev/null; then
        printf '%s\n' 'http://127.0.0.1:8080/'
        exit 0
    fi
    sleep 1
done
docker compose logs --tail=30 web-target redis
exit 1
