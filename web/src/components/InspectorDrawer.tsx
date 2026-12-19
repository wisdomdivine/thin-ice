import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { IconX } from "@tabler/icons-react";

export type InspectionSpec = {
  title: string;
  value: string;
  formula: string;
  inputs: string;
  fixtureFile: string;
  fixtureSha256: string;
  rows?: { label: string; detail: string; txHash?: string }[];
  note?: string;
};

export function InspectorDrawer({
  spec,
  onClose,
}: {
  spec: InspectionSpec | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!spec) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [spec, onClose]);

  return (
    <AnimatePresence>
      {spec && (
        <motion.div
          key="inspector-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex justify-end bg-[#1E2433]/25"
          onClick={onClose}
        >
          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label={`Inspect ${spec.title}`}
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-lg flex-col border-l border-[#ECEEF2] bg-white p-6 overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#ECEEF2] pb-4">
              <div>
                <div className="text-[12.5px] text-[#6B7280]">Metric Inspector</div>
                <h2 className="mt-0.5 text-[20px] font-semibold text-[#1E2433]">{spec.title}</h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close inspector"
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[#ECEEF2] text-[#6B7280] hover:border-[#1E2433] hover:text-[#1E2433]"
              >
                <IconX size={16} stroke={1.75} />
              </button>
            </div>

            <div className="mt-5 space-y-5 text-[13.5px]">
              <div>
                <div className="text-[12px] text-[#6B7280]">Computed value</div>
                <div className="mt-0.5 text-[22px] font-semibold text-[#4F46E5]">{spec.value}</div>
              </div>

              <div>
                <div className="text-[12px] text-[#6B7280]">Formula</div>
                <pre className="mt-1 overflow-x-auto rounded-lg border border-[#ECEEF2] bg-[#F9FAFB] p-3 font-mono text-[12px] text-[#1E2433]">
                  {spec.formula}
                </pre>
              </div>

              <div>
                <div className="text-[12px] text-[#6B7280]">Inputs</div>
                <p className="mt-0.5 text-[#374151]">{spec.inputs}</p>
              </div>

              <div>
                <div className="text-[12px] text-[#6B7280]">Source fixture</div>
                <div className="mt-0.5 font-mono text-[12px] text-[#1E2433]">{spec.fixtureFile}</div>
                <div className="mt-0.5 break-all font-mono text-[11px] text-[#6B7280]">
                  sha256: {spec.fixtureSha256 || "see fixtures/MANIFEST.sha256"}
                </div>
              </div>

              {spec.note && (
                <p className="rounded-lg border border-[#ECEEF2] bg-[#F9FAFB] px-3.5 py-2.5 text-[12.5px] text-[#6B7280]">
                  {spec.note}
                </p>
              )}

              {spec.rows && spec.rows.length > 0 && (
                <div>
                  <div className="mb-2 text-[12px] text-[#6B7280]">Underlying rows ({spec.rows.length})</div>
                  <div className="divide-y divide-[#ECEEF2] rounded-lg border border-[#ECEEF2]">
                    {spec.rows.map((r, i) => (
                      <div key={i} className="px-3.5 py-2.5">
                        <div className="text-[12.5px] font-medium text-[#1E2433]">{r.label}</div>
                        <div className="mt-0.5 text-[12px] text-[#6B7280]">{r.detail}</div>
                        {r.txHash && (
                          <a
                            href={`https://horizon.stellar.org/transactions/${r.txHash}`}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1 inline-block text-[11.5px] text-[#4F46E5] hover:underline"
                          >
                            View tx {r.txHash.slice(0, 12)}...
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
