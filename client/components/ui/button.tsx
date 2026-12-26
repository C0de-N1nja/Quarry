import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-xs font-medium transition-colors cursor-pointer disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--q-accent)]/40',
  {
    variants: {
      variant: {
        default:
          'bg-[var(--q-cta-bg)] text-[var(--q-cta-fg)] shadow-xs hover:bg-[var(--q-cta-hover)]',
        secondary:
          'bg-[var(--q-card)] text-[var(--q-ink)] border border-[var(--q-border)] shadow-xs hover:bg-[var(--q-hover)] hover:border-[var(--q-border-strong)]',
        outline:
          'bg-transparent text-[var(--q-ink)] border border-[var(--q-border)] hover:bg-[var(--q-hover)]',
        ghost:
          'bg-transparent text-[var(--q-muted)] hover:bg-[var(--q-hover)] hover:text-[var(--q-ink)]',
        destructive:
          'bg-[var(--q-danger-soft)] text-[var(--q-danger)] border border-[var(--q-danger-border)] hover:opacity-90'
      },
      size: {
        default: 'h-9 px-3.5',
        sm: 'h-8 px-2.5 text-[11px]',
        xs: 'h-7 px-2 text-[11px]',
        lg: 'h-10 px-5 text-sm',
        icon: 'h-8 w-8'
      }
    },
    defaultVariants: {
      variant: 'default',
      size: 'default'
    }
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, type = 'button', ...props }, ref) => {
    return (
      <button
        type={type}
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';

export { Button, buttonVariants };
