import React, { useId } from 'react';
import {
  RiArrowRightLine,
  RiArrowRightUpLine,
  RiFilePdf2Line,
  RiFileSearchLine,
  RiGitBranchLine,
  RiLock2Line,
  RiShieldCheckLine,
  RiUploadCloud2Line,
} from '@remixicon/react';
import { Button } from '@/components/base/buttons/button';
import { Chip } from '@/components/base/badges/chip';
import { BeforeAfterCurtainStage } from '@/components/aha/BeforeAfterCurtainStage';
import { type UiLocale } from '@/core/i18n';
import { SAMPLE_PRESETS } from '@/core/sampleResumes';
import { cx } from '@/utils/cx';
import {
  ALLOWED_EXTENSIONS,
  SAMPLE_PRESET_LABELS_EN,
  type LandingCopy,
} from './landingCopy';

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

const OUTCOME_ICONS = {
  guard: RiShieldCheckLine,
  export: RiFilePdf2Line,
  master: RiGitBranchLine,
} as const;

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

  return (
    <section className="relative overflow-hidden">
      {/* Subtle Swiss Pressroom hairline backdrop grid (pure semantic token) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[560px] bg-linear-to-b from-background-secondary-default/65 via-background-full/30 to-transparent"
      />

      <div className="relative mx-auto max-w-7xl px-4 pt-10 pb-16 sm:px-6 lg:px-8 lg:pt-14 lg:pb-24">
        <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-12 lg:gap-12">
          {/* Left Narrative Column */}
          <div className="flex min-w-0 flex-col lg:col-span-5 lg:pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <Chip color="blue" variant="caption" className="gap-1.5 rounded-full px-2.5">
                <RiShieldCheckLine className="size-3.5" aria-hidden="true" />
                <span>{copy.heroBadge}</span>
              </Chip>
            </div>

            {/* Balanced Golden Two-Line Editorial Headline — zero orphan word splits */}
            <h1 className="mt-5 text-display-4-semibold tracking-tight text-text-primary [text-wrap:balance] sm:text-display-3-semibold">
              <span className="block">{copy.heroTitleLine1}</span>
              <span className="mt-1 block text-accent-600">{copy.heroTitleLine2}</span>
            </h1>

            <p className="mt-5 max-w-xl text-body-regular leading-relaxed text-text-secondary sm:text-headline-regular">
              {copy.heroSubtitle}
            </p>

            {/* Primary + Secondary CTA Pair */}
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Button
                variant="primary"
                size="medium"
                trailingIcon={RiArrowRightLine}
                onClick={() => onEnterStudio()}
                className="h-11 px-5"
              >
                {heroPrimaryLabel}
              </Button>
              <Button
                variant="secondary"
                size="medium"
                leadingIcon={RiFileSearchLine}
                onClick={onOpenAts}
                className="h-11 px-4"
              >
                {copy.heroSecondaryAts}
              </Button>
            </div>

            {/* Quiet Single-Line Factual Trust Claim */}
            <p className="mt-4 flex items-center gap-2 text-caption-1-medium text-text-secondary">
              <RiLock2Line
                className="size-3.5 shrink-0 text-status-lime-text"
                aria-hidden="true"
              />
              <span>{copy.heroTrustLine}</span>
            </p>

            {/* 3 Outcome Pills with Distinct Semantic Icons (Guard / Vector PDF / Branch) */}
            <ul className="mt-7 grid grid-cols-1 gap-2.5 border-t border-separator-border pt-6 sm:grid-cols-3 lg:grid-cols-1">
              {copy.heroOutcomes.map((item) => {
                const Icon = OUTCOME_ICONS[item.key];
                return (
                  <li
                    key={item.key}
                    className="flex items-start gap-3 rounded-2xl border border-separator-border bg-background-primary-default px-3.5 py-3 shadow-2xs"
                  >
                    <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-xl bg-status-blue-background/75 text-status-blue-text">
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-body-2-semibold text-text-primary">{item.label}</div>
                      <p className="mt-0.5 text-caption-1-regular text-text-secondary">
                        {item.detail}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>

            {/* 4 Direct Realistic Sample Preset Entry Chips */}
            <div className="mt-6">
              <p className="text-caption-1-medium text-text-secondary">{copy.heroPresetsLabel}</p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {SAMPLE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onEnterStudio({ sampleId: preset.id })}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border-button-default bg-background-primary-default px-3 py-1 text-caption-1-medium text-text-primary shadow-2xs transition-colors duration-150 hover:border-accent-500 hover:bg-background-secondary-default outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                  >
                    <span>
                      {locale === 'en-US'
                        ? SAMPLE_PRESET_LABELS_EN[preset.id] || preset.id
                        : preset.label.split('（')[0]}
                    </span>
                    <RiArrowRightUpLine
                      className="size-3.5 text-foreground-icon-secondary"
                      aria-hidden="true"
                    />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Signature Stage Column: 60fps Before/After Live A4 Theater + Native Semantic 10s Direct Drop Strip */}
          <div className="flex min-w-0 flex-col gap-3.5 lg:col-span-7">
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

            {/* Native Semantic <label> File Upload Trigger (Fixes L7; preserves drop-zone testid & highlight contract) */}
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
                'group relative flex cursor-pointer flex-col items-start justify-between gap-3 rounded-2xl border-2 border-dashed px-4 py-3.5 transition-colors duration-150 motion-reduce:transition-none sm:flex-row sm:items-center focus-within:ring-2 focus-within:ring-border-focus-ring focus-within:ring-offset-2',
                dropActive
                  ? 'border-accent-500 bg-status-blue-background/45'
                  : 'border-border-button-hover bg-background-primary-default hover:border-accent-500 hover:bg-background-secondary-default',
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

              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-status-blue-background text-status-blue-text">
                  <RiUploadCloud2Line className="size-4.5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-body-2-medium text-text-primary">{copy.dropStripTitle}</p>
                  {dropError ? (
                    <p role="alert" className="mt-0.5 text-caption-1-medium text-text-error-primary">
                      {dropError}
                    </p>
                  ) : null}
                </div>
              </div>

              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-border-button-default bg-background-secondary-default px-3 py-1.5 text-caption-1-semibold text-text-primary transition-colors group-hover:border-accent-500 group-hover:bg-background-primary-default group-hover:text-accent-600">
                <span>{copy.dropStripButton}</span>
                <RiArrowRightLine className="size-3.5" aria-hidden="true" />
              </span>
            </label>
          </div>
        </div>
      </div>
    </section>
  );
};
