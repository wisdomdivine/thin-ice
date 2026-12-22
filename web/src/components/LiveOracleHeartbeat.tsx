import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { IconRefresh, IconArrowUpRight } from "@tabler/icons-react";

const REFLECTOR_ADMIN = "GC2M2UTZ57GSENZBTPMLPB6QSAL2USIPHMXSUCT2I3V24GYWF3EI6RFA";
const HORIZON_URL = `https://horizon.stellar.org/accounts/${REFLECTOR_ADMIN}/operations?limit=5&order=desc&include_failed=false`;

type HeartbeatState = {
  ledger: number | null;
  createdAt: string;
  txHash: string;
  functionName: string;
  checkedAtMs: number;
};

function formatRelative(iso: string, nowMs: number): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "unknown";
  const sec = Math.max(0, Math.round((nowMs - t) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  if (min < 60) return `${min}m ${rem}s ago`;
  return `${Math.floor(min / 60)}h ${min % 60}m ago`;
}

export function LiveOracleHeartbeat() {
  const [state, setState] = useState<HeartbeatState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [auto, setAuto] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const fetchLatest = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(HORIZON_URL);
      if (!res.ok) throw new Error(`Horizon HTTP ${res.status}`);
      const json = await res.json();
      const recs: any[] = json._embedded?.records ?? [];
      const op = recs.find((r) => r.type === "invoke_host_function" && r.transaction_successful !== false) ?? recs[0];
      if (!op) throw new Error("No recent Reflector operations found.");
      const fnName = typeof op.function === "string" ? op.function : "set_price";
      setState({
        ledger: typeof op.ledger === "number" ? op.ledger : null,
        createdAt: op.created_at ?? "",
        txHash: op.transaction_hash ?? "",
        functionName: fnName.includes("set_price") ? "set_price" : fnName.slice(0, 28),
        checkedAtMs: Date.now(),
      });
    } catch {
      setError("Mainnet feed unreachable (offline or rate-limited). Pinned replay data below works fully offline.");
    } finally {
      setLoading(false);
    }
  }, []);

  // Single gentle read-only check on mount
  useEffect(() => {
    void fetchLatest();
  }, [fetchLatest]);

  // Keep relative age crisp
  useEffect(() => {
    if (!state) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, [state]);

  // Optional 30s auto-refresh
  useEffect(() => {
    if (!auto) return;
    const id = window.setInterval(() => void fetchLatest(), 30_000);
    return () => window.clearInterval(id);
  }, [auto, fetchLatest]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: "easeOut" }}
      className="mb-8 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#ECEEF2] bg-white px-4 py-3 text-[12.5px] text-[#6B7280]"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="font-medium text-[#1E2433]">Reflector DEX mainnet feed</span>
        {state ? (
          <>
            <span>
              Latest update: <span className="font-medium text-[#0D9488]">{formatRelative(state.createdAt, nowMs)}</span>
            </span>
            {state.createdAt && (
              <span className="hidden sm:inline text-[#6B7280]">
                ({state.createdAt.slice(11, 19)} UTC)
              </span>
            )}
            {state.txHash && (
              <a
                href={`https://horizon.stellar.org/transactions/${state.txHash}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 text-[#4F46E5] hover:underline"
              >
                {state.txHash.slice(0, 8)}
                <IconArrowUpRight size={13} stroke={1.75} />
              </a>
            )}
          </>
        ) : error ? (
          <span>{error}</span>
        ) : (
          <span>Checking Horizon...</span>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setAuto((v) => !v)}
          className={`cursor-pointer rounded-md border px-2.5 py-1 text-[12px] transition-colors ${
            auto
              ? "border-[#0D9488] text-[#0D9488]"
              : "border-[#ECEEF2] text-[#6B7280] hover:border-[#4F46E5] hover:text-[#4F46E5]"
          }`}
        >
          Auto 30s: {auto ? "On" : "Off"}
        </button>
        <motion.button
          type="button"
          whileTap={{ scale: 0.96 }}
          onClick={() => void fetchLatest()}
          disabled={loading}
          className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[#ECEEF2] px-2.5 py-1 text-[12px] text-[#374151] transition-colors hover:border-[#4F46E5] hover:text-[#4F46E5] disabled:opacity-50"
        >
          <IconRefresh size={13} stroke={1.75} />
          {loading ? "Reading" : "Refresh"}
        </motion.button>
      </div>
    </motion.div>
  );
}
