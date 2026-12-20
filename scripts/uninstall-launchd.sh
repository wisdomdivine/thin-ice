#!/usr/bin/env bash
set -euo pipefail

LAUNCH_DIR="$HOME/Library/LaunchAgents"
for label in com.thinice.oraclewatch com.thinice.orderbook com.thinice.caffeinate; do
  if [ -f "$LAUNCH_DIR/${label}.plist" ]; then
    launchctl unload "$LAUNCH_DIR/${label}.plist" 2>/dev/null || true
    rm -f "$LAUNCH_DIR/${label}.plist"
    echo "Unloaded and removed $LAUNCH_DIR/${label}.plist"
  else
    echo "Not installed: $LAUNCH_DIR/${label}.plist"
  fi
done
