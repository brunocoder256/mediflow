import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Tooltip } from "@/components/ui/tooltip";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 active:scale-[0.98]",
  {
    variants: {
      variant: {
        default:
          "bg-[var(--primary)] text-[var(--primary-foreground)] shadow hover:bg-[var(--primary)]/90 hover:shadow-md hover:shadow-primary/20 hover:-translate-y-px",
        destructive:
          "bg-[var(--destructive)] text-[var(--destructive-foreground)] shadow-sm hover:bg-[var(--destructive)]/90 hover:-translate-y-px",
        outline:
          "border border-[var(--input)] bg-[var(--card)] shadow-sm hover:bg-[var(--accent)] hover:text-[var(--accent-foreground)] hover:-translate-y-px",
        soft:
          "bg-[var(--primary)]/10 text-[var(--primary-800)] shadow-sm hover:bg-[var(--primary)]/15 dark:bg-[var(--primary)]/15 dark:text-[var(--primary-800)] dark:hover:bg-[var(--primary)]/25",
        secondary:
          "bg-[var(--secondary)] text-[var(--secondary-foreground)] shadow-sm hover:bg-[var(--secondary)]/80 hover:-translate-y-px",
        ghost:
          "hover:bg-[var(--accent)] hover:text-[var(--accent-foreground)]",
        link: "text-[var(--primary)] underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 px-4 py-2",
        sm: "h-8 rounded-md px-3 text-xs",
        lg: "h-10 rounded-md px-8",
        icon: "h-9 w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
  loadingLabel?: string;
  tooltip?: React.ReactNode;
  tooltipSide?: "top" | "bottom";
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, loading = false, loadingLabel, children, disabled, tooltip, tooltipSide, title, ...props }, ref) => {
    const tip = tooltip ?? title;
    const btn = (
      <button
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        title={tip ? undefined : title}
        {...props}
      >
        {loading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            {loadingLabel && <span>{loadingLabel}</span>}
          </>
        ) : (
          children
        )}
      </button>
    );
    return tip ? <Tooltip content={tip} side={tooltipSide}>{btn}</Tooltip> : btn;
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
