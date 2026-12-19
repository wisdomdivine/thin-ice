import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { IconChevronDown } from "@tabler/icons-react";

export type SelectOption = { value: string; label: string };

export function FilterSelect({
  value,
  options,
  onChange,
  label,
}: {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const current = options.find((o) => o.value === value)?.label ?? value;

  return (
    <div ref={ref} className="relative inline-block">
      <motion.button
        type="button"
        aria-label={label}
        whileTap={{ scale: 0.98 }}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-lg border border-[#ECEEF2] bg-white px-3.5 py-2 text-[13.5px] font-medium text-[#374151] transition-colors hover:border-[#D1D5DB] cursor-pointer"
      >
        <span>{current}</span>
        <motion.span animate={{ rotate: open ? 180 : 0 }} transition={{ duration: 0.18 }}>
          <IconChevronDown size={15} stroke={1.75} className="text-[#6B7280]" />
        </motion.span>
      </motion.button>

      <AnimatePresence>
        {open && (
          <motion.ul
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            className="absolute right-0 z-20 mt-2 min-w-[210px] rounded-xl border border-[#ECEEF2] bg-white py-1.5"
          >
            {options.map((opt) => (
              <li key={opt.value}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center px-3.5 py-2 text-left text-[13.5px] transition-colors cursor-pointer ${
                    opt.value === value
                      ? "font-medium text-[#4F46E5] bg-[#EEF2FF]/60"
                      : "text-[#374151] hover:bg-[#F9FAFB]"
                  }`}
                >
                  {opt.label}
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
