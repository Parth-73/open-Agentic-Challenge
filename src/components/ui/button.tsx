import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-sm text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-400 disabled:pointer-events-none disabled:opacity-50 cursor-pointer",
  {
    variants: {
      variant: {
        default:
          "bg-lime-400 text-zinc-950 border-2 border-lime-300 hover:bg-lime-300 shadow-[2px_2px_0px_#09090b]",
        purple:
          "bg-purple-600 text-white border-2 border-purple-400 hover:bg-purple-500 shadow-[2px_2px_0px_#09090b]",
        secondary:
          "bg-[#242429] text-zinc-100 border-2 border-zinc-600 hover:border-zinc-400 hover:bg-[#2d2d34]",
        outline:
          "border-2 border-zinc-600 bg-transparent text-zinc-200 hover:bg-zinc-800",
        ghost: "text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100",
        destructive:
          "bg-rose-600 text-white border-2 border-rose-400 hover:bg-rose-500 shadow-[2px_2px_0px_#09090b]",
      },
      size: {
        default: "h-8 px-3 py-1.5",
        sm: "h-7 px-2.5 text-[11px]",
        icon: "h-8 w-8 p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button
      ref={ref}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
);
Button.displayName = "Button";
