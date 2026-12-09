#!/bin/sh
set -eu
cd "$(dirname "$0")"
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
