import type { AssetOracleStats } from "../../../contracts/types.js";
import { persistenceProbability } from "../../engine/src/index.js";

/**
 * Formats a one-page markdown listing report for `thinice metric <ASSET> --report`.
 * The exposure cap at grade B (10 x p50 print_to_move_10x) is explicitly labeled heuristic.
 */
export function formatListingReport(stats: AssetOracleStats): string {
  const emptyRate = stats.pctEmptyBuckets / 100;
  const pSurvive2 = persistenceProbability(emptyRate, 2) * 100;
  const pSurvive3 = persistenceProbability(emptyRate, 3) * 100;
  const gradeBCap = stats.printToMove.k10 * 10;
  const fmt = (v: number) =>
    v < 1
      ? `$${v.toFixed(4)}`
      : `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const startIso = new Date(stats.windowStart * 1000).toISOString();
  const endIso = new Date(stats.windowEnd * 1000).toISOString();

  return `# Listing Report: ${stats.asset}

- **Oracle source:** \`${stats.oracle}\` (300s resolution, SDEX/USDC)
- **Window:** \`${startIso}\` to \`${endIso}\`
- **Empty-bucket rate (24h):** \`${stats.pctEmptyBuckets.toFixed(1)}%\`
- **Carry-forward persistence (i.i.d. estimate):** \`P(N>=2) = ${pSurvive2.toFixed(1)}%\`, \`P(N>=3) = ${pSurvive3.toFixed(1)}%\`

## \`print_to_move\` (p50 USD notional)

| Multiplier | Print notional (USD) |
| --- | --- |
| \`k=2\` (2x move) | ${fmt(stats.printToMove.k2)} |
| \`k=10\` (10x move) | ${fmt(stats.printToMove.k10)} |
| \`k=100\` (100x move) | ${fmt(stats.printToMove.k100)} |

## Heuristic Exposure Cap (Grade B)

- **Suggested cap (10 x p50 \`print_to_move_10x\`):** **${fmt(gradeBCap)}**

> **Disclaimer:** This exposure cap is a **heuristic, not a safety guarantee**. \`k=10\` is a fixed stress multiple; the actual multiple an attacker needs depends on collateral factor, capital, and live pool depth. Re-run regularly as liquidity changes.
`;
}

export function oneLineError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.replace(/\s+/g, " ").trim();
}
