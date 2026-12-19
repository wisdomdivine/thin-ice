import { motion } from "framer-motion";

export type TabItem = { id: string; label: string };

export function Tabs({
  items,
  active,
  onChange,
}: {
  items: TabItem[];
  active: string;
  onChange: (id: string) => void;
}) {
  return (
    <nav className="flex gap-7 overflow-x-auto border-b border-[#ECEEF2]" aria-label="Views">
      {items.map((item) => {
        const isActive = item.id === active;
        return (
          <motion.button
            key={item.id}
            type="button"
            onClick={() => onChange(item.id)}
            whileTap={{ scale: 0.97 }}
            className={`relative whitespace-nowrap pb-3 text-[14px] font-medium transition-colors cursor-pointer ${
              isActive ? "text-[#4F46E5]" : "text-[#6B7280] hover:text-[#374151]"
            }`}
          >
            {item.label}
            {isActive && (
              <motion.span
                layoutId="tab-underline"
                transition={{ type: "spring", stiffness: 420, damping: 34 }}
                className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#4F46E5]"
              />
            )}
          </motion.button>
        );
      })}
    </nav>
  );
}
