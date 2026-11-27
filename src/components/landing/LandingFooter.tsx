import React from 'react';
import {
  RiArrowRightUpLine,
  RiGithubLine,
  RiGlobalLine,
  RiMailSendLine,
  RiShieldCheckLine,
} from '@remixicon/react';
import {
  BRAND_DOMAIN,
  BRAND_REPO_URL,
  BRAND_SECURITY_EMAIL,
  BRAND_SITE_URL,
  BrandVerticalLockup,
  BrandWordmark,
} from '@/components/BrandMark';
import { type UiLocale } from '@/core/i18n';
import { type LandingCopy } from './landingCopy';

const VERCEL_DEPLOY_URL = `https://vercel.com/new/clone?repository-url=${encodeURIComponent(BRAND_REPO_URL)}`;

export interface LandingFooterProps {
  locale: UiLocale;
  copy: LandingCopy;
  tagline: string;
  onScrollToSection: (sectionId: string) => void;
  onEnterStudio: () => void;
  onOpenAts: () => void;
}

export const LandingFooter: React.FC<LandingFooterProps> = ({
  locale,
  copy,
  tagline,
  onScrollToSection,
  onEnterStudio,
  onOpenAts,
}) => {
  const navLinks = [
    { id: 'experience', label: copy.navExperience },
    { id: 'templates', label: copy.navTemplates },
    { id: 'pricing', label: copy.navPricing },
    { id: 'privacy', label: copy.navPrivacy },
  ];

  return (
    <footer className="border-t border-separator-border bg-background-primary-default">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
          {/* Column 1: Brand Lockup & Core Claim */}
          <div className="flex flex-col gap-3 md:col-span-5">
            <div className="flex items-center gap-3">
              <BrandVerticalLockup size="sm" className="hidden sm:inline-flex" />
              <BrandWordmark
                showChineseBadge={locale === 'zh-CN'}
                size="sm"
                className="sm:hidden"
              />
            </div>
            <p className="max-w-sm text-body-2-regular leading-relaxed text-text-secondary">
              {locale === 'en-US' ? 'CV-Tailor' : 'CV-Tailor（简小匠）'} · {tagline}
            </p>
            <div className="flex flex-wrap items-center gap-3 text-caption-1-medium text-text-secondary">
              <a
                href={BRAND_SITE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-text-primary transition-colors hover:text-accent-600 outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-border-focus-ring"
              >
                <RiGlobalLine className="size-4 text-foreground-icon-secondary" aria-hidden="true" />
                <span translate="no">{BRAND_DOMAIN}</span>
              </a>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <RiShieldCheckLine
                  className="size-3.5 text-status-lime-text"
                  aria-hidden="true"
                />
                <span>{copy.footerLocalNote}</span>
              </span>
            </div>
          </div>

          {/* Column 2: Product Anchors */}
          <div className="md:col-span-2">
            <h2 className="text-caption-1-semibold tracking-wide text-text-primary uppercase">
              {copy.footerNavTitle}
            </h2>
            <ul className="mt-3 space-y-2 text-body-2-regular text-text-secondary">
              {navLinks.map((item) => (
                <li key={item.id}>
                  <a
                    href={`#${item.id}`}
                    onClick={(event) => {
                      event.preventDefault();
                      onScrollToSection(item.id);
                    }}
                    className="transition-colors hover:text-text-primary outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                  >
                    {item.label}
                  </a>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  onClick={onEnterStudio}
                  className="cursor-pointer transition-colors hover:text-text-primary outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                >
                  {copy.enterStudio}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onOpenAts}
                  className="cursor-pointer transition-colors hover:text-text-primary outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                >
                  {copy.freeAtsCta}
                </button>
              </li>
            </ul>
          </div>

          {/* Column 3: Open Source & Deployment */}
          <div className="md:col-span-2">
            <h2 className="text-caption-1-semibold tracking-wide text-text-primary uppercase">
              {copy.footerResourcesTitle}
            </h2>
            <ul className="mt-3 space-y-2 text-body-2-regular text-text-secondary">
              <li>
                <a
                  href={BRAND_REPO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 transition-colors hover:text-text-primary outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                >
                  <RiGithubLine className="size-4" aria-hidden="true" />
                  <span translate="no">GitHub</span>
                </a>
              </li>
              <li>
                <a
                  href={VERCEL_DEPLOY_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 transition-colors hover:text-text-primary outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                >
                  <span>{copy.footerDeploy}</span>
                  <RiArrowRightUpLine className="size-3.5" aria-hidden="true" />
                </a>
              </li>
              <li>
                <a
                  href={`${BRAND_REPO_URL}/blob/main/LICENSE`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="transition-colors hover:text-text-primary outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                >
                  {copy.footerLicense}
                </a>
              </li>
            </ul>
          </div>

          {/* Column 4: Security Disclosure (Zero Placeholder Copy) */}
          <div className="md:col-span-3">
            <h2 className="text-caption-1-semibold tracking-wide text-text-primary uppercase">
              {copy.footerSecurityTitle}
            </h2>
            <div className="mt-3 space-y-2 text-body-2-regular text-text-secondary">
              <p className="text-caption-1-regular text-text-secondary">
                {copy.footerSecurityLabel}
              </p>
              <a
                href={`mailto:${BRAND_SECURITY_EMAIL}`}
                dir="ltr"
                className="inline-flex items-center gap-1.5 font-mono text-body-2-medium text-text-primary underline-offset-2 hover:text-accent-600 hover:underline outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-border-focus-ring"
              >
                <RiMailSendLine className="size-4 text-foreground-icon-secondary" aria-hidden="true" />
                <span>{BRAND_SECURITY_EMAIL}</span>
              </a>
              <p className="pt-1 text-caption-1-regular text-text-secondary">
                <a
                  href={BRAND_SITE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  dir="ltr"
                  className="hover:text-text-primary hover:underline"
                >
                  {BRAND_SITE_URL}
                </a>
              </p>
            </div>
          </div>
        </div>

        {/* Bottom Legal & Brand Line */}
        <div className="mt-10 flex flex-col items-start justify-between gap-3 border-t border-separator-border pt-6 text-caption-1-regular text-text-secondary sm:flex-row sm:items-center">
          <span>
            © {new Date().getFullYear()} CV-Tailor{locale === 'zh-CN' ? '（简小匠）' : ''} ·{' '}
            {copy.footerLicense}
          </span>
          <span dir="ltr" className="font-mono text-caption-2-medium text-text-secondary">
            https://cv-tailor.win
          </span>
        </div>
      </div>
    </footer>
  );
};
