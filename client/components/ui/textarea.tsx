import * as React from 'react';
import { cn } from '@/lib/utils';

const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<'textarea'>>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        className={cn(
          'flex min-h-[80px] w-full rounded-lg border border-[var(--q-border)] bg-[var(--q-surface)] px-3 py-2 text-xs text-[var(--q-ink)] placeholder:text-[var(--q-muted)] transition-colors outline-none focus:border-[var(--q-accent)] focus:bg-[var(--q-card)] disabled:cursor-not-allowed disabled:opacity-50',
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Textarea.displayName = 'Textarea';

export { Textarea };
