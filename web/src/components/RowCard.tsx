import { motion } from "framer-motion";
import type { ReactNode } from "react";

export function RowCard({
  title,
  subtitle,
  meta,
  accent,
  onClick,
  index = 0,
}: {
  title: string;
  subtitle: string;
  meta: ReactNode;
  accent?: string;
  onClick: () => void;
  index?: number;
}) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, delay: Math.min(index * 0.03, 0.24), ease: "easeOut" }}
      whileTap={{ scale: 0.992 }}
      className="group flex w-full flex-col gap-3 rounded-xl border border-[#ECEEF2] bg-white px-5 py-4 text-left transition-colors hover:border-[#C7D2FE] sm:flex-row sm:items-center sm:justify-between cursor-pointer"
    >
      <div className="flex min-w-0 items-start gap-3.5">
        {accent && (
          <span
            className="mt-[7px] h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: accent }}
            aria-hidden="true"
          />
        )}
        <div className="min-w-0">
          <div className="truncate text-[15px] font-medium text-[#1E2433] transition-colors group-hover:text-[#4F46E5]">
            {title}
          </div>
          <div className="mt-0.5 text-[13.5px] font-normal text-[#6B7280] leading-relaxed">
            {subtitle}
          </div>
        </div>
      </div>
      <div className="shrink-0 text-[13.5px] font-medium text-[#4F46E5] sm:text-right">
        {meta}
      </div>
    </motion.button>
  );
}
