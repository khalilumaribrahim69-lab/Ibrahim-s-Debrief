#!/bin/zsh
set -euo pipefail
cd "$(dirname "$0")"

PORT="${PORT:-8765}"
HOST="${TD_HOST:-0.0.0.0}"
LABEL="com.ibrahim.trade-debrief"
UID_NUM="$(id -u)"
URL="http://127.0.0.1:${PORT}/"
LOG="/tmp/trade-debrief-serve.log"

health_ok() {
  /usr/bin/curl -fsS "$URL/__health" >/dev/null 2>&1
}

if health_ok; then
  open "$URL"
  exit 0
fi

# If launchd service exists, kickstart it.
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
if [[ -f "$PLIST" ]]; then
  launchctl kickstart -k "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || launchctl bootstrap "gui/$UID_NUM" "$PLIST" >/dev/null 2>&1 || true
fi

# Fallback: start server directly if still not healthy.
if ! health_ok; then
  NODE_BIN="$(command -v node || true)"
  if [[ -z "$NODE_BIN" && -x "/usr/local/bin/node" ]]; then NODE_BIN="/usr/local/bin/node"; fi
  if [[ -z "$NODE_BIN" ]]; then
    /usr/bin/osascript -e 'display alert "Trade Debrief" message "Node.js not found. Install Node.js, then try again."' >/dev/null 2>&1 || true
    echo "Node.js not found." >&2
    exit 1
  fi
  nohup "$NODE_BIN" serve.mjs >> "$LOG" 2>&1 &
fi

# Wait for health then open.
for i in {1..40}; do
  if health_ok; then
    open "$URL"
    exit 0
  fi
  sleep 0.25
done

/usr/bin/osascript -e "display alert \"Trade Debrief\" message \"Server did not start. Check log: $LOG\"" >/dev/null 2>&1 || true
echo "Server did not start. Check log: $LOG" >&2
exit 1
