import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  RiArrowDownSLine,
  RiArrowRightUpLine,
  RiArrowUpSLine,
  RiFileTextLine,
  RiLayoutGridLine,
} from '@remixicon/react';
import { Button } from '@/components/base/buttons/button';
import { Chip } from '@/components/base/badges/chip';
import {
  FLAGSHIP_CRAFT_TAGS,
  HERO_FLAGSHIP_TEMPLATES,
} from '@/components/aha/BeforeAfterCurtainStage';
import { type UiLocale } from '@/core/i18n';
import { type ResumeDocument } from '@/core/resumeSchema';
import { ResumeSheetRenderer } from '@/templates/ResumeSheetRenderer';
import { R2_FONT_PACKS } from '@/templates/r2FontLoader';
import {
  RESUME_TEMPLATES,
  TEMPLATE_CATEGORIES,
  getTemplateById,
  type ResumeTemplateMeta,
  type TemplateCategory,
} from '@/templates/templateCatalog';
import { cx } from '@/utils/cx';
import {
  CATEGORY_LABELS_EN,
  formatAtsCompat,
  type LandingCopy,
} from './landingCopy';

const A4_BASE_WIDTH_PX = 794;
const A4_ASPECT_RATIO = 297 / 210;

interface MiniTemplateCardProps {
  template: ResumeTemplateMeta;
  document: ResumeDocument;
  craftTag: string;
  locale: UiLocale;
  onSelect: () => void;
}

/**
 * Real scaled miniature A4 flagship card.
 * Craft tag is deliberately placed inside the metadata footer below the paper sheet
 * so the candidate's name and header typography on the top-left of the A4 sheet are NEVER obscured.
 */
