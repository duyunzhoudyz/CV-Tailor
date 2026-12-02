import React, { useId } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  RiArrowRightLine,
  RiArrowRightUpLine,
  RiFileSearchLine,
  RiLock2Line,
  RiUploadCloud2Line,
} from '@remixicon/react';
import { Button } from '@/components/base/buttons/button';
import { StatusDot } from '@/components/base/badges/status-dot';
import { BeforeAfterCurtainStage } from '@/components/aha/BeforeAfterCurtainStage';
import { type UiLocale } from '@/core/i18n';
import { SAMPLE_PRESETS } from '@/core/sampleResumes';
import { cx } from '@/utils/cx';
import {
  ALLOWED_EXTENSIONS,
  SAMPLE_PRESET_LABELS_EN,
  type LandingCopy,
} from './landingCopy';
import { EditorialGridPattern } from './primitives/EditorialGridPattern';
import { EDITORIAL_EASE_OUT, RegistrationCross } from './primitives/EditorialPrimitives';

export interface HeroSectionProps {
  locale: UiLocale;
  copy: LandingCopy;
  heroPrimaryLabel: string;
  activeTemplateId: string;
  activeAccentHex: string;
  dropActive: boolean;
  dropError: string | null;
  onSelectTemplate: (templateId: string, defaultAccent: string) => void;
  onSelectAccent: (accentHex: string) => void;
  onEnterStudio: (options?: {
    sampleId?: string;
    templateId?: string;
    accentColor?: string;
  }) => void;
  onOpenAts: () => void;
  onDropActiveChange: (active: boolean) => void;
  onDropFile: (file: File) => void;
}

const HERO_HIGHLIGHT_SQUARES: ReadonlyArray<readonly [number, number]> = [
  [3, 1],
  [5, 3],
  [11, 2],
  [15, 4],
  [18, 1],
  [22, 3],
  [8, 6],
  [16, 7],
];

