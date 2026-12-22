import { useState } from "react";
import { getVWAP, MIN_VOLUME_STROOPS, printToMove, TARGET_DECIMALS, toStroops } from "@engine";

export type InspectorData = {
  attackBucketTrades: {
    ledger_close_time: string;
    base_amount: string;
    counter_amount: string;
  }[];
  priorRecordPriceUsd: number;
  onchainAttackPrice14: string;
};

function fmtUsd(v: number): string {
  if (v < 1) return `$${v.toFixed(4)}`;
  return `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function SimulatorPanel({ data }: { data: InspectorData | null }) {
  const [existingBase, setExistingBase] = useState("0");
  const [existingQuote, setExistingQuote] = useState("0");
  const [washBase, setWashBase] = useState("0.0501003");
  const [washPrice, setWashPrice] = useState("106.73728301028137");
  const [bucketQ, setBucketQ] = useState("100");
  const [poolLiquidityUsd, setPoolLiquidityUsd] = useState("10000000");
  const [collateralFactor, setCollateralFactor] = useState("0.75");
  const [presetMsg, setPresetMsg] = useState<string | null>(null);

  const loadYieldBloxPreset = () => {
    if (!data) return;
    let bSum = 0n;
    let qSum = 0n;
    let dustSkipped = 0;
    const qualifying = data.attackBucketTrades.filter((t) => {
      const b = toStroops(t.base_amount);
      const q = toStroops(t.counter_amount);
      if (b < MIN_VOLUME_STROOPS || q < MIN_VOLUME_STROOPS) {
        dustSkipped++;
        return false;
      }
      return true;
    });
    const wash = qualifying[0];
    if (wash) {
      const wb = toStroops(wash.base_amount);
      const wq = toStroops(wash.counter_amount);
      setWashBase(wash.base_amount);
      setWashPrice((Number(wq) / Number(wb)).toFixed(14));
    }
    for (const t of qualifying.slice(1)) {
      bSum += toStroops(t.base_amount);
      qSum += toStroops(t.counter_amount);
    }
    setExistingBase((Number(bSum) / 1e7).toString());
    setExistingQuote((Number(qSum) / 1e7).toString());
    setPresetMsg(
      `Loaded ${qualifying.length} qualifying trade(s) from 00:10 bucket (${dustSkipped} dust trade filtered by MIN_VOLUME=100 stroops).`
    );
  };

  const safeStroops = (s: string) => {
    const n = Number(s);
    if (!Number.isFinite(n) || n <= 0) return 0n;
    return toStroops(n.toFixed(7));
  };

  const eb = safeStroops(existingBase);
  const eq = safeStroops(existingQuote);
  const wb = safeStroops(washBase);
  const wp = Number(washPrice);
  const wq = wb > 0n && Number.isFinite(wp) && wp > 0 ? BigInt(Math.round(Number(wb) * wp)) : 0n;

  const totalB = (eb >= MIN_VOLUME_STROOPS && eq >= MIN_VOLUME_STROOPS ? eb : 0n) + (wb >= MIN_VOLUME_STROOPS && wq >= MIN_VOLUME_STROOPS ? wb : 0n);
  const totalQ = (eb >= MIN_VOLUME_STROOPS && eq >= MIN_VOLUME_STROOPS ? eq : 0n) + (wb >= MIN_VOLUME_STROOPS && wq >= MIN_VOLUME_STROOPS ? wq : 0n);

  const vwap14 = getVWAP(totalQ, totalB, TARGET_DECIMALS);
  const vwapUsd = Number(vwap14) / 1e14;
  const prior = data?.priorRecordPriceUsd ?? 1.05742379403813;
  const mult = prior > 0 ? vwapUsd / prior : 0;
  const exactMatch = data ? vwap14.toString() === data.onchainAttackPrice14 : false;

  const qNum = Number(bucketQ);
  const safeQ = Number.isFinite(qNum) && qNum > 0 ? qNum : 0;

  // Hypothetical blast-radius arithmetic (no active pool IDs)
  const washCostUsd = Number(wq) / 1e7;
  const rawPoolLiq = Number(poolLiquidityUsd);
  const poolLiq = Number.isFinite(rawPoolLiq) && rawPoolLiq > 0 ? rawPoolLiq : 0;
  const rawCf = Number(collateralFactor);
  const cf = Number.isFinite(rawCf) ? Math.min(0.95, Math.max(0.1, rawCf)) : 0.75;
  const inflatedCollateralUsd = (Number(wb) / 1e7) * vwapUsd;
  const maxBorrowableUsd = Math.min(poolLiq, inflatedCollateralUsd * cf);
  const impliedLeverage = washCostUsd > 0 ? maxBorrowableUsd / washCostUsd : 0;
  const poolSharePct = poolLiq > 0 ? (maxBorrowableUsd / poolLiq) * 100 : 0;

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#ECEEF2] bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-medium text-[#1E2433]">Move-the-Price Simulator (300s VWAP)</h2>
            <p className="mt-1 text-[13px] text-[#6B7280]">
              VWAP arithmetic for one bucket, not a prediction or an exploit guide.
            </p>
          </div>
          <button
            type="button"
            onClick={loadYieldBloxPreset}
            disabled={!data}
            className="cursor-pointer rounded-lg border border-[#4F46E5] px-3.5 py-2 text-[13px] font-medium text-[#4F46E5] transition-colors hover:bg-[#EEF2FF] disabled:opacity-50"
          >
            Preset: YieldBlox 00:10 bucket
          </button>
        </div>

        {presetMsg && <p className="mt-3 text-[12.5px] text-[#0D9488]">{presetMsg}</p>}

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="block text-[13px] text-[#374151]">
            Existing bucket base volume (USTRY)
            <input
              type="text"
              value={existingBase}
              onChange={(e) => setExistingBase(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#ECEEF2] px-3 py-2 text-[14px] text-[#1E2433] focus:border-[#4F46E5] focus:outline-none"
            />
          </label>
          <label className="block text-[13px] text-[#374151]">
            Existing bucket quote volume (USDC)
            <input
              type="text"
              value={existingQuote}
              onChange={(e) => setExistingQuote(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#ECEEF2] px-3 py-2 text-[14px] text-[#1E2433] focus:border-[#4F46E5] focus:outline-none"
            />
          </label>
          <label className="block text-[13px] text-[#374151]">
            Wash print base size (USTRY)
            <input
              type="text"
              value={washBase}
              onChange={(e) => setWashBase(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#ECEEF2] px-3 py-2 text-[14px] text-[#1E2433] focus:border-[#4F46E5] focus:outline-none"
            />
          </label>
          <label className="block text-[13px] text-[#374151]">
            Wash print price (USDC/USTRY)
            <input
              type="text"
              value={washPrice}
              onChange={(e) => setWashPrice(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#ECEEF2] px-3 py-2 text-[14px] text-[#1E2433] focus:border-[#4F46E5] focus:outline-none"
            />
          </label>
        </div>

        <div className="mt-6 grid gap-4 border-t border-[#ECEEF2] pt-5 sm:grid-cols-3">
          <div>
            <div className="text-[12px] text-[#6B7280]">Resulting 300s VWAP</div>
            <div className="mt-1 text-[18px] font-semibold text-[#4F46E5]">${vwapUsd.toFixed(6)}</div>
            <div className="mt-0.5 font-mono text-[11.5px] text-[#6B7280]">raw: {vwap14.toString()}</div>
          </div>
          <div>
            <div className="text-[12px] text-[#6B7280]">Multiple vs prior record</div>
            <div className="mt-1 text-[18px] font-semibold text-[#1E2433]">{mult.toFixed(2)}x</div>
            <div className="mt-0.5 text-[12px] text-[#6B7280]">prior: ${prior.toFixed(6)}</div>
          </div>
          <div>
            <div className="text-[12px] text-[#6B7280]">On-chain attack record match</div>
            <div className={`mt-1 text-[15px] font-medium ${exactMatch ? "text-[#0D9488]" : "text-[#6B7280]"}`}>
              {exactMatch ? "Exact 14-decimal match" : "Differs from attack record"}
            </div>
            <div className="mt-0.5 font-mono text-[11.5px] text-[#6B7280]">target: {data?.onchainAttackPrice14 ?? "-"}</div>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-[#ECEEF2] bg-white p-6">
        <h3 className="text-[15px] font-medium text-[#1E2433]">print_to_move Calculator</h3>
        <p className="mt-1 text-[13px] text-[#6B7280]">
          Minimum notional Q * (k - 1) to shift a 300s VWAP bucket with existing USD volume Q by multiplier k.
        </p>
        <label className="mt-4 block max-w-xs text-[13px] text-[#374151]">
          Bucket volume Q (USD)
          <input
            type="number"
            min="0"
            step="any"
            value={bucketQ}
            onChange={(e) => setBucketQ(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-[#ECEEF2] px-3 py-2 text-[14px] text-[#1E2433] focus:border-[#4F46E5] focus:outline-none"
          />
        </label>
        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          {[2, 10, 100].map((k) => (
            <div key={k} className="rounded-lg border border-[#ECEEF2] px-4 py-3">
              <div className="text-[12px] text-[#6B7280]">k={k} ({k}x move)</div>
              <div className="mt-1 text-[16px] font-semibold text-[#1E2433]">{fmtUsd(printToMove(safeQ, k))}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-[#ECEEF2] bg-white p-6">
        <h3 className="text-[15px] font-medium text-[#1E2433]">Hypothetical Blast-Radius Calculator</h3>
        <p className="mt-1 text-[13px] text-[#6B7280]">
          Hypothetical pool parameters only; illustrates how a thin-bucket wash print compares against borrowing power at the resulting VWAP. Not a prediction or exploit guide.
        </p>

        <div className="mt-5 grid gap-5 sm:grid-cols-2">
          <label className="block text-[13px] text-[#374151]">
            Hypothetical pool liquidity: <span className="font-medium text-[#1E2433]">{fmtUsd(poolLiq)}</span>
            <input
              type="range"
              min="100000"
              max="50000000"
              step="100000"
              value={poolLiquidityUsd}
              onChange={(e) => setPoolLiquidityUsd(e.target.value)}
              className="mt-2 w-full accent-[#4F46E5]"
            />
          </label>
          <label className="block text-[13px] text-[#374151]">
            Collateral factor (cF): <span className="font-medium text-[#1E2433]">{cf.toFixed(2)}</span>
            <input
              type="range"
              min="0.1"
              max="0.95"
              step="0.05"
              value={collateralFactor}
              onChange={(e) => setCollateralFactor(e.target.value)}
              className="mt-2 w-full accent-[#4F46E5]"
            />
          </label>
        </div>

        <div className="mt-6 grid gap-4 border-t border-[#ECEEF2] pt-5 sm:grid-cols-3">
          <div>
            <div className="text-[12px] text-[#6B7280]">Wash-print notional (above)</div>
            <div className="mt-1 text-[16px] font-semibold text-[#1E2433]">{fmtUsd(washCostUsd)}</div>
          </div>
          <div>
            <div className="text-[12px] text-[#6B7280]">Max borrowable at inflated VWAP</div>
            <div className="mt-1 text-[16px] font-semibold text-[#4F46E5]">{fmtUsd(maxBorrowableUsd)}</div>
            <div className="mt-0.5 text-[11.5px] text-[#6B7280]">
              {poolSharePct.toFixed(2)}% of hypothetical pool
            </div>
          </div>
          <div>
            <div className="text-[12px] text-[#6B7280]">Implied ratio (borrow / wash cost)</div>
            <div className="mt-1 text-[16px] font-semibold text-[#0D9488]">{impliedLeverage.toFixed(2)}x</div>
            <div className="mt-0.5 text-[11.5px] text-[#6B7280]">Single-print collateral only</div>
          </div>
        </div>

        <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-[#ECEEF2]">
          <div
            className="h-full bg-[#4F46E5] transition-all duration-200"
            style={{ width: `${Math.min(100, Math.max(0.5, poolSharePct))}%` }}
          />
        </div>
        <p className="mt-2 text-[11.5px] text-[#6B7280]">
          Note: With separate pre-deposited collateral (as in YieldBlox), a single {fmtUsd(washCostUsd)} print can inflate much larger balances across the entire pool.
        </p>
      </div>
    </div>
  );
}
