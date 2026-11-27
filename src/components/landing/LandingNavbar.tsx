import React from 'react';
import {
  RiArrowRightLine,
  RiCloseLine,
  RiFileSearchLine,
  RiGithubLine,
  RiGlobalLine,
  RiMenuLine,
  RiMoonLine,
  RiSunLine,
} from '@remixicon/react';
import { Button, ButtonLink } from '@/components/base/buttons/button';
import { IconButton, IconLinkButton } from '@/components/base/buttons/icon-button';
import { BRAND_REPO_URL, BrandLogoMark, BrandWordmark } from '@/components/BrandMark';
import { type UiLocale } from '@/core/i18n';
import { type LandingCopy } from './landingCopy';

export interface LandingNavbarProps {
  locale: UiLocale;
  brandAriaLabel: string;
  switchLanguageAriaLabel: string;
  copy: LandingCopy;
  primaryCtaLabel: string;
  isDark: boolean;
  mobileNavOpen: boolean;
  onToggleMobileNav: () => void;
  onToggleLocale: () => void;
  onToggleDark?: () => void;
  onScrollTop: () => void;
  onScrollToSection: (sectionId: string) => void;
  onOpenAts: () => void;
  onEnterStudio: () => void;
}

export const LandingNavbar: React.FC<LandingNavbarProps> = ({
  locale,
  brandAriaLabel,
  switchLanguageAriaLabel,
  copy,
  primaryCtaLabel,
  isDark,
  mobileNavOpen,
  onToggleMobileNav,
  onToggleLocale,
  onToggleDark,
  onScrollTop,
  onScrollToSection,
  onOpenAts,
  onEnterStudio,
}) => {
  const navItems = [
    { id: 'experience', label: copy.navExperience },
    { id: 'templates', label: copy.navTemplates },
    { id: 'pricing', label: copy.navPricing },
    { id: 'privacy', label: copy.navPrivacy },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-separator-border bg-background-full/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        {/* Left: Brand Lockup (strictly preserves aria-label & prefers-reduced-motion scroll-to-top) */}
        <button
          type="button"
          onClick={onScrollTop}
          className="inline-flex shrink-0 cursor-pointer items-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:ring-offset-2"
          aria-label={brandAriaLabel}
        >
          <BrandLogoMark className="size-8 shrink-0 sm:hidden" />
          <BrandWordmark
            showChineseBadge={locale === 'zh-CN'}
            size="md"
            className="hidden sm:inline-flex"
          />
        </button>

        {/* Center: Editorial Floating Capsule Navigation Track */}
        <nav aria-label={copy.navAriaLabel} className="hidden items-center lg:flex">
          <ul className="flex items-center gap-0.5 rounded-full border border-separator-border bg-background-secondary-default/75 p-1 shadow-2xs">
            {navItems.map((item) => (
              <li key={item.id}>
                <a
                  href={`#${item.id}`}
                  onClick={(event) => {
                    event.preventDefault();
                    onScrollToSection(item.id);
                  }}
                  className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-3.5 py-1 text-body-2-medium text-text-secondary transition-colors duration-150 hover:bg-background-primary-default hover:text-text-primary outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        {/* Right: Locale, Theme, GitHub, Secondary ATS & Primary Studio CTA */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <IconButton
            size="small"
            icon={RiGlobalLine}
            onClick={onToggleLocale}
            aria-label={switchLanguageAriaLabel}
            title={copy.uiLangTitle}
            className="sm:hidden"
          />
          <Button
            variant="secondary"
            size="small"
            leadingIcon={RiGlobalLine}
            onClick={onToggleLocale}
            data-testid="landing-ui-locale-toggle"
            aria-label={switchLanguageAriaLabel}
            title={copy.uiLangTitle}
            className="hidden shrink-0 whitespace-nowrap px-2.5 sm:inline-flex"
            contentClassName="px-0 text-caption-1-semibold"
          >
            {copy.uiLangLabel}
          </Button>

          {onToggleDark ? (
            <IconButton
              size="small"
              icon={isDark ? RiSunLine : RiMoonLine}
              onClick={onToggleDark}
              aria-label={isDark ? copy.toggleLightLabel : copy.toggleDarkLabel}
              title={isDark ? copy.toggleLightLabel : copy.toggleDarkLabel}
            />
          ) : null}

          <IconLinkButton
            size="small"
            icon={RiGithubLine}
            href={BRAND_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={copy.githubLabel}
            className="hidden xl:inline-flex"
          />

          <Button
            variant="secondary"
            size="small"
            leadingIcon={RiFileSearchLine}
            onClick={onOpenAts}
            className="hidden md:inline-flex"
          >
            {copy.freeAtsCta}
          </Button>

          <Button
            variant="primary"
            size="small"
            trailingIcon={RiArrowRightLine}
            onClick={onEnterStudio}
          >
            {primaryCtaLabel}
          </Button>

          <IconButton
            size="small"
            icon={mobileNavOpen ? RiCloseLine : RiMenuLine}
            onClick={onToggleMobileNav}
            aria-label={mobileNavOpen ? copy.closeMenu : copy.openMenu}
            aria-expanded={mobileNavOpen}
            aria-controls="landing-mobile-nav"
            className="lg:hidden"
          />
        </div>
      </div>

      {/* Collapsible Mobile Navigation Drawer */}
      {mobileNavOpen ? (
        <nav
          id="landing-mobile-nav"
          aria-label={copy.navAriaLabel}
          className="border-t border-separator-border bg-background-primary-default px-4 py-3 lg:hidden"
        >
          <ul className="flex flex-col gap-1">
            {navItems.map((item) => (
              <li key={item.id}>
                <a
                  href={`#${item.id}`}
                  onClick={(event) => {
                    event.preventDefault();
                    onScrollToSection(item.id);
                  }}
                  className="flex items-center justify-between rounded-xl px-3 py-2.5 text-body-medium text-text-primary transition-colors hover:bg-background-secondary-default outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                >
                  <span>{item.label}</span>
                  <RiArrowRightLine
                    className="size-4 text-foreground-icon-secondary"
                    aria-hidden="true"
                  />
                </a>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-separator-border pt-3">
            <Button
              variant="secondary"
              size="small"
              leadingIcon={RiFileSearchLine}
              onClick={() => {
                onToggleMobileNav();
                onOpenAts();
              }}
              className="flex-1"
            >
              {copy.freeAtsCta}
            </Button>
            <ButtonLink
              variant="secondary"
              size="small"
              leadingIcon={RiGithubLine}
              href={BRAND_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              GitHub
            </ButtonLink>
          </div>
        </nav>
      ) : null}
    </header>
  );
};
