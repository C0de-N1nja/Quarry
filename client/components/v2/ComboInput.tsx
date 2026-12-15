'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';

export interface ComboOption {
  value: string;
  label?: string;
  badge?: string;
}

interface ComboInputProps {
  value: string;
  onChange: (nextValue: string) => void;
  options: ComboOption[];
  placeholder?: string;
  allowCustom?: boolean;
  emptyText?: string;
  ariaLabel?: string;
}

/**
 * Searchable combobox that lets users either pick from guided presets
 * or type any custom value freely.
 */
export function ComboInput({
  value,
  onChange,
  options,
  placeholder,
  allowCustom = true,
  emptyText = 'No matching suggestions',
  ariaLabel,
}: ComboInputProps) {
  const [open, setOpen] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, []);

  const query = value.trim().toLowerCase();

  const filtered = useMemo(() => {
    if (!query) return options;
    return options.filter(opt => {
      const target = (opt.label || opt.value).toLowerCase();
      return target.includes(query);
    });
  }, [options, query]);

  const hasExactMatch = useMemo(() => {
    if (!query) return true;
    return options.some(opt => opt.value.toLowerCase() === query);
  }, [options, query]);

  const showCustomRow = allowCustom && Boolean(value.trim()) && !hasExactMatch;
  const totalItems = filtered.length + (showCustomRow ? 1 : 0);

  useEffect(() => {
    setHighlightIndex(0);
  }, [query, open]);

  const selectValue = (nextVal: string) => {
    onChange(nextVal);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setOpen(true);
      return;
    }
    if (!open) return;

    if (e.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (totalItems > 0) setHighlightIndex(i => (i + 1) % totalItems);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (totalItems > 0) setHighlightIndex(i => (i - 1 + totalItems) % totalItems);
      return;
    }
    if (e.key === 'Enter' && totalItems > 0) {
      e.preventDefault();
      if (highlightIndex < filtered.length) {
        selectValue(filtered[highlightIndex].value);
      } else if (showCustomRow) {
        selectValue(value.trim());
      }
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <div
        className="flex items-center h-8 px-2.5 rounded-[7px] gap-1"
        style={{
          backgroundColor: 'var(--q-bg)',
          border: '1px solid var(--q-border)',
        }}
      >
        <input
          type="text"
          value={value}
          aria-label={ariaLabel}
          onChange={e => {
            onChange(e.target.value);
            if (!open) setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="w-full bg-transparent text-xs outline-none"
          style={{ color: 'var(--q-ink)' }}
        />
        {value && (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => {
              onChange('');
              setOpen(true);
            }}
            className="p-0.5 rounded hover:bg-[var(--q-hover)]"
            style={{ color: 'var(--q-muted)' }}
            aria-label="Clear"
          >
            <X className="w-3 h-3" />
          </button>
        )}
        <button
          type="button"
          tabIndex={-1}
          onClick={() => setOpen(v => !v)}
          className="p-0.5 rounded hover:bg-[var(--q-hover)]"
          style={{ color: 'var(--q-muted)' }}
          aria-label="Toggle suggestions"
        >
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {open && (
        <div
          className="absolute left-0 right-0 top-full mt-1.5 rounded-xl p-1.5 shadow-xl z-[1200] max-h-56 overflow-y-auto"
          style={{
            backgroundColor: 'var(--q-card)',
            border: '1px solid var(--q-border)',
          }}
        >
          {filtered.map((opt, idx) => {
            const isHighlighted = idx === highlightIndex;
            const isSelected = value.trim().toLowerCase() === opt.value.toLowerCase();
            return (
              <button
                key={opt.value}
                type="button"
                onMouseDown={e => {
                  e.preventDefault();
                  selectValue(opt.value);
                }}
                onMouseEnter={() => setHighlightIndex(idx)}
                className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors"
                style={{
                  color: 'var(--q-ink)',
                  backgroundColor: isHighlighted || isSelected ? 'var(--q-hover)' : 'transparent',
                }}
              >
                <span className="truncate">{opt.label || opt.value}</span>
                {opt.badge && (
                  <span
                    className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full shrink-0"
                    style={{
                      backgroundColor: 'var(--q-ok-soft)',
                      color: 'var(--q-ok)',
                      border: '1px solid var(--q-ok-border)',
                    }}
                  >
                    {opt.badge}
                  </span>
                )}
              </button>
            );
          })}

          {showCustomRow && (
            <button
              type="button"
              onMouseDown={e => {
                e.preventDefault();
                selectValue(value.trim());
              }}
              onMouseEnter={() => setHighlightIndex(filtered.length)}
              className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2"
              style={{
                color: 'var(--q-muted)',
                backgroundColor: highlightIndex === filtered.length ? 'var(--q-hover)' : 'transparent',
              }}
            >
              <span className="truncate">
                Use custom: <strong style={{ color: 'var(--q-ink)' }}>&quot;{value.trim()}&quot;</strong>
              </span>
            </button>
          )}

          {totalItems === 0 && (
            <div className="px-2.5 py-2 text-[11px]" style={{ color: 'var(--q-muted)' }}>
              {emptyText}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
