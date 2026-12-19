import { motion } from "framer-motion";

export function Header() {
  return (
    <motion.header
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: "easeOut" }}
      className="w-full border-b border-[#ECEEF2] bg-white"
    >
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-6 md:px-10">
        <a
          href="#top"
          className="text-[15px] font-semibold tracking-tight text-[#4F46E5]"
        >
          Thin Ice
        </a>
        <a
          href="https://github.com/wisdomdivine/thin-ice"
          target="_blank"
          rel="noreferrer"
          className="text-[14px] font-medium text-[#6B7280] transition-colors hover:text-[#4F46E5]"
        >
          Repository
        </a>
      </div>
    </motion.header>
  );
}
