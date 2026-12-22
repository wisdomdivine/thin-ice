import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

type OracleWatchAlert = {
  t: string;
  kind: string;
  severity: string;
  evidence: string;
  record: { ts: number; price: number; ledger: number; txHash: string };
};

export function WebhookPreview({
  alert,
  exposureUsd,
  leadLabel,
}: {
  alert: OracleWatchAlert | undefined;
  exposureUsd: number;
  leadLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!alert) return null;

  const payload = {
    t: alert.t,
    kind: alert.kind,
    severity: alert.severity,
    asset: { code: "USTRY", index: 13 },
    record: alert.record,
    evidence: alert.evidence,
    leadToFirstBorrow: leadLabel,
    pool: {
      poolId: "historical_on_ice (redacted)",
      poolStatus: "on_ice",
      exposureBasisUsd: exposureUsd,
      runbook: "Pool admin: consider set_status(On_Ice); borrowing is disabled while On-Ice (Blend docs). Not tested by this tool.",
    },
  };

  const jsonStr = JSON.stringify(payload, null, 2);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(jsonStr);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard blocked
    }
  };

  return (
    <div className="mt-8 rounded-xl border border-[#ECEEF2] bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-[14.5px] font-medium text-[#1E2433]">Webhook alert preview</h3>
          <p className="mt-0.5 text-[12.5px] text-[#6B7280]">
            Structured JSON payload sent to Slack, Discord, or PagerDuty when <span className="font-mono">thinice oracle watch --webhook</span> fires.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="cursor-pointer rounded-lg border border-[#ECEEF2] px-3 py-1.5 text-[12.5px] text-[#374151] transition-colors hover:border-[#4F46E5] hover:text-[#4F46E5]"
        >
          {open ? "Hide payload" : "Preview JUMP payload"}
        </button>
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="overflow-hidden"
          >
            <div className="mt-4 flex items-center justify-between border-t border-[#ECEEF2] pt-3">
              <span className="text-[12px] text-[#0D9488]">
                Fired {leadLabel} before first borrow (replay fixture)
              </span>
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="cursor-pointer rounded-md border border-[#ECEEF2] px-2.5 py-1 text-[12px] text-[#374151] hover:border-[#4F46E5] hover:text-[#4F46E5]"
              >
                {copied ? "Copied JSON" : "Copy JSON"}
              </button>
            </div>
            <pre className="mt-2 overflow-x-auto rounded-lg border border-[#ECEEF2] bg-[#F9FAFB] p-3.5 text-[11.5px] leading-relaxed text-[#1E2433]">
              {jsonStr}
            </pre>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
