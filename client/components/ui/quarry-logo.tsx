'use client';

import React from 'react';

interface QuarryLogoProps {
  size?: number;
  className?: string;
}

/**
 * Bespoke geometric Quarry mark: dark faceted frame with an etched Q ring
 * and a signature Deep Mineral Teal diamond tail.
 */
export function QuarryLogo({ size = 28, className }: QuarryLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Quarry"
    >
      <rect x="1" y="1" width="30" height="30" rx="8" fill="#171717" />
      <rect x="1.5" y="1.5" width="29" height="29" rx="7.5" stroke="rgba(255,255,255,0.12)" />
      {/* Carved octagonal/mineral Q ring */}
      <path
        d="M16 8C11.582 8 8 11.582 8 16C8 20.418 11.582 24 16 24C17.657 24 19.196 23.496 20.473 22.632L18.2 20.36C17.563 20.766 16.809 21 16 21C13.239 21 11 18.761 11 16C11 13.239 13.239 11 16 11C18.761 11 21 13.239 21 16C21 16.809 20.766 17.563 20.36 18.2L22.632 20.473C23.496 19.196 24 17.657 24 16C24 11.582 20.418 8 16 8Z"
        fill="#FAFAFA"
      />
      {/* Signature Mineral Teal faceted cut / Q tail */}
      <path
        d="M18.4 18.4L21.5 18.4L24.5 21.4L24.5 24.5L21.4 24.5L18.4 21.5V18.4Z"
        fill="#14B8A6"
      />
    </svg>
  );
}
