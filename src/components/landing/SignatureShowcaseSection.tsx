import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  RiArrowDownSLine,
  RiArrowRightLine,
  RiArrowUpSLine,
  RiCheckLine,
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
import { CURATED_COLOR_PALETTES } from '@/templates/designTokens';
import { R2_FONT_PACKS } from '@/templates/r2FontLoader';
import {
  RESUME_TEMPLATES,
  getTemplateById,
  type ResumeTemplateMeta,
} from '@/templates/templateCatalog';
import { cx } from '@/utils/cx';
import { formatAtsCompat, formatPaletteName, type LandingCopy } from './landingCopy';
import {
  EDITORIAL_EASE_OUT,
  EDITORIAL_SPRING_PILL,
  EditorialReveal,
  EditorialSectionHeader,
  RegistrationCross,
} from './primitives/EditorialPrimitives';
import { SpotlightSurface } from './primitives/SpotlightSurface';

const A4_BASE_WIDTH_PX = 794;
const A4_BASE_HEIGHT_PX = 1123;

type ShowcaseTrackKey = 'flagship' | 'ats' | 'twocol' | 'academic' | 'global';

interface ShowcaseTrackConfig {
  key: ShowcaseTrackKey;
  labelZh: string;
  labelEn: string;
  templateIds: readonly string[];
}

const SHOWCASE_TRACKS: ReadonlyArray<ShowcaseTrackConfig> = [
  {
    key: 'flagship',
    labelZh: '旗舰 5 套',
    labelEn: '5 Flagships',
    templateIds: HERO_FLAGSHIP_TEMPLATES,
  },
  {
    key: 'ats',
    labelZh: 'ATS 经典',
    labelEn: 'ATS Classic',
    templateIds: ['ats-standard', 'campus-scholar', 'silicon-architect', 'bilingual-modern'],
  },
  {
    key: 'twocol',
    labelZh: '双栏高密度',
    labelEn: 'Dense 2-Col',
    templateIds: ['deedy-modern-pro', 'sidebar-ink-pro', 'product-growth-pro', 'geek-pm-classic'],
  },
  {
    key: 'academic',
    labelZh: '学术科研',
    labelEn: 'Academic & Exec',
    templateIds: [
      'academic-research-pro',
      'chinese-latex-clean',
      'executive-slate-pro',
      'finance-consulting-pro',
    ],
  },
  {
    key: 'global',
    labelZh: '海归英文',
    labelEn: 'Global & AI',
    templateIds: ['global-bilingual-pro', 'bilingual-modern', 'swiss-minimal', 'ai-architect-pro'],
  },
];

const SHOWCASE_SWATCH_IDS = [
  'oxford-burgundy',
  'royal-navy',
  'graphite-black',
  'klein-blue',
  'teal-jade',
] as const;