const MiniTemplateCard = React.memo<MiniTemplateCardProps>(
  ({ template, document, craftTag, locale, onSelect }) => {
    const isEn = locale === 'en-US';
    const previewBoxRef = useRef<HTMLDivElement | null>(null);
    const [boxWidth, setBoxWidth] = useState<number>(216);

    useEffect(() => {
      const node = previewBoxRef.current;
      if (!node) return;
      const update = () => {
        const w = Math.round(node.getBoundingClientRect().width);
        if (w > 0) setBoxWidth(w);
      };
      update();
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(update);
      observer.observe(node);
      return () => observer.disconnect();
    }, []);

    const scale = Math.max(0.18, Math.min(0.42, boxWidth / A4_BASE_WIDTH_PX));
    const previewHeight = Math.round(boxWidth * A4_ASPECT_RATIO * 0.84);

    return (
      <button
        type="button"
        onClick={onSelect}
        className="group flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-3xl border border-border-button-default bg-background-primary-default text-start shadow-card transition-[border-color,box-shadow,transform] duration-200 motion-reduce:transition-none hover:border-accent-500 hover:shadow-md [@media(hover:hover)_and_(pointer:fine)]:hover:-translate-y-0.5 outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
      >
        {/* 100% Unobstructed Real Miniature A4 Paper Preview */}
        <div
          ref={previewBoxRef}
          className="relative w-full overflow-hidden border-b border-separator-border bg-background-tertiary-default/65"
          style={{ height: `${previewHeight}px`, colorScheme: 'only light' }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none origin-top-left select-none transition-transform duration-300 motion-reduce:transition-none [@media(hover:hover)_and_(pointer:fine)]:group-hover:scale-[1.015]"
            style={{
              width: `${A4_BASE_WIDTH_PX}px`,
              transform: `scale(${scale})`,
            }}
          >
            <ResumeSheetRenderer
              document={document}
              previewTemplateId={template.id}
              previewAccentColor={template.defaultAccent}
              highlightMetrics
              thumbnailMode
            />
          </div>
        </div>

        {/* Clean Metadata Area below Preview (Craft Tag lives here, never covering the A4 sheet) */}
        <div className="flex flex-1 flex-col justify-between gap-2.5 p-3.5">
          <div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="truncate text-body-2-semibold text-text-primary">
                {isEn ? template.englishCode : template.name.split(' · ')[0]}
              </span>
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-full ring-1 ring-border-button-default"
                style={{ backgroundColor: template.defaultAccent }}
              />
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              <Chip color="blue" variant="caption" className="max-w-full truncate py-0.5">
                {craftTag}
              </Chip>
            </div>

            <p className="mt-2 line-clamp-2 text-caption-1-regular text-text-secondary">
              {isEn ? template.sourceInspiration : template.targetPersonas}
            </p>
          </div>

          <div className="flex items-center justify-between border-t border-separator-border pt-2 text-caption-2-semibold text-accent-600">
            <span>{isEn ? 'Try in Studio' : '试穿进入工作台'}</span>
            <RiArrowRightUpLine
              className="size-3.5 transition-transform duration-150 motion-reduce:transition-none [@media(hover:hover)_and_(pointer:fine)]:group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </div>
        </div>
      </button>
    );
  },
);

MiniTemplateCard.displayName = 'MiniTemplateCard';

export interface SignatureShowcaseSectionProps {
  locale: UiLocale;
  copy: LandingCopy;
  sampleDocument: ResumeDocument;
  onSelectTemplate: (templateId: string, defaultAccent: string) => void;
  onBrowseAll: () => void;
}

export const SignatureShowcaseSection: React.FC<SignatureShowcaseSectionProps> = ({
  locale,
  copy,
  sampleDocument,
  onSelectTemplate,
  onBrowseAll,
}) => {
  const isEn = locale === 'en-US';
  const [showMoreTemplates, setShowMoreTemplates] = useState(false);
  const [specialistCategory, setSpecialistCategory] = useState<TemplateCategory>('all');

  const flagshipTemplates = useMemo(
    () => HERO_FLAGSHIP_TEMPLATES.map((id) => getTemplateById(id)),
    [],
  );

  const freeTemplates = useMemo(
    () => RESUME_TEMPLATES.filter((item) => item.tier === 'community'),
    [],
  );

  const specialistProTemplates = useMemo(
    () => RESUME_TEMPLATES.filter((item) => item.tier === 'pro' && item.category !== 'signature'),
    [],
  );

  const filteredSpecialistTemplates = useMemo(() => {
    if (specialistCategory === 'all') return specialistProTemplates;
    return specialistProTemplates.filter((item) => item.category === specialistCategory);
  }, [specialistProTemplates, specialistCategory]);

  const specialistCategories = useMemo(
    () => TEMPLATE_CATEGORIES.filter((cat) => cat.id !== 'signature'),
    [],
  );

  return (
    <section
      id="templates"
      className="scroll-mt-20 border-y border-separator-border bg-background-secondary-default/55"
    >
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-1.5 font-mono text-caption-1-semibold tracking-wider text-accent-600 uppercase">
              <span className="size-1.5 rounded-full bg-accent-600" aria-hidden="true" />
              {copy.templatesEyebrow}
            </span>
            <h2 className="mt-3 text-title-1-semibold tracking-tight text-text-primary [text-wrap:balance] sm:text-display-4-semibold">
              {copy.templatesTitle}
            </h2>
            <p className="mt-3 text-body-regular leading-relaxed text-text-secondary sm:text-headline-regular">
              {copy.templatesSubtitle}
            </p>
          </div>
          <Button
            variant="secondary"
            size="medium"
            leadingIcon={RiLayoutGridLine}
            onClick={onBrowseAll}
          >
            {copy.templatesBrowseCta}
          </Button>
        </div>

        {/* 5 Flagship Editorial Series Real A4 Miniatures */}
        <div className="mt-10">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-headline-semibold text-text-primary">
              {copy.templatesFlagshipLabel}
            </h3>
            <Chip color="blue" variant="caption">
              {flagshipTemplates.length} {copy.tierPro}
            </Chip>
          </div>

          <div
            data-testid="landing-flagship-gallery"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5"
          >
            {flagshipTemplates.map((tpl) => {
              const craft =
                FLAGSHIP_CRAFT_TAGS[tpl.id as (typeof HERO_FLAGSHIP_TEMPLATES)[number]];
              return (
                <MiniTemplateCard
                  key={tpl.id}
                  template={tpl}
                  document={sampleDocument}
                  craftTag={isEn ? craft.en : craft.zh}
                  locale={locale}
                  onSelect={() => onSelectTemplate(tpl.id, tpl.defaultAccent)}
                />
              );
            })}
          </div>
        </div>

        {/* 4 Forever-Free ATS Classic Single-Column + Expandable 12 Specialist Tracks */}
        <div className="mt-8 rounded-3xl border border-border-button-default bg-background-primary-default p-5 shadow-card sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-headline-semibold text-text-primary">{copy.templatesFreeLabel}</h3>
            <Chip color="lime" variant="caption">
              {freeTemplates.length} {copy.tierCommunity}
            </Chip>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {freeTemplates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => onSelectTemplate(tpl.id, tpl.defaultAccent)}
                className="flex min-w-0 cursor-pointer flex-col justify-between gap-2 rounded-2xl border border-separator-border bg-background-secondary-default/70 p-4 text-start transition-colors duration-150 hover:border-accent-500 hover:bg-background-primary-hover outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="truncate text-body-2-semibold text-text-primary">
                    {isEn ? tpl.englishCode : tpl.name.split(' · ')[0]}
                  </span>
                  <Chip color="lime" variant="caption" className="shrink-0 py-0.5">
                    ATS {formatAtsCompat(tpl.atsCompatibility, locale)}
                  </Chip>
                </div>
                <p className="truncate text-caption-1-regular text-text-secondary">
                  {isEn ? tpl.sourceInspiration : tpl.designHighlight}
                </p>
              </button>
            ))}
          </div>

          {/* Expandable 12 Specialist Pro Layouts */}
          <div className="mt-5 border-t border-separator-border pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button
                variant="secondary"
                size="small"
                trailingIcon={showMoreTemplates ? RiArrowUpSLine : RiArrowDownSLine}
                aria-expanded={showMoreTemplates}
                onClick={() => setShowMoreTemplates((prev) => !prev)}
              >
                {showMoreTemplates
                  ? copy.templatesMoreToggleClose
                  : copy.templatesMoreToggleOpen}
              </Button>
              <div className="flex flex-wrap items-center gap-1.5 text-caption-1-regular text-text-secondary">
                <RiFileTextLine className="size-3.5 text-accent-600" aria-hidden="true" />
                <span>{copy.templatesFontTitle}</span>
              </div>
            </div>

            {showMoreTemplates ? (
              <div className="mt-4 space-y-4">
                <div className="flex flex-wrap gap-1.5">
                  {specialistCategories.map((cat) => {
                    const active = specialistCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setSpecialistCategory(cat.id)}
                        aria-pressed={active}
                        className={cx(
                          'cursor-pointer rounded-full border px-3 py-1 text-caption-1-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                          active
                            ? 'border-accent-500 bg-status-blue-background text-status-blue-text'
                            : 'border-separator-border bg-background-secondary-default text-text-secondary hover:border-border-button-hover hover:text-text-primary',
                        )}
                      >
                        {isEn ? CATEGORY_LABELS_EN[cat.id] : cat.label}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredSpecialistTemplates.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => onSelectTemplate(tpl.id, tpl.defaultAccent)}
                      className="flex min-w-0 cursor-pointer items-center justify-between gap-2.5 rounded-2xl border border-separator-border bg-background-secondary-default/55 px-3.5 py-2.5 text-start transition-colors hover:border-accent-500 hover:bg-background-primary-hover outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-body-2-medium text-text-primary">
                          {isEn ? tpl.englishCode : tpl.name}
                        </div>
                        <div className="truncate text-caption-2-regular text-text-secondary">
                          {isEn ? tpl.sourceInspiration : tpl.targetPersonas}
                        </div>
                      </div>
                      <span
                        aria-hidden="true"
                        className="size-2.5 shrink-0 rounded-full ring-1 ring-border-button-default"
                        style={{ backgroundColor: tpl.defaultAccent }}
                      />
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-separator-border bg-background-secondary-default p-3.5">
                  <p className="text-caption-1-regular text-text-secondary">
                    {copy.templatesFontBody}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {R2_FONT_PACKS.map((pack) => (
                      <Chip key={pack.id} color="soft" variant="caption">
                        {locale === 'zh-CN' ? pack.labelZh : pack.labelEn}
                      </Chip>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
};