export const HeroSection: React.FC<HeroSectionProps> = ({
  locale,
  copy,
  heroPrimaryLabel,
  activeTemplateId,
  activeAccentHex,
  dropActive,
  dropError,
  onSelectTemplate,
  onSelectAccent,
  onEnterStudio,
  onOpenAts,
  onDropActiveChange,
  onDropFile,
}) => {
  const dropInputId = useId();
  const prefersReduced = useReducedMotion();

  const enterInitial = prefersReduced ? false : { opacity: 0, y: 14 };
  const enterAnimate = { opacity: 1, y: 0 };

  return (
    <section className="relative overflow-hidden bg-background-full">
      {/* Architectural Pressroom Grid + Soft Top Accent Atmosphere */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[760px] overflow-hidden">
        <EditorialGridPattern
          width={48}
          height={48}
          squares={HERO_HIGHLIGHT_SQUARES}
          className="[mask-image:radial-gradient(ellipse_78%_70%_at_50%_18%,#000_32%,transparent_100%)]"
        />
        <div className="editorial-hero-glow absolute inset-0" />
      </div>

      <div className="relative mx-auto max-w-7xl px-4 pt-4 pb-10 sm:px-6 sm:pt-5 lg:px-8 lg:pt-5 lg:pb-14">
        {/* TOP HALF: Centered Monumental Editorial Typography */}
        <div className="mx-auto flex max-w-5xl flex-col items-center text-center">
          {/* Illuminated Top Status Badge (single-line compact on mobile) */}
          <motion.div
            initial={enterInitial}
            animate={enterAnimate}
            transition={{ duration: 0.36, ease: EDITORIAL_EASE_OUT }}
            className="inline-flex max-w-full items-center gap-2 rounded-full border border-separator-border bg-background-primary-default/90 px-3 py-1 whitespace-nowrap shadow-xs backdrop-blur-sm"
          >
            <StatusDot color="green" />
            <span
              data-testid="hero-badge-mobile"
              className="truncate text-caption-1-semibold text-text-primary sm:hidden"
            >
              {locale === 'en-US'
                ? 'Publication-Grade A4 · Local MIT'
                : '出版级 A4 简历工坊 · 本地 MIT'}
            </span>
            <span className="hidden text-caption-1-semibold text-text-primary sm:inline">
              {copy.heroBadge}
            </span>
          </motion.div>

          {/* Monumental Editorial Display Headline (BoardUI Composite Type Scale) */}
          <motion.h1
            initial={enterInitial}
            animate={enterAnimate}
            transition={{ duration: 0.44, delay: 0.05, ease: EDITORIAL_EASE_OUT }}
            className={cx(
              'mt-3 text-display-3-semibold text-text-primary [text-wrap:balance] sm:text-display-2-semibold',
              locale === 'zh-CN' && 'xl:text-display-1-semibold',
            )}
          >
            <span className={cx('block', locale === 'zh-CN' && 'lg:inline')}>
              {copy.heroTitleLine1}
            </span>
            <span
              className={cx(
                'editorial-headline-gradient block',
                locale === 'zh-CN' ? 'mt-0.5 lg:mt-0 lg:inline' : 'mt-0.5',
              )}
            >
              {copy.heroTitleLine2}
            </span>
          </motion.h1>

          {/* Refined Editorial Lede */}
          <motion.p
            initial={enterInitial}
            animate={enterAnimate}
            transition={{ duration: 0.44, delay: 0.1, ease: EDITORIAL_EASE_OUT }}
            className="mt-2 max-w-3xl text-body-regular text-text-secondary sm:text-headline-regular"
          >
            {copy.heroSubtitle}
          </motion.p>

          {/* Centered Dual Action Pair */}
          <motion.div
            initial={enterInitial}
            animate={enterAnimate}
            transition={{ duration: 0.44, delay: 0.14, ease: EDITORIAL_EASE_OUT }}
            className="mt-3.5 flex flex-wrap items-center justify-center gap-2.5 sm:gap-3"
          >
            <Button
              variant="primary"
              size="medium"
              trailingIcon={RiArrowRightLine}
              onClick={() => onEnterStudio()}
              className="h-10 rounded-xl px-5 shadow-md"
            >
              {heroPrimaryLabel}
            </Button>
            <Button
              variant="secondary"
              size="medium"
              leadingIcon={RiFileSearchLine}
              onClick={onOpenAts}
              className="h-10 rounded-xl px-5"
            >
              {copy.heroSecondaryAts}
            </Button>
          </motion.div>

          {/* Single-Line Factual Trust Footnote */}
          <motion.p
            initial={enterInitial}
            animate={enterAnimate}
            transition={{ duration: 0.42, delay: 0.18, ease: EDITORIAL_EASE_OUT }}
            className="mt-2 inline-flex flex-wrap items-center justify-center gap-1.5 text-caption-1-medium text-text-secondary"
          >
            <RiLock2Line
              className="size-3.5 shrink-0 text-status-lime-text"
              aria-hidden="true"
            />
            <span>{copy.heroTrustLine}</span>
          </motion.p>

          {/* 4 Realistic Candidate Preset Quick-Launch Capsules (Compact Inline Strip) */}
          <motion.div
            initial={enterInitial}
            animate={enterAnimate}
            transition={{ duration: 0.42, delay: 0.22, ease: EDITORIAL_EASE_OUT }}
            className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5 sm:gap-2"
          >
            <span className="text-caption-1-medium text-text-secondary">{copy.heroPresetsLabel}</span>
            {SAMPLE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onEnterStudio({ sampleId: preset.id })}
                className="group inline-flex min-h-6 max-sm:min-h-8 cursor-pointer items-center gap-1 rounded-full border border-border-button-default bg-background-primary-default/90 px-2.5 py-1 text-caption-1-medium text-text-primary shadow-2xs transition-colors duration-150 hover:border-accent-500 hover:bg-background-secondary-default outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
              >
                <span>
                  {locale === 'en-US'
                    ? SAMPLE_PRESET_LABELS_EN[preset.id] || preset.id
                    : preset.label.split('（')[0]}
                </span>
                <RiArrowRightUpLine
                  className="size-3.5 text-foreground-icon-secondary transition-transform duration-150 motion-reduce:transition-none [@media(hover:hover)_and_(pointer:fine)]:group-hover:translate-x-0.5 [@media(hover:hover)_and_(pointer:fine)]:group-hover:-translate-y-0.5 [@media(hover:hover)_and_(pointer:fine)]:group-hover:text-status-blue-text"
                  aria-hidden="true"
                />
              </button>
            ))}
          </motion.div>
        </div>

        {/* BOTTOM HALF: Wide Centered Editorial Gallery Showcase Bezel (max-w-6xl) */}
        <motion.div
          initial={prefersReduced ? false : { opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.52, delay: 0.24, ease: EDITORIAL_EASE_OUT }}
          className="relative mx-auto mt-4 max-w-6xl lg:mt-5"
        >
          {/* Outer Architectural Double-Bezel Frame with Pressroom Registration Marks */}
          <div className="relative rounded-[28px] border border-separator-border bg-background-secondary-default/70 p-2 shadow-xl sm:p-2.5">
            <RegistrationCross className="absolute -start-[5.5px] -top-[5.5px] hidden sm:block" />
            <RegistrationCross className="absolute -end-[5.5px] -top-[5.5px] hidden sm:block" />
            <RegistrationCross className="absolute -start-[5.5px] -bottom-[5.5px] hidden sm:block" />
            <RegistrationCross className="absolute -end-[5.5px] -bottom-[5.5px] hidden sm:block" />

            {/* Subtle Top Pressroom Calibration Strip */}
            <div className="mb-1.5 flex items-center justify-between px-2.5 pt-0.5 font-mono text-caption-2-medium text-text-secondary">
              <span className="truncate">{copy.heroBezelSpec}</span>
              <span className="hidden shrink-0 tabular-nums sm:inline">
                60 FPS · ZERO FABRICATION
              </span>
            </div>

            {/* Upgraded Wide Before/After Live A4 Curtain Stage */}
            <BeforeAfterCurtainStage
              locale={locale}
              activeTemplateId={activeTemplateId}
              activeAccentHex={activeAccentHex}
              onSelectTemplate={onSelectTemplate}
              onSelectAccent={onSelectAccent}
              onUseTemplate={() =>
                onEnterStudio({
                  templateId: activeTemplateId,
                  accentColor: activeAccentHex,
                })
              }
              useTemplateLabel={copy.stageUseTemplate}
            />

            {/* Tightly Integrated Horizontal 10-Second Local Direct Drop Strip */}
            <div className="mt-2.5">
              <label
                htmlFor={dropInputId}
                data-testid="landing-direct-drop-strip"
                onDragOver={(event) => {
                  event.preventDefault();
                  onDropActiveChange(true);
                }}
                onDragLeave={(event) => {
                  const nextTarget = event.relatedTarget as Node | null;
                  if (nextTarget && event.currentTarget.contains(nextTarget)) return;
                  onDropActiveChange(false);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  onDropActiveChange(false);
                  const dropped = event.dataTransfer.files?.[0];
                  if (dropped) onDropFile(dropped);
                }}
                className={cx(
                  'group relative flex cursor-pointer flex-col items-start justify-between gap-3 rounded-2xl border border-dashed px-4 py-3.5 transition-colors duration-150 motion-reduce:transition-none sm:flex-row sm:items-center sm:px-5 focus-within:ring-2 focus-within:ring-border-focus-ring focus-within:ring-offset-2',
                  dropActive
                    ? 'border-accent-500 bg-status-blue-background/45'
                    : 'border-border-button-hover bg-background-primary-default hover:border-accent-500 hover:bg-background-primary-hover',
                )}
              >
                <input
                  id={dropInputId}
                  type="file"
                  accept={ALLOWED_EXTENSIONS.map((ext) => `.${ext}`).join(',')}
                  aria-label={copy.dropStripTitle}
                  className="sr-only"
                  onChange={(event) => {
                    const selected = event.target.files?.[0];
                    event.target.value = '';
                    if (selected) onDropFile(selected);
                  }}
                />

                <div className="flex min-w-0 items-center gap-3.5">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-accent-500/20 bg-status-blue-background/80 text-status-blue-text">
                    <RiUploadCloud2Line className="size-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-body-2-semibold text-text-primary">{copy.dropStripTitle}</p>
                    <p className="mt-0.5 text-caption-1-regular text-text-secondary">
                      {copy.dropStripSub.replace(/10 MB/g, '10\u00A0MB')}
                    </p>
                    {dropError ? (
                      <p role="alert" className="mt-1 text-caption-1-medium text-text-error-primary">
                        {dropError.replace(/10 MB/g, '10\u00A0MB')}
                      </p>
                    ) : null}
                  </div>
                </div>

                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-border-button-default bg-background-secondary-default px-3.5 py-2 text-caption-1-semibold text-text-primary shadow-2xs transition-colors group-hover:border-accent-500 group-hover:bg-background-primary-default group-hover:text-status-blue-text">
                  <span>{copy.dropStripButton}</span>
                  <RiArrowRightLine className="size-3.5" aria-hidden="true" />
                </span>
              </label>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
};
