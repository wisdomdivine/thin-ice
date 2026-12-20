#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
NODE_BIN="$(command -v node)"
LAUNCH_DIR="$HOME/Library/LaunchAgents"
LOG_DIR="$REPO_DIR/logs"

mkdir -p "$LAUNCH_DIR" "$LOG_DIR" "$LOG_DIR/orderbook"

write_oracle_plist() {
  local out="$LAUNCH_DIR/com.thinice.oraclewatch.plist"
  cat > "$out" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.thinice.oraclewatch</string>
  <key>ProgramArguments</key>
  <array>
    <string>${NODE_BIN}</string>
    <string>${REPO_DIR}/dist/packages/cli/src/index.js</string>
    <string>oracle</string>
    <string>watch</string>
    <string>--min-severity</string>
    <string>info</string>
    <string>--log</string>
    <string>${LOG_DIR}/oracle-watch.jsonl</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${REPO_DIR}</string>
  <key>KeepAlive</key>
  <true/>
  <key>RunAtLoad</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${LOG_DIR}/oracle-watch.stdout.log</string>
  <key>StandardErrorPath</key>
  <string>${LOG_DIR}/oracle-watch.stderr.log</string>
</dict>
</plist>
EOF
  echo "Wrote $out"
}

write_orderbook_plist() {
  local out="$LAUNCH_DIR/com.thinice.orderbook.plist"
  cat > "$out" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.thinice.orderbook</string>
  <key>ProgramArguments</key>
  <array>
    <string>${NODE_BIN}</string>
    <string>${REPO_DIR}/scripts/record-orderbook.mjs</string>
    <string>${LOG_DIR}/orderbook/snapshots.jsonl</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${REPO_DIR}</string>
  <key>StartInterval</key>
  <integer>900</integer>
  <key>RunAtLoad</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${LOG_DIR}/orderbook.stdout.log</string>
  <key>StandardErrorPath</key>
  <string>${LOG_DIR}/orderbook.stderr.log</string>
</dict>
</plist>
EOF
  echo "Wrote $out"
}

write_caffeinate_plist() {
  local out="$LAUNCH_DIR/com.thinice.caffeinate.plist"
  cat > "$out" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.thinice.caffeinate</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/bin/caffeinate</string>
    <string>-i</string>
    <string>-m</string>
    <string>-s</string>
  </array>
  <key>KeepAlive</key>
  <true/>
  <key>RunAtLoad</key>
  <true/>
</dict>
</plist>
EOF
  echo "Wrote $out"
}

write_oracle_plist
write_orderbook_plist
write_caffeinate_plist

for label in com.thinice.oraclewatch com.thinice.orderbook com.thinice.caffeinate; do
  launchctl unload "$LAUNCH_DIR/${label}.plist" 2>/dev/null || true
  launchctl load "$LAUNCH_DIR/${label}.plist"
done

echo ""
echo "Note: com.thinice.caffeinate (-i -m -s) keeps the Mac awake on AC power with the lid open."
echo "It does NOT modify system pmset settings and does NOT prevent sleep on battery or closed lid."
echo ""
node "$REPO_DIR/scripts/jobs-status.mjs"