function getGeneTag(template: ResumeTemplateMeta, isEn: boolean): string {
  const flagshipCraft =
    FLAGSHIP_CRAFT_TAGS[template.id as (typeof HERO_FLAGSHIP_TEMPLATES)[number]];
  if (flagshipCraft) return isEn ? flagshipCraft.en : flagshipCraft.zh;
  if (isEn) return template.sourceInspiration;
  return template.designHighlight.split('，')[0];
}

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
  const prefersReduced = useReducedMotion();

  const [activeTrack, setActiveTrack] = useState<ShowcaseTrackKey>('flagship');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(HERO_FLAGSHIP_TEMPLATES[0]);
  const [selectedAccent, setSelectedAccent] = useState<string>(
    getTemplateById(HERO_FLAGSHIP_TEMPLATES[0]).defaultAccent,
  );
  const [showAllIndex, setShowAllIndex] = useState<boolean>(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const templateOptionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [stageWidth, setStageWidth] = useState<number>(520);

  useEffect(() => {
    const node = stageRef.current;
    if (!node) return;
    const update = () => {
      const w = Math.round(node.getBoundingClientRect().width);
      if (w > 0) setStageWidth(w);
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const trackTemplates = useMemo(() => {
    const track = SHOWCASE_TRACKS.find((item) => item.key === activeTrack) ?? SHOWCASE_TRACKS[0];
    return track.templateIds.map((id) => getTemplateById(id));
  }, [activeTrack]);

  const activeTemplate = useMemo(
    () => trackTemplates.find((tpl) => tpl.id === selectedTemplateId) ?? trackTemplates[0],
    [trackTemplates, selectedTemplateId],
  );

  const swatches = useMemo(
    () =>
      SHOWCASE_SWATCH_IDS.map((id) =>
        CURATED_COLOR_PALETTES.find((palette) => palette.id === id),
      ).filter((item): item is (typeof CURATED_COLOR_PALETTES)[number] => Boolean(item)),
    [],
  );

  const handleTrackChange = (trackKey: ShowcaseTrackKey) => {
    setActiveTrack(trackKey);
    const nextTrack = SHOWCASE_TRACKS.find((item) => item.key === trackKey) ?? SHOWCASE_TRACKS[0];
    const firstTpl = getTemplateById(nextTrack.templateIds[0]);
    setSelectedTemplateId(firstTpl.id);
    setSelectedAccent(firstTpl.defaultAccent);
  };

  const handleSelectItem = (tpl: ResumeTemplateMeta) => {
    setSelectedTemplateId(tpl.id);
    setSelectedAccent(tpl.defaultAccent);
  };

  const handleTemplateListboxKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const currentIndex = trackTemplates.findIndex((tpl) => tpl.id === activeTemplate.id);
    const count = trackTemplates.length;
    if (count === 0) return;
    let nextIndex: number | null = null;
    if (event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % count;
    } else if (event.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + count) % count;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = count - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    handleSelectItem(trackTemplates[nextIndex]);
    templateOptionRefs.current[nextIndex]?.focus();
  };

  const paperScale = useMemo(() => {
    const usable = Math.max(240, stageWidth - 48);
    return Math.min(0.66, Math.max(0.32, usable / A4_BASE_WIDTH_PX));
  }, [stageWidth]);

  const scaledW = Math.round(A4_BASE_WIDTH_PX * paperScale);
  const scaledH = Math.round(A4_BASE_HEIGHT_PX * paperScale);

  return (
    <section
      id="templates"
      className="scroll-mt-20 border-y border-separator-border bg-background-secondary-default/45"
    >
      <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
        {/* Centered Header + 5-Track Filter Capsules */}
        <EditorialReveal>
          <EditorialSectionHeader
            indexLabel="02"
            eyebrow={copy.templatesEyebrow}
            title={copy.templatesTitle}
            subtitle={copy.templatesSubtitle}
          />

          <div className="mt-8 flex justify-center">
            <div
              role="group"
              aria-label={copy.templatesEyebrow}
              className="inline-flex flex-wrap items-center justify-center gap-1 rounded-2xl border border-separator-border bg-background-primary-default p-1.5 shadow-2xs"
            >
              {SHOWCASE_TRACKS.map((track) => {
                const selected = track.key === activeTrack;
                return (
                  <button
                    key={track.key}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => handleTrackChange(track.key)}
                    className={cx(
                      'relative cursor-pointer rounded-xl px-3.5 py-1.5 text-caption-1-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                      selected
                        ? 'text-text-primary'
                        : 'text-text-secondary hover:text-text-primary',
                    )}
                  >
                    {selected ? (
                      <motion.span
                        layoutId={prefersReduced ? undefined : 'showcase-track-pill'}
                        transition={EDITORIAL_SPRING_PILL}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-xl border border-accent-500/35 bg-status-blue-background/70 shadow-2xs"
                      />
                    ) : null}
                    <span className="relative z-10">
                      {isEn ? track.labelEn : track.labelZh}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </EditorialReveal>

        {/* Editorial Spotlight Main Stage: Asymmetric 12-col (Left 5-col Selector Rail / Right 7-col Large A4 Stage) */}
        <EditorialReveal delay={0.08} className="relative mt-10">
          <RegistrationCross className="absolute -start-[5.5px] -top-[5.5px] z-30 hidden sm:block" />
          <RegistrationCross className="absolute -end-[5.5px] -top-[5.5px] z-30 hidden sm:block" />
          <RegistrationCross className="absolute -start-[5.5px] -bottom-[5.5px] z-30 hidden sm:block" />
          <RegistrationCross className="absolute -end-[5.5px] -bottom-[5.5px] z-30 hidden sm:block" />

          <div
            data-testid="landing-flagship-gallery"
            className="grid grid-cols-1 gap-px overflow-hidden rounded-3xl border border-separator-border bg-separator-border shadow-lg lg:grid-cols-12"
          >
            {/* Left 5-col Interactive Editorial Index List */}
            <div className="flex flex-col justify-between bg-background-primary-default p-4 sm:p-5 lg:col-span-5">
              <div
                className="space-y-2"
                role="listbox"
                aria-label={copy.templatesTitle}
                onKeyDown={handleTemplateListboxKeyDown}
              >
                {trackTemplates.map((tpl, idx) => {
                  const selected = tpl.id === activeTemplate.id;
                  return (
                    <SpotlightSurface
                      key={tpl.id}
                      ring={selected}
                      className="rounded-2xl"
                    >
                      <button
                        ref={(node) => {
                          templateOptionRefs.current[idx] = node;
                        }}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        tabIndex={selected ? 0 : -1}
                        onClick={() => handleSelectItem(tpl)}
                        className={cx(
                          'relative flex w-full cursor-pointer flex-col gap-1.5 overflow-hidden rounded-2xl border p-4 text-start transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                          selected
                            ? 'border-accent-500/60 bg-background-secondary-default/85 shadow-2xs'
                            : 'border-separator-border bg-background-primary-default hover:border-border-button-hover hover:bg-background-secondary-default/45',
                        )}
                      >
                        {/* Smooth Left Accent Bar Indicator */}
                        {selected ? (
                          <motion.span
                            layoutId={prefersReduced ? undefined : 'showcase-active-rail'}
                            transition={EDITORIAL_SPRING_PILL}
                            aria-hidden="true"
                            className="absolute inset-y-3 start-0 w-1 rounded-e-full bg-accent-600"
                          />
                        ) : null}

                        <div className="flex items-start justify-between gap-2 ps-1 sm:items-center">
                          <div className="flex min-w-0 items-baseline gap-2.5 sm:items-center">
                            <span
                              className={cx(
                                'shrink-0 font-mono text-caption-1-semibold tabular-nums',
                                selected ? 'text-status-blue-text' : 'text-text-tertiary',
                              )}
                            >
                              0{idx + 1}
                            </span>
                            <span className="break-words text-body-semibold text-text-primary sm:truncate">
                              {isEn ? tpl.englishCode : tpl.name.split(' · ')[0]}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <Chip
                              color={tpl.tier === 'community' ? 'lime' : 'blue'}
                              variant="caption"
                              className="py-0.5"
                            >
                              {tpl.tier === 'community' ? copy.tierCommunity : copy.tierPro}
                            </Chip>
                            <span
                              aria-hidden="true"
                              className="size-2.5 rounded-full ring-1 ring-border-button-default"
                              style={{ backgroundColor: tpl.defaultAccent }}
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 ps-1">
                          <span className="rounded-md bg-background-tertiary-default/80 px-2 py-0.5 text-caption-2-medium text-text-secondary">
                            {getGeneTag(tpl, isEn)}
                          </span>
                          <span className="text-caption-2-medium text-text-tertiary">
                            ATS {formatAtsCompat(tpl.atsCompatibility, locale)}
                          </span>
                        </div>

                        <p className="ps-1 text-caption-1-regular text-text-secondary">
                          {isEn ? tpl.sourceInspiration : tpl.targetPersonas}
                        </p>
                      </button>
                    </SpotlightSurface>
                  );
                })}
              </div>

              {/* Left Column Footer Quick Action */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-separator-border pt-4">
                <div className="flex items-center gap-1.5 text-caption-1-regular text-text-secondary">
                  <RiFileTextLine className="size-3.5 shrink-0 text-status-blue-text" aria-hidden="true" />
                  <span>{isEn ? '21 ISO A4 layouts in Studio' : '工作台共内置 21 套 ISO A4 版式'}</span>
                </div>
                <Button
                  variant="secondary"
                  size="small"
                  leadingIcon={RiLayoutGridLine}
                  onClick={onBrowseAll}
                >
                  {copy.templatesBrowseCta}
                </Button>
              </div>
            </div>

            {/* Right 7-col Large Live A4 Paper Spotlight Stage */}
            <div className="flex flex-col bg-background-primary-default lg:col-span-7">
              {/* Stage Top Calibration & Live Ink Swatch Bar */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-separator-border px-5 py-3.5 sm:items-center">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      data-testid="showcase-active-template-title"
                      className="break-words text-body-semibold text-text-primary sm:truncate"
                    >
                      {isEn ? activeTemplate.englishCode : activeTemplate.name}
                    </span>
                    <Chip color="soft" variant="caption" className="hidden shrink-0 sm:inline-flex">
                      210 × 297mm
                    </Chip>
                  </div>
                  <p className="mt-0.5 text-caption-1-regular leading-relaxed text-text-secondary">
                    {isEn ? activeTemplate.sourceInspiration : activeTemplate.designHighlight}
                  </p>
                </div>

                {/* Live 5-Ink Swatch Strip */}
                <div
                  role="group"
                  aria-label={isEn ? 'Test pressroom ink color' : '实时试换出版印色'}
                  className="flex shrink-0 items-center gap-1.5 rounded-full border border-separator-border bg-background-secondary-default px-2.5 py-1"
                >
                  {swatches.map((palette) => {
                    const selected = palette.accent.toUpperCase() === selectedAccent.toUpperCase();
                    return (
                      <button
                        key={palette.id}
                        type="button"
                        aria-label={formatPaletteName(palette, locale)}
                        aria-pressed={selected}
                        onClick={() => setSelectedAccent(palette.accent)}
                        className={cx(
                          'flex size-5 cursor-pointer items-center justify-center rounded-full border transition-transform duration-150 motion-reduce:transition-none outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:ring-offset-1',
                          selected
                            ? 'scale-110 border-text-primary ring-2 ring-accent-500/35'
                            : 'border-border-button-default [@media(hover:hover)_and_(pointer:fine)]:hover:scale-105',
                        )}
                        style={{ backgroundColor: palette.accent }}
                      >
                        {selected ? (
                          <RiCheckLine className="size-3 text-text-white" aria-hidden="true" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Real Scaled Live A4 Paper Sheet (Strictly passes thumbnailMode -> 0 duplicate #resume-a4-sheet IDs) */}
              <div
                ref={stageRef}
                className="editorial-dot-surface relative flex flex-1 flex-col items-center justify-center px-5 py-6 sm:px-8 sm:py-8"
              >
                <motion.div
                  key={`${activeTemplate.id}-${selectedAccent}`}
                  initial={prefersReduced ? false : { opacity: 0.4, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, ease: EDITORIAL_EASE_OUT }}
                  className="relative overflow-hidden rounded-xl shadow-xl ring-1 ring-border-button-default"
                  style={{
                    width: `${scaledW}px`,
                    height: `${scaledH}px`,
                    backgroundColor: '#ffffff',
                    colorScheme: 'only light',
                  }}
                >
                  <div
                    aria-hidden="true"
                    className="pointer-events-none origin-top-left select-none"
                    style={{
                      width: `${A4_BASE_WIDTH_PX}px`,
                      transform: `scale(${paperScale})`,
                    }}
                  >
                    <ResumeSheetRenderer
                      document={sampleDocument}
                      previewTemplateId={activeTemplate.id}
                      previewAccentColor={selectedAccent}
                      highlightMetrics
                      thumbnailMode
                    />
                  </div>
                </motion.div>
              </div>

              {/* Stage Bottom Action Rail */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-separator-border bg-background-primary-default px-5 py-3.5">
                <span className="text-caption-1-regular text-text-secondary">
                  {isEn
                    ? '100% live A4 vector preview · Zero screenshot mockups'
                    : '实时真渲染 A4 引擎 · 所见即导出矢量排版'}
                </span>
                <Button
                  variant="primary"
                  size="small"
                  trailingIcon={RiArrowRightLine}
                  onClick={() => onSelectTemplate(activeTemplate.id, selectedAccent)}
                >
                  {copy.templatesUseCurrentCta}
                </Button>
              </div>
            </div>
          </div>
        </EditorialReveal>

        {/* Expandable Complete 21-Template Directory + Font Engine Note */}
        <div className="mt-6 rounded-2xl border border-separator-border bg-background-primary-default p-4 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              variant="secondary"
              size="small"
              trailingIcon={showAllIndex ? RiArrowUpSLine : RiArrowDownSLine}
              aria-expanded={showAllIndex}
              onClick={() => setShowAllIndex((prev) => !prev)}
            >
              {showAllIndex ? copy.templatesAllToggleClose : copy.templatesAllToggleOpen}
            </Button>
            <span className="text-caption-1-regular text-text-secondary">
              {copy.templatesFontTitle}
            </span>
          </div>

          {showAllIndex ? (
            <div className="mt-4 space-y-4 border-t border-separator-border pt-4">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {RESUME_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => onSelectTemplate(tpl.id, tpl.defaultAccent)}
                    className="flex min-w-0 cursor-pointer items-center justify-between gap-2.5 rounded-xl border border-separator-border bg-background-secondary-default/55 px-3.5 py-2.5 text-start transition-colors hover:border-accent-500 hover:bg-background-primary-hover outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                  >
                    <div className="min-w-0">
                      <div className="break-words text-body-2-medium text-text-primary sm:truncate">
                        {isEn ? tpl.englishCode : tpl.name}
                      </div>
                      <div className="text-caption-2-regular text-text-secondary sm:truncate">
                        {isEn ? tpl.sourceInspiration : tpl.targetPersonas}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Chip
                        color={tpl.tier === 'community' ? 'lime' : 'soft'}
                        variant="caption"
                        className="py-0.5"
                      >
                        {tpl.tier === 'community' ? copy.tierCommunity : copy.tierPro}
                      </Chip>
                      <span
                        aria-hidden="true"
                        className="size-2.5 rounded-full ring-1 ring-border-button-default"
                        style={{ backgroundColor: tpl.defaultAccent }}
                      />
                    </div>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-separator-border bg-background-secondary-default/70 p-3.5">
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
    </section>
  );
};
