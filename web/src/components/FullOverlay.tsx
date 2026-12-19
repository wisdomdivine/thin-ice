import { useEffect, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { IconX } from "@tabler/icons-react";

export function FullOverlay({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          className="fixed inset-0 z-50 flex h-screen w-screen flex-col bg-white overflow-y-auto"
        >
          <div className="mx-auto flex w-full max-w-3xl items-center justify-between border-b border-[#ECEEF2] px-6 py-5 md:px-10">
            <h2 className="text-[18px] font-semibold text-[#1E2433]">{title}</h2>
            <motion.button
              type="button"
              onClick={onClose}
              whileTap={{ scale: 0.94 }}
              aria-label="Close detail view"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#ECEEF2] text-[#6B7280] transition-colors hover:border-[#C7D2FE] hover:text-[#4F46E5] cursor-pointer"
            >
              <IconX size={18} stroke={1.75} />
            </motion.button>
          </div>
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.24, ease: "easeOut" }}
            className="mx-auto w-full max-w-3xl flex-1 px-6 py-10 md:px-10"
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
