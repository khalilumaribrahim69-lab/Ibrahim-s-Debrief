#!/bin/zsh
set -euo pipefail

LABEL="com.ibrahim.trade-debrief"
DIR="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${PORT:-8765}"
HOST="${TD_HOST:-0.0.0.0}"
NODE_BIN="${NODE_BIN:-$(command -v node || true)}"
if [[ -z "$NODE_BIN" && -x "/usr/local/bin/node" ]]; then NODE_BIN="/usr/local/bin/node"; fi
if [[ -z "$NODE_BIN" ]]; then
  echo "node not found. Install Node.js, then re-run." >&2
  exit 1
fi

UID_NUM="$(id -u)"
PLIST_DIR="$HOME/Library/LaunchAgents"
PLIST="$PLIST_DIR/$LABEL.plist"
LOG_DIR="$HOME/Library/Logs"
OUT_LOG="$LOG_DIR/trade-debrief-serve.log"
ERR_LOG="$LOG_DIR/trade-debrief-serve.err.log"
mkdir -p "$PLIST_DIR" "$LOG_DIR"

# Stop any stale manual server on the port.
if /usr/sbin/lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  # Only kill the one serving this port; ignore failures.
  PIDS="$(/usr/sbin/lsof -ti tcp:"$PORT" -sTCP:LISTEN 2>/dev/null || true)"
  if [[ -n "$PIDS" ]]; then
    echo "Stopping existing process on port $PORT ($PIDS)..."
    kill $PIDS 2>/dev/null || true
    sleep 1
  fi
fi

cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$NODE_BIN</string>
    <string>$DIR/serve.mjs</string>
  </array>
  <key>WorkingDirectory</key>
  <string>$DIR</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>HOST</key>
    <string>$HOST</string>
    <key>PORT</key>
    <string>$PORT</string>
    <key>PATH</key>
    <string>/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>$OUT_LOG</string>
  <key>StandardErrorPath</key>
  <string>$ERR_LOG</string>
</dict>
</plist>
PLIST

# Reload service (modern bootout/bootstrap; fallback to legacy load/unload).
launchctl bootout "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || launchctl unload "$PLIST" >/dev/null 2>&1 || true
if launchctl bootstrap "gui/$UID_NUM" "$PLIST" 2>/dev/null; then
  :
else
  launchctl load "$PLIST"
fi
launchctl enable "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || true
launchctl kickstart -k "gui/$UID_NUM/$LABEL" >/dev/null 2>&1 || true

# Wait for health.
ok=0
for i in {1..20}; do
  if /usr/bin/curl -fsS "http://127.0.0.1:$PORT/__health" >/dev/null 2>&1; then ok=1; break; fi
  sleep 0.25
done

if [[ "$ok" != "1" ]]; then
  echo "Service installed but not responding yet. Check logs:" >&2
  echo "  $OUT_LOG" >&2
  echo "  $ERR_LOG" >&2
  exit 1
fi

echo "Trade Debrief service installed and running."
echo "Local: http://127.0.0.1:$PORT/"
LAN_IP="$(/usr/sbin/ipconfig getifaddr en0 2>/dev/null || /usr/sbin/ipconfig getifaddr en1 2>/dev/null || true)"
if [[ -n "$LAN_IP" ]]; then
  echo "LAN:   http://$LAN_IP:$PORT/  (same Wi-Fi; allow Node incoming connections if macOS asks)"
else
  echo "LAN:   use this Mac's Wi-Fi IP on port $PORT (same Wi-Fi)."
fi
echo "Logs:  $OUT_LOG"
