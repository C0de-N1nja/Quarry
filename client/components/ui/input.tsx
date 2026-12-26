import * as React from 'react';
import { cn } from '@/lib/utils';

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          'flex h-9 w-full rounded-lg border border-[var(--q-border)] bg-[var(--q-surface)] px-3 py-1 text-xs text-[var(--q-ink)] placeholder:text-[var(--q-muted)] transition-colors outline-none focus:border-[var(--q-accent)] focus:bg-[var(--q-card)] disabled:cursor-not-allowed disabled:opacity-50',
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Input.displayName = 'Input';

export { Input };
