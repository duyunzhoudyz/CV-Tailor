import React, { useMemo, useState } from 'react';
import {
  HERO_FLAGSHIP_TEMPLATES,
  setPendingAtsFileHandoff,
} from '@/components/aha/BeforeAfterCurtainStage';
import { BentoWorkflowSection } from '@/components/landing/BentoWorkflowSection';
import { EditorialMetricsRail } from '@/components/landing/EditorialMetricsRail';
import { HeroSection } from '@/components/landing/HeroSection';
import { LandingFooter } from '@/components/landing/LandingFooter';
import { LandingNavbar } from '@/components/landing/LandingNavbar';
import { PricingTrustSection } from '@/components/landing/PricingTrustSection';
import { SignatureShowcaseSection } from '@/components/landing/SignatureShowcaseSection';
import {
  ALLOWED_EXTENSIONS,
  LANDING_COPY,
  MAX_UPLOAD_BYTES,
} from '@/components/landing/landingCopy';
import { useI18n } from '@/core/i18n';
import { type ResumeDocument } from '@/core/resumeSchema';
import { SAMPLE_PRESETS } from '@/core/sampleResumes';
import { getTemplateById } from '@/templates/templateCatalog';

export interface LandingPageProps {
  onEnterStudio: (options?: {
    sampleId?: string;
    templateId?: string;
    accentColor?: string;
  }) => void;
  onOpenAts: (previewTemplateId?: string) => void;
  initialTemplateId?: string;
  hasExistingLocalData?: boolean;
  isDark?: boolean;
  onToggleDark?: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onEnterStudio,
  onOpenAts,
  initialTemplateId,
  hasExistingLocalData = false,
  isDark = false,
  onToggleDark,
}) => {
  const { locale, toggleLocale, t } = useI18n();
  const copy = LANDING_COPY[locale];

  const defaultHeroMeta = useMemo(
    () => getTemplateById(initialTemplateId || HERO_FLAGSHIP_TEMPLATES[0]),
    [initialTemplateId],
  );

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [activeTemplateId, setActiveTemplateId] = useState<string>(defaultHeroMeta.id);
  const [activeAccentHex, setActiveAccentHex] = useState<string>(defaultHeroMeta.defaultAccent);

  // Inline 10-second direct drop strip state
  const [dropActive, setDropActive] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);

  const gallerySampleDocument = useMemo<ResumeDocument>(() => {
    const base = SAMPLE_PRESETS[0].document;
    return {
      ...base,
      locale: locale === 'en-US' ? 'en-US' : 'zh-CN',
    };
  }, [locale]);

  const handleOpenAtsWithTemplate = () => {
    onOpenAts(activeTemplateId);
  };

  const handleDirectDropFile = (file: File) => {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!ALLOWED_EXTENSIONS.includes(ext as (typeof ALLOWED_EXTENSIONS)[number])) {
      setDropError(copy.dropStripErrorType);
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setDropError(copy.dropStripErrorSize);
      return;
    }
    setDropError(null);
    setPendingAtsFileHandoff({
      file,
      previewTemplateId: activeTemplateId,
      previewAccentColor: activeAccentHex,
    });
    onOpenAts(activeTemplateId);
  };

  const handleScrollTop = () => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' });
  };

  const scrollToSection = (sectionId: string) => {
    setMobileNavOpen(false);
    if (typeof document === 'undefined') return;
    const target = document.getElementById(sectionId);
    if (!target) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'start' });
  };

  const primaryCtaLabel = hasExistingLocalData ? copy.continueEditing : copy.enterStudio;
  const heroPrimaryLabel = hasExistingLocalData ? copy.heroPrimaryResume : copy.heroPrimaryNew;

  return (
    <div className="min-h-dvh bg-background-full text-text-primary">
      {/* Accessible Skip-to-Content Link */}
      <a
        href="#landing-main"
        onClick={(event) => {
          event.preventDefault();
          const mainEl = document.getElementById('landing-main');
          mainEl?.focus();
          mainEl?.scrollIntoView({ behavior: 'auto' });
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-xl focus:border focus:border-border-focus-ring focus:bg-background-primary-default focus:px-4 focus:py-2 focus:text-body-medium focus:text-text-primary focus:shadow-md"
      >
        {copy.skipToContent}
      </a>

      {/* 1. Minimalist Editorial Floating Capsule Topbar */}
      <LandingNavbar
        locale={locale}
        brandAriaLabel={t('common.brand')}
        switchLanguageAriaLabel={t('common.switchLanguage')}
        copy={copy}
        primaryCtaLabel={primaryCtaLabel}
        isDark={isDark}
        mobileNavOpen={mobileNavOpen}
        onToggleMobileNav={() => setMobileNavOpen((prev) => !prev)}
        onToggleLocale={toggleLocale}
        onToggleDark={onToggleDark}
        onScrollTop={handleScrollTop}
        onScrollToSection={scrollToSection}
        onOpenAts={handleOpenAtsWithTemplate}
        onEnterStudio={() => onEnterStudio()}
      />

      <main id="landing-main" tabIndex={-1} className="outline-none">
        {/* 2. Monumental Centered Hero + Wide Double-Bezel Pressroom Stage + 10s Direct Drop Strip */}
        <HeroSection
          locale={locale}
          copy={copy}
          heroPrimaryLabel={heroPrimaryLabel}
          activeTemplateId={activeTemplateId}
          activeAccentHex={activeAccentHex}
          dropActive={dropActive}
          dropError={dropError}
          onSelectTemplate={(tplId, defaultAccent) => {
            setActiveTemplateId(tplId);
            setActiveAccentHex(defaultAccent);
          }}
          onSelectAccent={setActiveAccentHex}
          onEnterStudio={onEnterStudio}
          onOpenAts={handleOpenAtsWithTemplate}
          onDropActiveChange={setDropActive}
          onDropFile={handleDirectDropFile}
        />

        {/* 3. Architectural 4-Column Hard Metrics Rail */}
        <EditorialMetricsRail copy={copy} />

        {/* 4. Seamless 1px Architectural Bento 4-Engine Interactive Theater */}
        <BentoWorkflowSection locale={locale} copy={copy} />

        {/* 5. 21 ISO A4 Layouts Editorial Spotlight Showcase */}
        <SignatureShowcaseSection
          locale={locale}
          copy={copy}
          sampleDocument={gallerySampleDocument}
          onSelectTemplate={(templateId, defaultAccent) =>
            onEnterStudio({ templateId, accentColor: defaultAccent })
          }
          onBrowseAll={() => onEnterStudio()}
        />

        {/* 6. Transparent 3-Tier Pricing + Privacy & BYOK Architecture + FAQ Accordion */}
        <PricingTrustSection
          copy={copy}
          freeActionLabel={t('landing.pricing.free.action')}
          proActionLabel={t('landing.pricing.pro.action')}
          onEnterStudio={() => onEnterStudio()}
        />
      </main>

      {/* 7. Closing Editorial CTA Banner + Complete Multi-Column Brand Footer */}
      <LandingFooter
        locale={locale}
        copy={copy}
        tagline={t('landing.footer.tagline')}
        heroPrimaryLabel={heroPrimaryLabel}
        onScrollToSection={scrollToSection}
        onEnterStudio={() => onEnterStudio()}
        onOpenAts={handleOpenAtsWithTemplate}
      />
    </div>
  );
};
