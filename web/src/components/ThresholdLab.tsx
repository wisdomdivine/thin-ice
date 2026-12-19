import { useEffect, useState } from "react";
import { bucketizeTrades, detectOracleJump, detectWashPrint, getVWAP, TARGET_DECIMALS, type RawTrade } from "@engine";

type LabData = {
  inSampleNotice: string;
  yieldBloxWindow: {
    label: string;
    referencePrice: number;
    firstBorrowIso: string;
    trades: RawTrade[];
    records: { tsSec: number; t: string; priceUsd: number; txHash: string; ledger: number }[];
  };
  decHoldout: {
    assets: Record<string, { pair: string; activeBuckets: number; washPrintHits: number; predictedRecordJumpHits: number }>;
  } | null;
};

export function ThresholdLab() {
  const [data, setData] = useState<LabData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [jumpMultiple, setJumpMultiple] = useState(3);
  const [devPct, setDevPct] = useState(2);
  const [thinUsd, setThinUsd] = useState(100);
  const [washMaxUsd, setWashMaxUsd] = useState(100);

  useEffect(() => {
    fetch("./data/threshold_lab.json")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d: LabData) => setData(d))
      .catch((e) => setError(String(e)));
  }, []);

  if (error) {
    return <div className="text-[13.5px] text-[#991B1B]">Could not load threshold lab data: {error}</div>;
  }
  if (!data) {
    return <div className="text-[13.5px] text-[#6B7280]">Loading pinned threshold lab data...</div>;
  }

  const ref = data.yieldBloxWindow.referencePrice;
  const firstBorrowSec = Math.floor(Date.parse(data.yieldBloxWindow.firstBorrowIso) / 1000);

  const washHits = data.yieldBloxWindow.trades.filter((t) => {
    const b = Number(t.base_amount);
    const q = Number(t.counter_amount);
    if (b <= 0 || q <= 0) return false;
    return detectWashPrint(q / b, q, ref, jumpMultiple, washMaxUsd);
  });

  const buckets = bucketizeTrades(data.yieldBloxWindow.trades);
  const jumpBuckets = buckets.filter((b) => {
    const v = Number(getVWAP(BigInt(b.quoteVolume), BigInt(b.baseVolume), TARGET_DECIMALS)) / 1e14;
    return detectOracleJump(v, ref, jumpMultiple);
  });
  const thinBuckets = buckets.filter((b) => b.usdVolume < thinUsd);

  const devHits = data.yieldBloxWindow.records.filter((r) => {
    const b = buckets.find((bk) => bk.t0 === r.tsSec - 300);
    if (!b) return false;
    const exp = Number(getVWAP(BigInt(b.quoteVolume), BigInt(b.baseVolume), TARGET_DECIMALS)) / 1e14;
    return exp > 0 && (Math.abs(r.priceUsd - exp) / exp) * 100 > devPct;
  });

  const earliestWashSec = washHits.length > 0 ? Math.floor(Date.parse(washHits[0].ledger_close_time) / 1000) : null;
  const leadSec = earliestWashSec !== null ? firstBorrowSec - earliestWashSec : null;

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] px-5 py-3 text-[13px] font-medium text-[#4F46E5]">
        In-sample: thresholds were tuned on this data. Use out-of-sample logs to validate new rules.
      </div>

      <div className="rounded-xl border border-[#ECEEF2] bg-white p-6">
        <h2 className="text-[16px] font-medium text-[#1E2433]">Threshold Lab</h2>
        <div className="mt-5 grid gap-5 sm:grid-cols-2">
          <label className="block text-[13px] text-[#374151]">
            Jump multiple: <span className="font-medium text-[#1E2433]">{jumpMultiple}x</span>
            <input
              type="range"
              min="1.5"
              max="20"
              step="0.5"
              value={jumpMultiple}
              onChange={(e) => setJumpMultiple(Number(e.target.value))}
              className="mt-2 w-full accent-[#4F46E5]"
            />
          </label>
          <label className="block text-[13px] text-[#374151]">
            Deviation tolerance: <span className="font-medium text-[#1E2433]">{devPct.toFixed(1)}%</span>
            <input
              type="range"
              min="0.1"
              max="10"
              step="0.1"
              value={devPct}
              onChange={(e) => setDevPct(Number(e.target.value))}
              className="mt-2 w-full accent-[#4F46E5]"
            />
          </label>
          <label className="block text-[13px] text-[#374151]">
            Thin-bucket floor: <span className="font-medium text-[#1E2433]">${thinUsd}</span>
            <input
              type="range"
              min="1"
              max="1000"
              step="10"
              value={thinUsd}
              onChange={(e) => setThinUsd(Number(e.target.value))}
              className="mt-2 w-full accent-[#4F46E5]"
            />
          </label>
          <label className="block text-[13px] text-[#374151]">
            WASH_PRINT notional cap: <span className="font-medium text-[#1E2433]">${washMaxUsd}</span>
            <input
              type="range"
              min="1"
              max="500"
              step="5"
              value={washMaxUsd}
              onChange={(e) => setWashMaxUsd(Number(e.target.value))}
              className="mt-2 w-full accent-[#4F46E5]"
            />
          </label>
        </div>

        <div className="mt-6 grid gap-4 border-t border-[#ECEEF2] pt-5 sm:grid-cols-4">
          <div>
            <div className="text-[12px] text-[#6B7280]">WASH_PRINT fired</div>
            <div className="mt-1 text-[18px] font-semibold text-[#4F46E5]">{washHits.length}</div>
          </div>
          <div>
            <div className="text-[12px] text-[#6B7280]">JUMP buckets fired</div>
            <div className="mt-1 text-[18px] font-semibold text-[#1E2433]">{jumpBuckets.length}</div>
          </div>
          <div>
            <div className="text-[12px] text-[#6B7280]">DEVIATION records</div>
            <div className="mt-1 text-[18px] font-semibold text-[#1E2433]">{devHits.length}</div>
          </div>
          <div>
            <div className="text-[12px] text-[#6B7280]">Lead time to 1st borrow</div>
            <div className="mt-1 text-[18px] font-semibold text-[#0D9488]">
              {leadSec !== null ? `${Math.floor(leadSec / 60)}m${leadSec % 60}s` : "missed"}
            </div>
          </div>
        </div>
        <div className="mt-3 text-[12px] text-[#6B7280]">
          THIN_BUCKET informational alerts in YieldBlox window: {thinBuckets.length}/{buckets.length} active buckets.
        </div>
      </div>

      {data.decHoldout && (
        <div className="overflow-x-auto rounded-xl border border-[#ECEEF2] bg-white p-5">
          <h3 className="mb-3 text-[14px] font-medium text-[#1E2433]">
            Dec 14-19 Holdout Baseline (default thresholds: 3x / $100)
          </h3>
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[#ECEEF2] text-[#6B7280]">
              <tr>
                <th className="py-2 pr-4 font-medium">Pair</th>
                <th className="py-2 pr-4 font-medium">Active buckets</th>
                <th className="py-2 pr-4 font-medium">WASH_PRINT</th>
                <th className="py-2 font-medium">JUMP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEEF2]">
              {Object.values(data.decHoldout.assets).map((row) => (
                <tr key={row.pair}>
                  <td className="py-2 pr-4 font-medium text-[#1E2433]">{row.pair}</td>
                  <td className="py-2 pr-4">{row.activeBuckets}</td>
                  <td className="py-2 pr-4">{row.washPrintHits}</td>
                  <td className="py-2">{row.predictedRecordJumpHits}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
