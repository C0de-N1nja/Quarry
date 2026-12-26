'use client';

import * as React from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

type ParsedItem =
  | { kind: 'group'; label: string }
  | { kind: 'option'; value: string; label: React.ReactNode; text: string; disabled: boolean };

function extractText(node: React.ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return '';
}

function parseChildren(children: React.ReactNode, out: ParsedItem[] = []): ParsedItem[] {
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    const props = child.props as {
      children?: React.ReactNode;
      label?: string;
      value?: string | number;
      disabled?: boolean;
    };
    if (child.type === React.Fragment) {
      parseChildren(props.children, out);
      return;
    }
    if (child.type === 'optgroup') {
      if (props.label) out.push({ kind: 'group', label: String(props.label) });
      parseChildren(props.children, out);
      return;
    }
    if (child.type === 'option') {
      const text = extractText(props.children);
      const val = props.value !== undefined ? String(props.value) : text;
      out.push({
        kind: 'option',
        value: val,
        label: props.children,
        text,
        disabled: Boolean(props.disabled),
      });
    }
  });
  return out;
}

export interface SelectProps {
  value?: string | number;
  defaultValue?: string | number;
  onChange?: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  className?: string;
  menuClassName?: string;
  leadingIcon?: React.ReactNode;
  placeholder?: string;
  title?: string;
  'aria-label'?: string;
  id?: string;
  name?: string;
  align?: 'start' | 'end';
  minMenuWidth?: number;
  children: React.ReactNode;
}

