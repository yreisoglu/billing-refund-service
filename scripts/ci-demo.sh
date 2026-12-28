#!/usr/bin/env bash
set -euo pipefail

stop_api() {
  kill -TERM "$api_pid" 2>/dev/null || true
  wait "$api_pid"
}

wait_for_api() {
  local probe_url="http://127.0.0.1:$PORT/invoices/00000000-0000-4000-8000-000000000000"
  local status
  status=$(curl --silent --output /dev/null --write-out '%{http_code}' \
    --retry-connrefused --retry 15 --retry-delay 1 --retry-max-time 20 --max-time 2 \
    "$probe_url") || return 1
  [[ "$status" == 401 ]]
}

docker compose exec -T -e DEMO_DB="$PGDATABASE" postgres \
  sh -c 'createdb -U "$POSTGRES_USER" "$DEMO_DB"' 2>/dev/null || {
  echo 'Could not create the demo database.'
  exit 1
}
npm run schema
npm run seed

node --env-file-if-exists=.env dist/src/server.js &
api_pid=$!
trap stop_api EXIT

if ! wait_for_api; then
  echo 'The API did not become ready.'
  exit 1
fi
npm run demo
