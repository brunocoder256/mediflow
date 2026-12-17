"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

type Side = "top" | "bottom";

export function Tooltip({
  content,
  children,
  side = "top",
  className,
  delay = 300,
}: {
  content: React.ReactNode;
  children: React.ReactElement;
  side?: Side;
  className?: string;
  delay?: number;
}) {
  const [open, setOpen] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = () => {
    if (!content) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), delay);
  };
  const hide = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setOpen(false);
  };

  React.useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  if (!content) return children;

  return (
    <span className="relative inline-flex" onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}>
      {children}
      {open && (
        <span
          role="tooltip"
          className={cn(
            "pointer-events-none absolute z-[70] whitespace-nowrap rounded-md border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md animate-in fade-in-0 zoom-in-95",
            side === "top" ? "bottom-full left-1/2 mb-2 -translate-x-1/2" : "top-full left-1/2 mt-2 -translate-x-1/2",
            className,
          )}
        >
          {content}
        </span>
      )}
    </span>
  );
}