export const Select = React.forwardRef<HTMLButtonElement, SelectProps>(function Select(
  {
    value,
    defaultValue,
    onChange,
    onValueChange,
    disabled = false,
    className,
    menuClassName,
    leadingIcon,
    placeholder = 'Select...',
    title,
    'aria-label': ariaLabel,
    id,
    name,
    align = 'start',
    minMenuWidth = 176,
    children,
  },
  forwardedRef
) {
  const items = React.useMemo(() => parseChildren(children), [children]);
  const options = React.useMemo(
    () => items.filter((i): i is Extract<ParsedItem, { kind: 'option' }> => i.kind === 'option'),
    [items]
  );

  const isControlled = value !== undefined;
  const [internalVal, setInternalVal] = React.useState<string>(
    defaultValue !== undefined ? String(defaultValue) : (options[0]?.value ?? '')
  );
  const currentValue = isControlled ? String(value) : internalVal;

  const selectedOption = options.find((o) => o.value === currentValue);
  const [open, setOpen] = React.useState(false);
  const [activeIdx, setActiveIdx] = React.useState(-1);
  const [mounted, setMounted] = React.useState(false);
  const [coords, setCoords] = React.useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);

  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const menuRef = React.useRef<HTMLDivElement | null>(null);
  const listboxId = React.useId();

  React.useEffect(() => {
    setMounted(true);
  }, []);

  const setMergedRef = React.useCallback(
    (node: HTMLButtonElement | null) => {
      triggerRef.current = node;
      if (typeof forwardedRef === 'function') forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    },
    [forwardedRef]
  );

  const updatePosition = React.useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const gap = 6;
    const pad = 8;
    const spaceBelow = window.innerHeight - rect.bottom - gap - pad;
    const spaceAbove = rect.top - gap - pad;
    const openUp = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(288, openUp ? spaceAbove : spaceBelow));
    const width = Math.min(Math.max(rect.width, minMenuWidth), Math.min(340, window.innerWidth - pad * 2));

    let left = align === 'end' ? rect.right - width : rect.left;
    if (left + width > window.innerWidth - pad) left = window.innerWidth - pad - width;
    if (left < pad) left = pad;

    setCoords(
      openUp
        ? { bottom: window.innerHeight - rect.top + gap, left, width, maxHeight }
        : { top: rect.bottom + gap, left, width, maxHeight }
    );
  }, [align, minMenuWidth]);

  React.useEffect(() => {
    if (!open) return;
    updatePosition();
    const idx = options.findIndex((o) => o.value === currentValue && !o.disabled);
    setActiveIdx(idx >= 0 ? idx : options.findIndex((o) => !o.disabled));

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleScrollOrResize = (e: Event) => {
      if (e.type === 'scroll' && menuRef.current?.contains(e.target as Node)) return;
      updatePosition();
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open, updatePosition, options, currentValue]);

  React.useEffect(() => {
    if (!open || activeIdx < 0 || !menuRef.current) return;
    const node = menuRef.current.querySelector<HTMLElement>(`[data-opt-idx="${activeIdx}"]`);
    node?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIdx]);

  const commit = (val: string) => {
    if (!isControlled) setInternalVal(val);
    onValueChange?.(val);
    onChange?.({ target: { value: val } } as React.ChangeEvent<HTMLSelectElement>);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const moveActive = (delta: number) => {
    if (!options.length) return;
    let next = activeIdx;
    for (let i = 0; i < options.length; i++) {
      next = (next + delta + options.length) % options.length;
      if (!options[next].disabled) {
        setActiveIdx(next);
        return;
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        setOpen(false);
      }
      return;
    }
    if (e.key === 'Tab') {
      setOpen(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) setOpen(true);
      else moveActive(1);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) setOpen(true);
      else moveActive(-1);
      return;
    }
    if (open && e.key === 'Home') {
      e.preventDefault();
      const first = options.findIndex((o) => !o.disabled);
      if (first >= 0) setActiveIdx(first);
      return;
    }
    if (open && e.key === 'End') {
      e.preventDefault();
      for (let i = options.length - 1; i >= 0; i--) {
        if (!options[i].disabled) {
          setActiveIdx(i);
          break;
        }
      }
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!open) setOpen(true);
      else if (activeIdx >= 0 && options[activeIdx] && !options[activeIdx].disabled) {
        commit(options[activeIdx].value);
      }
    }
  };

  let optionCursor = 0;

  return (
    <>
      <button
        ref={setMergedRef}
        id={id}
        name={name}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        title={title}
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        onKeyDown={handleKeyDown}
        className={cn(
          'inline-flex items-center justify-between gap-2 whitespace-nowrap text-left rounded-lg h-8 px-2.5 text-xs font-medium bg-[var(--q-card)] text-[var(--q-ink)] border border-[var(--q-border)] shadow-xs transition-colors outline-none cursor-pointer',
          'hover:bg-[var(--q-surface)]/80 focus-visible:border-[var(--q-ink)]/50 focus-visible:ring-2 focus-visible:ring-[var(--q-ink)]/10',
          'disabled:opacity-50 disabled:cursor-not-allowed',
          className
        )}
      >
        <span className="inline-flex items-center gap-1.5 min-w-0">
          {leadingIcon && <span className="shrink-0 flex items-center">{leadingIcon}</span>}
          <span className={cn('truncate', !selectedOption && 'text-[var(--q-muted)]')}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={cn(
            'w-3.5 h-3.5 shrink-0 text-[var(--q-muted)] transition-transform duration-150',
            open && 'rotate-180 text-[var(--q-ink)]'
          )}
        />
      </button>

      {mounted &&
        open &&
        coords &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            style={{
              position: 'fixed',
              top: coords.top,
              bottom: coords.bottom,
              left: coords.left,
              width: coords.width,
              maxHeight: coords.maxHeight,
              zIndex: 9999,
            }}
            className={cn(
              'overflow-y-auto overscroll-contain rounded-xl border border-[var(--q-border)] bg-[var(--q-card)] p-1 text-[var(--q-ink)]',
              'shadow-[0_12px_32px_rgba(0,0,0,0.12),0_2px_6px_rgba(0,0,0,0.06)] dark:shadow-[0_14px_36px_rgba(0,0,0,0.55)]',
              menuClassName
            )}
          >
            {items.map((item, i) => {
              if (item.kind === 'group') {
                return (
                  <div
                    key={`g-${i}`}
                    className={cn(
                      'px-2.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--q-muted)] select-none',
                      i > 0 && 'mt-1 border-t border-[var(--q-border)]/70'
                    )}
                  >
                    {item.label}
                  </div>
                );
              }
              const idx = optionCursor++;
              const selected = item.value === currentValue;
              const highlighted = idx === activeIdx;
              return (
                <button
                  key={`o-${i}-${item.value}`}
                  type="button"
                  role="option"
                  data-opt-idx={idx}
                  aria-selected={selected}
                  disabled={item.disabled}
                  onMouseEnter={() => !item.disabled && setActiveIdx(idx)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => !item.disabled && commit(item.value)}
                  className={cn(
                    'w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left transition-colors outline-none cursor-pointer',
                    highlighted && !item.disabled && 'bg-[var(--q-surface)] text-[var(--q-ink)]',
                    selected ? 'font-medium text-[var(--q-ink)]' : 'font-normal text-[var(--q-ink)]/90',
                    item.disabled && 'opacity-45 cursor-not-allowed'
                  )}
                >
                  <span className="truncate">{item.label}</span>
                  {selected && <Check className="w-3.5 h-3.5 shrink-0 text-[var(--q-ink)]" />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
});
