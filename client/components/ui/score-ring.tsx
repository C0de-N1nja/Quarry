'use client';

import React from 'react';
import { cn } from '@/lib/utils';

interface ScoreRingProps {
  score: number;
  size?: number;
  className?: string;
}

/**
 * Compact radial Opportunity Score arc using Quarry's signature Mineral Teal
 * for high-value leads (>= 75), neutral muted tones for lower scores.
 */
export function ScoreRing({ score, size = 24, className }: ScoreRingProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  const stroke = 2.4;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - clamped / 100);
  const strokeColor = clamped >= 75 ? 'var(--q-brand)' : clamped >= 55 ? 'var(--q-ink)' : 'var(--q-border-strong)';

  return (
    <span className={cn('inline-flex items-center gap-2', className)} title={`Opportunity Score: ${clamped}/100`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90 shrink-0">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--q-border)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={strokeColor}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 280ms ease' }}
        />
      </svg>
      <span className="text-xs font-mono font-semibold tabular-nums text-[var(--q-ink)]">
        {clamped}
      </span>
    </span>
  );
}
