export type GradeRow = {
  id: string;
  asset: string;
  context: string;
  oracleKind: "Reflector DEX-only" | "Reflector CEX+DEX";
  p50Print10x: string;
  persistence2: string;
  grade: "A" | "B" | "C" | "D" | "F" | "NOT_ASSESSED";
  reason: string;
};

/**
 * Historical YieldBlox replay row + aggregate asset-level control rows.
 * Per SECURITY.md, does not publish a ranked list of exploitable live pools.
 */
export const GRADE_ROWS: GradeRow[] = [
  {
    id: "ustry-feb21",
    asset: "USTRY (Feb 21, 2026 replay)",
    context: "Historical YieldBlox pool · Reflector Stellar DEX feed CALI2BY...",
    oracleKind: "Reflector DEX-only",
    p50Print10x: "$0.2213",
    persistence2: "78.5%",
    grade: "F",
    reason: "100% of active 300s buckets movable 10x for under $1,000 against ~$10.8M pool exposure (ratio ~4.88e7).",
  },
  {
    id: "xlm-live",
    asset: "XLM (Dec 19, 2026)",
    context: "Aggregate Stellar-on-chain volume (SDEX + Classic LPs + Aqua 24h avg)",
    oracleKind: "Reflector DEX-only",
    p50Print10x: "$57,225.27",
    persistence2: "0.0%",
    grade: "A",
    reason: "Every 300s bucket active (0% empty). Against $20.7K unborrowed reference exposure, ratio is 0.4.",
  },
  {
    id: "usdc-live",
    asset: "USDC (Dec 19, 2026)",
    context: "Aggregate Stellar-on-chain volume via XLM/USDC + Aqua 24h avg",
    oracleKind: "Reflector DEX-only",
    p50Print10x: "$50,943.79",
    persistence2: "0.0%",
    grade: "B",
    reason: "Every 300s bucket active (0% empty). Against $65.8K unborrowed reference exposure, ratio is 1.3.",
  },
  {
    id: "eurc-live",
    asset: "EURC (Dec 19, 2026)",
    context: "Aggregate Stellar-on-chain volume (SDEX + cross XLM + Aqua 24h avg)",
    oracleKind: "Reflector DEX-only",
    p50Print10x: "$1,162.91",
    persistence2: "0.0%",
    grade: "C",
    reason: "Ratio is 71.3 against $82.9K reference exposure; Sushi Soroban swaps not yet indexed.",
  },
  {
    id: "pyusd-live",
    asset: "PYUSD (Dec 19, 2026)",
    context: "Aggregate Stellar-on-chain volume (SDEX + cross XLM + Aqua 24h avg)",
    oracleKind: "Reflector DEX-only",
    p50Print10x: "$220.98",
    persistence2: "2.4%",
    grade: "D",
    reason: "Ratio is 375.2 against $82.9K reference exposure (down from F / 6,035.3 without cross XLM + Aqua volume).",
  },
  {
    id: "cex-dex-example",
    asset: "External CEX+DEX feed example",
    context: "Reflector CEX+DEX feed CAFJZQW... (e.g., FixedV2)",
    oracleKind: "Reflector CEX+DEX",
    p50Print10x: "n/a",
    persistence2: "n/a",
    grade: "NOT_ASSESSED",
    reason: "Oracle CAFJZQ...4DLN is not verified Reflector Stellar-DEX-only (CALI2B...); Stellar-on-chain volume does not model global CEX liquidity.",
  },
];
