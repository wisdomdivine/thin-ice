# 60-Minute Soak Test & Keep-Awake Runbook

Because this agent session cannot block for 60 real wall-clock minutes, run these commands locally after `npm run jobs:install`.

## Keep-Awake Requirements

`com.thinice.caffeinate` runs `/usr/bin/caffeinate -i -m -s` as a user `launchd` agent. It does **not** modify system `pmset` settings and does **not** use `sudo`.

- Requires **AC power** (`-s` prevents system sleep only on AC power).
- Requires the **lid open** (closing a MacBook lid still sleeps unless connected to an external display/clamshell mode).

Verify the assertion is active with:

```bash
npm run jobs:status
```

## 60-Minute Soak Procedure

Record CPU, RSS, log size, and heartbeat coverage at `t = 0`, `30`, and `60` minutes:

```bash
# t = 0m
PID=$(launchctl list | awk '/com\.thinice\.oraclewatch/ {print $1}')
date -u
ps -o pid,pcpu,rss,etime,command -p "$PID"
ls -lh logs/oracle-watch.jsonl logs/oracle-watch.heartbeat.jsonl logs/oracle-watch.cursor logs/orderbook/snapshots.jsonl
npm run jobs:status
```

Repeat the same block at `t = 30m` and `t = 60m`, then generate the dated evidence summary (does not auto-commit):

```bash
npm run evidence
```

## Expected Signals

- `com.thinice.oraclewatch`: running PID, exit code `0`, `CPU ~0%` between 30s polls, flat RSS over 60 minutes.
- `logs/oracle-watch.heartbeat.jsonl`: ~`120` heartbeat lines over 60 minutes (one per 30s poll), `START` event on startup showing `cursorAgeSec`.
- `logs/oracle-watch.cursor`: updated atomically after each poll with `cursor`, `updatedAt`, `lastLedger`, `recordsSeen`.
- `logs/orderbook/snapshots.jsonl`: ~`4` snapshot batches per hour (`20` rows/hour across 5 assets).
- `ORACLE_LIVENESS`: computed strictly from on-chain record timestamps (`rec.tsSec`), never from local downtime.
