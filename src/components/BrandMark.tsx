import React from 'react';

export const BRAND_NAME_ZH = '简匠';
export const BRAND_NAME_EN = 'JianJiang';
export const BRAND_TAGLINE = '专业简历精排工作台';

/**
 * Custom editorial pressroom emblem for 「简匠」 (JianJiang Resume Studio).
 */
export const BrandLogoMark: React.FC<{ className?: string }> = ({ className = 'size-8 shrink-0' }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden>
    <defs>
      <linearGradient id="jianjiang-brand-grad" x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#1E3A8A" />
        <stop offset="100%" stopColor="#2563EB" />
      </linearGradient>
    </defs>
    <rect width="64" height="64" rx="16" fill="url(#jianjiang-brand-grad)" />
    <path
      d="M22 17h14l9 9v21a2.5 2.5 0 0 1-2.5 2.5h-20.5A2.5 2.5 0 0 1 19.5 47V19.5A2.5 2.5 0 0 1 22 17Z"
      stroke="#FFFFFF"
      strokeWidth="2.8"
      strokeLinejoin="round"
    />
    <path d="M36 17v9h9" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M26 32h12M26 39h8" stroke="#BFDBFE" strokeWidth="2.8" strokeLinecap="round" />
    <circle cx="42" cy="40" r="3.8" fill="#38BDF8" />
  </svg>
);
