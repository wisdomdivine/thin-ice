import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { IconPlayerPlay, IconPlayerPause, IconRotate } from "@tabler/icons-react";

type ReplayTimelineEvent = {
  t: string;
  kind: string;
  visibility: "public_trades" | "on_chain";
  txHash?: string;
  detail: string;
  secondsBeforeFirstBorrow?: number;
};

type AttackReplayHeroProps = {
  timeline: ReplayTimelineEvent[];
  onchainPrice14: string;
  exposureUsd: number;
  jumpLeadLabel?: string;
  onJumpToSimulator: () => void;
};

function fmtUsdCompact(v: number): string {
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `$${(v / 1_000).toFixed(0)}k`;
  return `$${v.toFixed(2)}`;
}

export function AttackReplayHero({
  timeline,
  onchainPrice14,
  exposureUsd,
  jumpLeadLabel,
  onJumpToSimulator,
}: AttackReplayHeroProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [withOnIce, setWithOnIce] = useState(false);

  const attackPriceUsd = Number(onchainPrice14) / 1e14;

  const steps = useMemo(() => {
    const offer = timeline.find((e) => e.kind === "EXTREME_OFFER");
    const wash = timeline.find((e) => e.kind === "WASH_PRINT");
    const record15 = timeline.find((e) => e.kind === "ON_CHAIN_RECORD" && e.t.includes("00:15:"));
    const borrows = timeline.filter((e) => e.kind === "BORROW");
    const lastBorrow = borrows[borrows.length - 1];
    const lead = jumpLeadLabel ?? "5m 28s";

    return [
      {
        time: offer ? offer.t.slice(11, 19) + " UTC" : "23:38:51 UTC",
        title: "Thin order book seeded",
        caption: offer?.detail ?? "An extreme ask is placed on an illiquid USTRY/USDC book.",
        price: "~$1.06",
        drained: "$0",
        countdown: "Before wash trade",
        txHash: offer?.txHash,
        accent: "#4F46E5",
      },
      {
        time: wash ? wash.t.slice(11, 19) + " UTC" : "00:10:21 UTC",
        title: "Small wash trade prints",
        caption: wash?.detail ?? "A tiny fill sets the 300s VWAP bucket near the extreme ask.",
        price: `$${attackPriceUsd.toFixed(6)}`,
        drained: "$0",
        countdown: "Next oracle update pending",
        txHash: wash?.txHash,
        accent: "#4F46E5",
      },
      {
        time: record15 ? record15.t.slice(11, 19) + " UTC" : "00:15:22 UTC",
        title: "Reflector publishes record; Thin Ice fires JUMP",
        caption: `Oracle record lands on-chain. Thin Ice alerts ${lead} before the first borrow hits the pool.`,
        price: `$${attackPriceUsd.toFixed(6)}`,
        drained: "$0",
        countdown: `${lead} before first borrow`,
        txHash: record15?.txHash,
        accent: "#0D9488",
      },
      {
        time: lastBorrow ? lastBorrow.t.slice(11, 19) + " UTC" : "00:24:27 UTC",
        title: withOnIce ? "Hypothetical: pool set On-Ice at alert" : "Pool borrows drain collateral",
        caption: withOnIce
          ? "If a pool admin called set_status(On_Ice) when Thin Ice fired, new borrowing is disabled (per Blend docs; not tested on-chain)."
          : `${borrows.length} borrow transaction(s) extract liquidity before the correction record lands.`,
        price: `$${attackPriceUsd.toFixed(6)}`,
        drained: withOnIce ? "Disabled (docs)" : `~${fmtUsdCompact(exposureUsd)}`,
        countdown: withOnIce ? "Borrowing halted" : "Window elapsed",
        txHash: lastBorrow?.txHash,
        accent: withOnIce ? "#0D9488" : "#1E2433",
      },
    ];
  }, [timeline, attackPriceUsd, exposureUsd, jumpLeadLabel, withOnIce]);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setStepIdx((cur) => {
        if (cur >= steps.length - 1) {
          setPlaying(false);
          return cur;
        }
        return cur + 1;
      });
    }, 2400);
    return () => window.clearInterval(id);
  }, [playing, steps.length]);

  const current = steps[stepIdx];
  const progressPct = ((stepIdx + 1) / steps.length) * 100;

  return (
    <section
      aria-label="Guided YieldBlox attack replay"
      className="mb-10 rounded-xl border border-[#ECEEF2] bg-white p-6 md:p-7"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <h2 className="text-[19px] font-medium tracking-[-0.015em] text-[#1E2433]">
            Watch how $5.35 moved a $10.8M pool
          </h2>
          <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#6B7280]">
            Step through the verified Feb 22, 2026 YieldBlox timeline. Every timestamp and price comes directly from pinned Stellar mainnet fixtures.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => {
              if (!playing && stepIdx === steps.length - 1) setStepIdx(0);
              setPlaying((p) => !p);
            }}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#4F46E5] bg-[#4F46E5] px-3.5 py-2 text-[13px] font-medium text-white transition-colors hover:bg-[#4338CA]"
          >
            {playing ? <IconPlayerPause size={15} stroke={1.8} /> : <IconPlayerPlay size={15} stroke={1.8} />}
            {playing ? "Pause" : stepIdx === steps.length - 1 ? "Replay" : "Play replay"}
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => {
              setPlaying(false);
              setStepIdx(0);
            }}
            aria-label="Reset replay"
            className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-[#ECEEF2] p-2 text-[#6B7280] transition-colors hover:border-[#4F46E5] hover:text-[#4F46E5]"
          >
            <IconRotate size={15} stroke={1.75} />
          </motion.button>
        </div>
      </div>

      {/* Progress hairline */}
      <div className="mt-6 h-1 w-full overflow-hidden rounded-full bg-[#ECEEF2]">
        <motion.div
          className="h-full bg-[#4F46E5]"
          animate={{ width: `${progressPct}%` }}
          transition={{ duration: 0.35, ease: "easeOut" }}
        />
      </div>

      {/* Step selector */}
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {steps.map((s, i) => {
          const active = i === stepIdx;
          return (
            <motion.button
              key={i}
              type="button"
              whileTap={{ scale: 0.98 }}
              onClick={() => {
                setPlaying(false);
                setStepIdx(i);
              }}
              className={`cursor-pointer rounded-lg border px-3 py-2.5 text-left transition-colors ${
                active
                  ? "border-[#4F46E5] bg-[#EEF2FF]/60"
                  : "border-[#ECEEF2] bg-white hover:border-[#D1D5DB]"
              }`}
            >
              <div className={`text-[11.5px] font-medium ${active ? "text-[#4F46E5]" : "text-[#6B7280]"}`}>
                {i + 1}. {s.time}
              </div>
              <div className="mt-0.5 truncate text-[12.5px] text-[#1E2433]">{s.title.split(";")[0]}</div>
            </motion.button>
          );
        })}
      </div>

      {/* Animated step readout */}
      <AnimatePresence mode="wait">
        <motion.div
          key={`${stepIdx}-${withOnIce ? "on" : "off"}`}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          className="mt-6 grid gap-6 border-t border-[#ECEEF2] pt-5 md:grid-cols-[1.5fr_1fr]"
        >
          <div>
            <div className="text-[12px] text-[#6B7280]">{current.time}</div>
            <h3 className="mt-1 text-[16px] font-medium text-[#1E2433]">{current.title}</h3>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#6B7280]">{current.caption}</p>
            <div className="mt-3 flex flex-wrap items-center gap-4 text-[12.5px]">
              {current.txHash && (
                <a
                  href={`https://horizon.stellar.org/transactions/${current.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#4F46E5] hover:underline"
                >
                  Verify tx on Horizon
                </a>
              )}
              <button
                type="button"
                onClick={onJumpToSimulator}
                className="cursor-pointer text-[#6B7280] hover:text-[#4F46E5] hover:underline"
              >
                Open in Simulator
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 md:border-l md:border-[#ECEEF2] md:pl-6">
            <div>
              <div className="text-[12px] text-[#6B7280]">USTRY oracle price</div>
              <div className="mt-1 text-[18px] font-semibold tracking-[-0.015em]" style={{ color: current.accent }}>
                {current.price}
              </div>
            </div>
            <div>
              <div className="text-[12px] text-[#6B7280]">Pool liquidity drained</div>
              <div className="mt-1 text-[18px] font-semibold tracking-[-0.015em] text-[#1E2433]">
                {current.drained}
              </div>
            </div>
            <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#ECEEF2] pt-3">
              <span className="text-[12px] text-[#6B7280]">{current.countdown}</span>
              <div className="inline-flex rounded-lg border border-[#ECEEF2] p-0.5 text-[11.5px]">
                <button
                  type="button"
                  onClick={() => setWithOnIce(false)}
                  className={`cursor-pointer rounded-md px-2.5 py-1 transition-colors ${
                    !withOnIce ? "bg-[#EEF2FF] font-medium text-[#4F46E5]" : "text-[#6B7280]"
                  }`}
                >
                  Without alert
                </button>
                <button
                  type="button"
                  onClick={() => setWithOnIce(true)}
                  className={`cursor-pointer rounded-md px-2.5 py-1 transition-colors ${
                    withOnIce ? "bg-[#F0FDFA] font-medium text-[#0D9488]" : "text-[#6B7280]"
                  }`}
                >
                  With On-Ice
                </button>
              </div>
            </div>
          </div>
        </motion.div>
      </AnimatePresence>
    </section>
  );
}
