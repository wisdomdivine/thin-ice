import { useRef, useState } from "react";
import { printToMove } from "@engine";

const PRESETS: { label: string; spec: string }[] = [
  { label: "XLM", spec: "XLM" },
  { label: "USDC", spec: "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN" },
  { label: "EURC", spec: "EURC:GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2" },
  { label: "PYUSD", spec: "PYUSD:GDQE7IXJ4HUHV6RQHIUPRJSEZE4DRS5WY577O2FY6YQ5LVWZ7JZTU2V5" },
  { label: "USTRY", spec: "USTRY:GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC" },
];

const USDC_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const TOTAL_7D_BUCKETS = 7 * 288;

type LiveResult = {
  spec: string;
  activeBuckets: number;
  emptyPct: number;
  p50: number;
  k2: number;
  k10: number;
  k100: number;
  bars: number[];
};

function fmtUsd(v: number): string {
  if (v < 1) return `$${v.toFixed(4)}`;
  return `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function LiveChecker() {
  const [enabled, setEnabled] = useState(false);
  const [spec, setSpec] = useState("XLM");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LiveResult | null>(null);
  const [receiptCopied, setReceiptCopied] = useState(false);
  const cacheRef = useRef<Map<string, LiveResult>>(new Map());

  const buildMarkdownReceipt = (r: LiveResult) =>
    [
      `# Thin Ice Risk Receipt: ${r.spec}`,
      ``,
      `- **Window:** Last 7 days (300s SDEX/USDC buckets, Horizon read-only)`,
      `- **Active buckets:** ${r.activeBuckets}/${TOTAL_7D_BUCKETS}`,
      `- **Empty-bucket rate:** ${r.emptyPct.toFixed(1)}%`,
      `- **p50 bucket volume (Q):** ${fmtUsd(r.p50)}`,
      `- **print_to_move (k=2x):** ${fmtUsd(r.k2)}`,
      `- **print_to_move (k=10x):** ${fmtUsd(r.k10)}`,
      `- **print_to_move (k=100x):** ${fmtUsd(r.k100)}`,
      ``,
      `> Heuristic estimate only. Direct USDC pair only; excludes cross-pair and AMM volume.`,
    ].join("\n") + "\n";

  const handleCopyReceipt = async (r: LiveResult) => {
    try {
      await navigator.clipboard.writeText(buildMarkdownReceipt(r));
      setReceiptCopied(true);
      window.setTimeout(() => setReceiptCopied(false), 1500);
    } catch {
      // clipboard blocked
    }
  };

  const handleDownloadReceipt = (r: LiveResult) => {
    const blob = new Blob([buildMarkdownReceipt(r)], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = r.spec.split(":")[0].toLowerCase().replace(/[^a-z0-9_-]/g, "");
    a.href = url;
    a.download = `thin-ice-receipt-${slug}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const runCheck = async (target: string) => {
    const clean = target.trim();
    if (!clean) {
      setError("Enter XLM or CODE:ISSUER.");
      return;
    }
    const cached = cacheRef.current.get(clean);
    if (cached) {
      setResult(cached);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [code, issuer] = clean.split(":");
      const isXlm = code.toUpperCase() === "XLM" && !issuer;
      const isUsdc = code.toUpperCase() === "USDC" && issuer === USDC_ISSUER;
      if (!isXlm && (!issuer || !issuer.startsWith("G"))) {
        throw new Error("Invalid asset format. Use XLM or CODE:G...ISSUER.");
      }
      const bType = isXlm ? "native" : code.length <= 4 ? "credit_alphanum4" : "credit_alphanum12";
      const baseParams = isXlm
        ? "base_asset_type=native"
        : `base_asset_type=${bType}&base_asset_code=${encodeURIComponent(code)}&base_asset_issuer=${encodeURIComponent(issuer)}`;
      const counterParams = isUsdc
        ? "counter_asset_type=native"
        : `counter_asset_type=credit_alphanum4&counter_asset_code=USDC&counter_asset_issuer=${USDC_ISSUER}`;

      const endMs = Date.now();
      const startMs = endMs - 7 * 86_400_000;
      const vols: number[] = [];
      let cur = startMs;
      // Request cap: max 12 pages
      for (let page = 0; page < 12 && cur < endMs; page++) {
        const url = `https://horizon.stellar.org/trade_aggregations?start_time=${cur}&end_time=${endMs}&resolution=300000&limit=200&order=asc&${baseParams}&${counterParams}`;
        const r = await fetch(url);
        if (r.status === 429) throw new Error("Horizon rate limit (HTTP 429). Wait a moment and retry.");
        if (!r.ok) throw new Error(`Horizon returned HTTP ${r.status}.`);
        const j = await r.json();
        const recs: any[] = j._embedded?.records ?? [];
        if (recs.length === 0) break;
        for (const rec of recs) {
          const v = Number(isUsdc ? rec.base_volume : rec.counter_volume);
          if (v > 0) vols.push(v);
        }
        const lastTs = Number(recs[recs.length - 1].timestamp);
        if (recs.length < 200 || lastTs <= cur) break;
        cur = lastTs + 300_000;
      }
      if (vols.length === 0) throw new Error("No trades found in the last 7 days for this direct pair.");
      const sorted = [...vols].sort((a, b) => a - b);
      const p50 = sorted[Math.floor(sorted.length * 0.5)];
      const stride = Math.max(1, Math.floor(vols.length / 40));
      const bars = vols.filter((_, i) => i % stride === 0).slice(0, 40);
      const computed: LiveResult = {
        spec: clean,
        activeBuckets: vols.length,
        emptyPct: Math.max(0, ((TOTAL_7D_BUCKETS - vols.length) / TOTAL_7D_BUCKETS) * 100),
        p50,
        k2: printToMove(p50, 2),
        k10: printToMove(p50, 10),
        k100: printToMove(p50, 100),
        bars,
      };
      cacheRef.current.set(clean, computed);
      setResult(computed);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network or CORS error while querying Horizon.");
      setResult(null);
    } finally {
      setLoading(false);
    }
  };

  const maxBar = result ? Math.max(...result.bars, 1) : 1;

  return (
    <div className="rounded-xl border border-[#ECEEF2] bg-white p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-medium text-[#1E2433]">Live Asset Checker (Horizon 7d)</h2>
          <p className="mt-0.5 text-[12.5px] text-[#6B7280]">
            Direct pair only, excludes cross-pair and AMM volume; approximate. Default off so the dashboard stays offline.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          onClick={() => setEnabled((v) => !v)}
          className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-[12.5px] font-medium transition-colors ${
            enabled
              ? "border-[#0D9488] bg-[#F0FDFA] text-[#0D9488]"
              : "border-[#ECEEF2] bg-white text-[#6B7280]"
          }`}
        >
          Live mode: {enabled ? "On" : "Off"}
        </button>
      </div>

      {enabled && (
        <div className="space-y-4 border-t border-[#ECEEF2] pt-4">
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setSpec(p.spec);
                  void runCheck(p.spec);
                }}
                className="cursor-pointer rounded-md border border-[#ECEEF2] px-2.5 py-1 text-[12px] text-[#374151] hover:border-[#4F46E5] hover:text-[#4F46E5]"
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={spec}
              onChange={(e) => setSpec(e.target.value)}
              placeholder="XLM or CODE:ISSUER"
              aria-label="Asset CODE:ISSUER"
              className="flex-1 rounded-lg border border-[#ECEEF2] px-3 py-2 text-[13.5px] text-[#1E2433] focus:border-[#4F46E5] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void runCheck(spec)}
              disabled={loading}
              className="cursor-pointer rounded-lg border border-[#4F46E5] bg-[#4F46E5] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#4338CA] disabled:opacity-50"
            >
              {loading ? "Checking..." : "Check 7d"}
            </button>
          </div>

          {error && (
            <div role="alert" className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-3.5 py-2.5 text-[12.5px] text-[#991B1B]">
              {error}
            </div>
          )}

          {result && (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-4">
                <div>
                  <div className="text-[12px] text-[#6B7280]">Active buckets (7d)</div>
                  <div className="mt-0.5 text-[16px] font-semibold text-[#1E2433]">
                    {result.activeBuckets}/{TOTAL_7D_BUCKETS}
                  </div>
                </div>
                <div>
                  <div className="text-[12px] text-[#6B7280]">Empty-bucket rate</div>
                  <div className="mt-0.5 text-[16px] font-semibold text-[#1E2433]">{result.emptyPct.toFixed(1)}%</div>
                </div>
                <div>
                  <div className="text-[12px] text-[#6B7280]">p50 10x print</div>
                  <div className="mt-0.5 text-[16px] font-semibold text-[#4F46E5]">{fmtUsd(result.k10)}</div>
                </div>
                <div>
                  <div className="text-[12px] text-[#6B7280]">k=2 / k=100</div>
                  <div className="mt-0.5 text-[13px] font-medium text-[#374151]">
                    {fmtUsd(result.k2)} / {fmtUsd(result.k100)}
                  </div>
                </div>
              </div>

              <svg viewBox="0 0 400 72" className="h-16 w-full" role="img" aria-label="Sampled 300s bucket USD volumes">
                {result.bars.map((v, i) => {
                  const h = Math.max(2, (v / maxBar) * 60);
                  return (
                    <rect
                      key={i}
                      x={i * 10 + 1}
                      y={66 - h}
                      width="7"
                      height={h}
                      rx="1"
                      fill="#4F46E5"
                      fillOpacity="0.8"
                    />
                  );
                })}
              </svg>

              <div className="border-t border-[#ECEEF2] pt-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12.5px] font-medium text-[#1E2433]">
                    Break-point curve (cost to move 300s VWAP)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyReceipt(result)}
                      className="cursor-pointer rounded-md border border-[#ECEEF2] px-2.5 py-1 text-[12px] text-[#374151] transition-colors hover:border-[#4F46E5] hover:text-[#4F46E5]"
                    >
                      {receiptCopied ? "Copied receipt" : "Copy Markdown receipt"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadReceipt(result)}
                      className="cursor-pointer rounded-md border border-[#ECEEF2] px-2.5 py-1 text-[12px] text-[#374151] transition-colors hover:border-[#4F46E5] hover:text-[#4F46E5]"
                    >
                      Download .md
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-5 gap-2">
                  {[2, 5, 10, 25, 100].map((k) => {
                    const cost = printToMove(result.p50, k);
                    const pct = Math.max(6, (Math.log10(cost + 1) / Math.log10(result.k100 + 1)) * 100);
                    return (
                      <div key={k} className="rounded-lg border border-[#ECEEF2] px-2.5 py-2">
                        <div className="text-[11px] text-[#6B7280]">{k}x move</div>
                        <div className="mt-0.5 text-[12.5px] font-medium text-[#1E2433]">{fmtUsd(cost)}</div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#ECEEF2]">
                          <div className="h-full bg-[#4F46E5]" style={{ width: `${Math.min(100, pct)}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
