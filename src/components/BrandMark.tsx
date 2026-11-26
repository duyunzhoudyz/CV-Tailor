import React from 'react';
import { cx } from '@/utils/cx';

export const BRAND_NAME_ZH = '简小匠';
export const BRAND_NAME_EN = 'CV-Tailor';
export const BRAND_DOMAIN = 'cv-tailor.win';
export const BRAND_SITE_URL = 'https://cv-tailor.win';
export const BRAND_TAGLINE = '一母多投 · 本地优先简历精排工作台';
export const BRAND_REPO_URL = 'https://github.com/duyunzhoudyz/tailorcv';
export const BRAND_SECURITY_EMAIL = 'security@cv-tailor.win';

function resolveBrandAssetUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${relativePath.replace(/^\/+/, '')}`;
}

export interface BrandLogoMarkProps {
  className?: string;
}

/**
 * Square emblem for CV-Tailor (简小匠) backed by the custom vector favicon asset
 * (viewBox 0 0 512 512 with full-bleed rounded dark badge, crisp in both light & dark themes).
 */
export const BrandLogoMark: React.FC<BrandLogoMarkProps> = ({
  className = 'size-8 shrink-0',
}) => (
  <img
    src={resolveBrandAssetUrl('brand/cv-tailor-favicon.svg')}
    alt=""
    aria-hidden="true"
    decoding="async"
    draggable={false}
    className={cx(
      'shrink-0 rounded-lg object-contain shadow-xs ring-1 ring-border-button-default/60 select-none',
      className,
    )}
  />
);

export interface BrandWordmarkProps {
  /** Show compact Chinese sub-badge (简小匠) beside the horizontal SVG mark when space permits. */
  showChineseBadge?: boolean;
  /** Hide the Chinese sub-badge below sm breakpoint to protect narrow mobile headers. */
  hideChineseBadgeOnMobile?: boolean;
  /** Compact height (h-9) for 52px toolbars vs default (h-10) for 64px editorial headers. */
  size?: 'sm' | 'md';
  /** Optional subtitle below brand lockup on wide surfaces. */
  subtitle?: string;
  className?: string;
}

/**
 * Non-wrapping horizontal brand lockup for CV-Tailor (简小匠).
 * Uses transparent horizontal SVGs (viewBox 0 0 2000 560; artwork spans ~48.6% height,
 * so h-9 / h-10 yields ~17.5px / 19.4px optical glyph height) with zero-flicker dark mode swap.
 */
export const BrandWordmark: React.FC<BrandWordmarkProps> = ({
  showChineseBadge = true,
  hideChineseBadgeOnMobile = false,
  size = 'md',
  subtitle,
  className,
}) => {
  const logoHeightClass = size === 'sm' ? 'h-9' : 'h-10';

  return (
    <span
      className={cx(
        'inline-flex shrink-0 flex-col justify-center whitespace-nowrap select-none',
        className,
      )}
    >
      <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
        <img
          src={resolveBrandAssetUrl('brand/cv-tailor-horizontal-dark.svg')}
          alt=""
          aria-hidden="true"
          decoding="async"
          draggable={false}
          className={cx('block w-auto shrink-0 object-contain dark:hidden', logoHeightClass)}
        />
        <img
          src={resolveBrandAssetUrl('brand/cv-tailor-horizontal-white.svg')}
          alt=""
          aria-hidden="true"
          decoding="async"
          draggable={false}
          className={cx('hidden w-auto shrink-0 object-contain dark:block', logoHeightClass)}
        />
        <span className="sr-only">
          <span translate="no">{BRAND_NAME_EN}</span> {BRAND_NAME_ZH}
        </span>
        {showChineseBadge ? (
          <span
            aria-hidden="true"
            className={cx(
              'shrink-0 whitespace-nowrap rounded-md border border-separator-border bg-background-secondary-default px-1.5 py-0.5 text-caption-2-semibold text-text-secondary',
              hideChineseBadgeOnMobile && 'hidden sm:inline',
            )}
          >
            {BRAND_NAME_ZH}
          </span>
        ) : null}
      </span>
      {subtitle ? (
        <span className="mt-0.5 shrink-0 whitespace-nowrap text-caption-2-regular text-text-secondary">
          {subtitle}
        </span>
      ) : null}
    </span>
  );
};

export interface BrandVerticalLockupProps {
  /** Visual height preset for footers, about panels, or empty states. */
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Stacked vertical brand lockup for CV-Tailor (viewBox 0 0 1600 1000; artwork spans ~65.4% height).
 */
export const BrandVerticalLockup: React.FC<BrandVerticalLockupProps> = ({
  size = 'md',
  className,
}) => {
  const heightClass = size === 'sm' ? 'h-14' : size === 'lg' ? 'h-24' : 'h-18';

  return (
    <span className={cx('inline-flex shrink-0 items-center select-none', className)}>
      <img
        src={resolveBrandAssetUrl('brand/cv-tailor-vertical-dark.svg')}
        alt=""
        aria-hidden="true"
        decoding="async"
        draggable={false}
        className={cx('block w-auto shrink-0 object-contain dark:hidden', heightClass)}
      />
      <img
        src={resolveBrandAssetUrl('brand/cv-tailor-vertical-white.svg')}
        alt=""
        aria-hidden="true"
        decoding="async"
        draggable={false}
        className={cx('hidden w-auto shrink-0 object-contain dark:block', heightClass)}
      />
      <span className="sr-only">
        <span translate="no">{BRAND_NAME_EN}</span> {BRAND_NAME_ZH}
      </span>
    </span>
  );
};
