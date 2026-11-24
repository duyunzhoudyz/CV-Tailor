import React, { useId } from 'react';
import { cx } from '@/utils/cx';

export const BRAND_NAME_ZH = '简匠';
export const BRAND_NAME_EN = 'TailorCV';
export const BRAND_TAGLINE = '一母多投 · 本地优先简历精排工作台';
export const BRAND_REPO_URL = 'https://github.com/duyunzhoudyz/tailorcv';
export const BRAND_SECURITY_EMAIL = 'security@tailorcv.dev';

export interface BrandLogoMarkProps {
  className?: string;
}

/**
 * Editorial pressroom emblem for TailorCV (简匠):
 * precision A4 sheet silhouette with folded corner, alignment rules, and registration dot.
 */
export const BrandLogoMark: React.FC<BrandLogoMarkProps> = ({
  className = 'size-8 shrink-0',
}) => {
  const gradId = useId();

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      className={cx('shrink-0', className)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={gradId}
          x1="8"
          y1="6"
          x2="56"
          y2="58"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="var(--color-accent-700, #1D4ED8)" />
          <stop offset="100%" stopColor="var(--color-accent-500, #2563EB)" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#${gradId})`} />
      {/* Subtle pressroom inner frame */}
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="14"
        stroke="white"
        strokeOpacity="0.16"
        strokeWidth="1.5"
      />
      {/* A4 paper contour with dog-ear fold */}
      <path
        d="M21 15.5h15.5l8.5 8.5v22a2.5 2.5 0 0 1-2.5 2.5H21A2.5 2.5 0 0 1 18.5 46V18a2.5 2.5 0 0 1 2.5-2.5Z"
        stroke="#FFFFFF"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <path
        d="M36.5 15.5V24H45"
        stroke="#FFFFFF"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Structured typesetting lines */}
      <path
        d="M24.5 29.5h14M24.5 36h10M24.5 42h6.5"
        stroke="#DBEAFE"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      {/* Precision registration dot */}
      <circle cx="40.5" cy="41.5" r="3.5" fill="#7DD3FC" />
    </svg>
  );
};

export interface BrandWordmarkProps {
  /** Compact mode hides the Chinese secondary badge on tight headers if desired. */
  showChineseBadge?: boolean;
  /** Render compact 28px mark vs default 32px mark. */
  size?: 'sm' | 'md';
  /** Optional subtitle below brand name on wide surfaces. */
  subtitle?: string;
  className?: string;
}

/**
 * Non-wrapping brand lockup for TailorCV (简匠).
 * Enforces shrink-0 + whitespace-nowrap so tight 1024px toolbars never break the name across lines.
 */
export const BrandWordmark: React.FC<BrandWordmarkProps> = ({
  showChineseBadge = true,
  size = 'md',
  subtitle,
  className,
}) => (
  <span
    className={cx(
      'inline-flex shrink-0 items-center gap-2.5 whitespace-nowrap select-none',
      className,
    )}
  >
    <BrandLogoMark className={size === 'sm' ? 'size-7 shrink-0' : 'size-8 shrink-0'} />
    <span className="inline-flex shrink-0 flex-col leading-none">
      <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
        <span
          translate="no"
          className={cx(
            'shrink-0 whitespace-nowrap tracking-tight text-text-primary',
            size === 'sm' ? 'text-body-semibold' : 'text-headline-semibold',
          )}
        >
          {BRAND_NAME_EN}
        </span>
        {showChineseBadge ? (
          <span className="shrink-0 whitespace-nowrap rounded-md border border-separator-border bg-background-secondary-default px-1.5 py-0.5 text-caption-2-semibold text-text-secondary">
            {BRAND_NAME_ZH}
          </span>
        ) : null}
      </span>
      {subtitle ? (
        <span className="mt-0.5 shrink-0 whitespace-nowrap text-caption-2-regular text-text-tertiary">
          {subtitle}
        </span>
      ) : null}
    </span>
  </span>
);
