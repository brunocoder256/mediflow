"use client";

import * as React from "react";

export function GlobalTooltip() {
  const [tip, setTip] = React.useState<{ text: string; x: number; y: number } | null>(null);
  const targetRef = React.useRef<HTMLElement | null>(null);
  const titleRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    const getText = (el: HTMLElement) => {
      const t = el.getAttribute("data-tooltip") || el.getAttribute("title") || el.getAttribute("aria-label");
      if (!t) return null;
      // avoid noisy tooltips on inputs with visible labels/placeholders unless explicitly titled
      const tag = el.tagName.toLowerCase();
      if (!el.getAttribute("data-tooltip") && !el.getAttribute("title")) {
        if (tag === "input" || tag === "textarea" || tag === "select") return null;
      }
      return t.trim() || null;
    };

    const show = (el: HTMLElement) => {
      const text = getText(el);
      if (!text) return;
      // suppress native title tooltip
      const native = el.getAttribute("title");
      if (native) {
        titleRef.current = native;
        el.removeAttribute("title");
        (el as any).__mfTitle = native;
      }
      targetRef.current = el;
      const r = el.getBoundingClientRect();
      setTip({ text, x: r.left + r.width / 2, y: r.top });
    };

    const hide = () => {
      const el = targetRef.current;
      if (el && (el as any).__mfTitle && !el.getAttribute("title")) {
        el.setAttribute("title", (el as any).__mfTitle);
        delete (el as any).__mfTitle;
      }
      targetRef.current = null;
      titleRef.current = null;
      setTip(null);
    };

    const onOver = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.("button,[role='button'],a,[data-tooltip],[title],input,select,textarea") as HTMLElement | null;
      if (!el) { hide(); return; }
      if (el === targetRef.current) return;
      hide();
      show(el);
    };
    const onOut = (e: MouseEvent) => {
      const el = targetRef.current;
      if (!el) return;
      const related = e.relatedTarget as Node | null;
      if (related && el.contains(related)) return;
      const next = (related as HTMLElement | null)?.closest?.("button,[role='button'],a,[data-tooltip],[title],input,select,textarea");
      if (next === el) return;
      hide();
    };
    const onFocus = (e: FocusEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.("button,[role='button'],a,[data-tooltip],[title],input,select,textarea") as HTMLElement | null;
      if (!el) return;
      hide();
      show(el);
    };
    const onBlur = () => hide();
    const onScroll = () => hide();

    document.addEventListener("mouseover", onOver);
    document.addEventListener("mouseout", onOut);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", onBlur);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mouseover", onOver);
      document.removeEventListener("mouseout", onOut);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("focusout", onBlur);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, []);

  if (!tip) return null;
  const above = tip.y > 60;
  const style: React.CSSProperties = {
    position: "fixed",
    left: Math.min(Math.max(8, tip.x), (typeof window !== "undefined" ? window.innerWidth : 1000) - 8),
    top: above ? tip.y - 8 : tip.y + 28,
    transform: `translate(-50%, ${above ? "-100%" : "0"})`,
    zIndex: 10000,
    pointerEvents: "none",
    maxWidth: 260,
  };
  return (
    <div role="tooltip" style={style} className="rounded-md border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md whitespace-normal">
      {tip.text}
    </div>
  );
}
