import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-sm border-2 px-2 py-0.5 text-[11px] font-semibold transition-colors",
  {
    variants: {
      variant: {
        default: "border-zinc-600 bg-zinc-800 text-zinc-200",
        success: "border-lime-500 bg-lime-950 text-lime-300",
        warning: "border-fuchsia-500 bg-fuchsia-950 text-fuchsia-300",
        destructive: "border-rose-500 bg-rose-950 text-rose-300",
        info: "border-purple-500 bg-purple-950 text-purple-300",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant, className }))} {...props} />;
}
