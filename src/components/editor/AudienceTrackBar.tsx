import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  RiArrowDownSLine,
  RiCheckLine,
  RiCompass3Line,
  RiInformationLine,
  RiSparkling2Line,
} from '@remixicon/react';
import {
  DEFAULT_TARGET_PROFILE,
  type AudienceProfile,
  type DomainFamilyId,
  type ResumeDocument,
  type SubmissionTrackId,
} from '@/core/resumeSchema';
import { useOptionalI18n, type UiLocale } from '@/core/i18n';
import {
  inferAudienceCoordinates,
  preloadDomainPack,
  resolvePolicySync,
} from '@/methodology/policy/policyResolver';
import { Button } from '@/components/base/buttons/button';
import { Chip } from '@/components/base/badges/chip';
import { Select, SelectItem } from '@/components/base/select/select';
import { cx } from '@/utils/cx';

export interface AudienceTrackBarProps {
  doc: ResumeDocument;
  onChangeDocument: (next: ResumeDocument, options?: { coalesce?: boolean }) => void;
  uiLanguage?: UiLocale;
}

interface TrackOptionMeta {
  id: SubmissionTrackId;
  labelZh: string;
  labelEn: string;
  shortLabelZh: string;
  shortLabelEn: string;
  descZh: string;
  descEn: string;
  badgeZh?: string;
  badgeEn?: string;
}

export const SUBMISSION_TRACK_OPTIONS: readonly TrackOptionMeta[] = [
  {
    id: 'cn-ats-resume',
    labelZh: '企业附件（北森/Moka/民企大厂）',
    labelEn: 'Corporate ATS Attachment (Beisen/Moka)',
    shortLabelZh: '企业附件',
    shortLabelEn: 'Corporate ATS',
    descZh: '1–2 页标准 PDF，校验实习/全职分列与教育四要素',
    descEn: '1–2 page ATS-clean PDF with education & internship checks',
  },
  {
    id: 'cn-platform-card',
    labelZh: 'BOSS・猎聘平台卡片',
    labelEn: 'BOSS / Liepin Profile Card',
    shortLabelZh: 'BOSS・猎聘卡片',
    shortLabelEn: 'Platform Card',
    descZh: '不强制压页，生成平台字段与 120 字内实证招呼语',
    descEn: 'Platform fields & concise verified greeting without forced compression',
  },
  {
    id: 'cn-institutional',
    labelZh: '体制・国央企・医院报名表',
    labelEn: 'Public Sector / SOE / Hospital Form',
    shortLabelZh: '体制・报名表',
    shortLabelEn: 'Institutional Form',
    descZh: '豁免中性动词，支持政治面貌/时间轴与公考匿名材料隔离',
    descEn: 'Neutral verb rules, continuous timeline & public-exam redaction',
  },
  {
    id: 'academic-clinical-cv',
    labelZh: '学术・临床长 CV（多页免费）',
    labelEn: 'Academic / Clinical CV (Free Multi-page)',
    shortLabelZh: '学术/临床长 CV',
    shortLabelEn: 'Academic/Clinical CV',
    descZh: '不限页且关闭强制压 1 页，突出论著、基金、规培与执业资格',
    descEn: 'Unlimited pages, no forced 1-page fit; highlights papers, grants & licensure',
    badgeZh: '多页免费',
    badgeEn: 'Free Multi-page',
  },
  {
    id: 'international-en',
    labelZh: '海外・外企英文',
    labelEn: 'International English (EEO-Safe)',
    shortLabelZh: '海外英文',
    shortLabelEn: 'International EN',
    descZh: '自动关闭头像与 EEO 敏感字段，支持 A4 / Letter 英文投影',
    descEn: 'Hides photo & EEO-sensitive attributes; supports A4 / Letter',
  },
];

interface DomainOptionMeta {
  id: DomainFamilyId;
  labelZh: string;
  labelEn: string;
}

export const DOMAIN_FAMILY_OPTIONS: readonly DomainOptionMeta[] = [
  { id: 'general', labelZh: '通用', labelEn: 'General' },
  { id: 'software-ai', labelZh: '软件与 AI', labelEn: 'Software & AI' },
  { id: 'product-growth', labelZh: '产品与增长', labelEn: 'Product & Growth' },
  { id: 'finance-legal-consulting', labelZh: '金融法务咨询', labelEn: 'Finance, Legal & Consulting' },
  { id: 'hardware-manufacturing-eng', labelZh: '制造与工程', labelEn: 'Hardware & Engineering' },
  { id: 'healthcare-pharma', labelZh: '医疗卫生', labelEn: 'Healthcare & Pharma' },
  { id: 'academic-research', labelZh: '学术科研', labelEn: 'Academic & Research' },
  { id: 'public-sector-education', labelZh: '体制国央企', labelEn: 'Public Sector & Education' },
  { id: 'sales-service-retail', labelZh: '销售与服务', labelEn: 'Sales, Service & Retail' },
  { id: 'design-creative-media', labelZh: '设计与创意', labelEn: 'Design, Creative & Media' },
  { id: 'skilled-trades-frontline', labelZh: '技工与一线', labelEn: 'Skilled Trades & Frontline' },
];

function getDomainLabel(id: DomainFamilyId, isEn: boolean): string {
  const found = DOMAIN_FAMILY_OPTIONS.find((item) => item.id === id);
  if (!found) return isEn ? 'General' : '通用';
  return isEn ? found.labelEn : found.labelZh;
}

function getTrackShortLabel(id: SubmissionTrackId, isEn: boolean): string {
  const found = SUBMISSION_TRACK_OPTIONS.find((item) => item.id === id);
  if (!found) return isEn ? 'Corporate ATS' : '企业附件';
  return isEn ? found.shortLabelEn : found.shortLabelZh;
}

export const AudienceTrackBar: React.FC<AudienceTrackBarProps> = ({
  doc,
  onChangeDocument,
  uiLanguage,
}) => {
  const i18n = useOptionalI18n();
  const effectiveUiLanguage: UiLocale = uiLanguage ?? i18n?.locale ?? 'zh-CN';
  const isEn = effectiveUiLanguage === 'en-US';
  const panelId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [packTick, setPackTick] = useState(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const inferred = useMemo(() => inferAudienceCoordinates(doc), [doc]);

  const activeDomain: DomainFamilyId = inferred.domainFamily;
  const activeSecondaryDomain: DomainFamilyId | undefined = inferred.secondaryDomainFamily;
  const activeTrack: SubmissionTrackId = inferred.submissionTrack;
  const isUserConfirmed = Boolean(doc.audienceProfile?.userConfirmed);
  const showLowConfidenceHint = !isUserConfirmed && inferred.confidence === 'low';

  const policy = useMemo(
    () =>
      resolvePolicySync({
        domainFamily: activeDomain,
        secondaryDomainFamily: activeSecondaryDomain,
        careerStage: inferred.careerStage,
        submissionTrack: activeTrack,
        states: inferred.states,
        postingPolicy: doc.targetJd.trim() ? { jd: doc.targetJd } : undefined,
        userOverrides: {
          preferredPageLimit:
            doc.targetProfile?.preferredPageLimit && doc.targetProfile.preferredPageLimit !== 'auto'
              ? doc.targetProfile.preferredPageLimit
              : doc.layout.preferredPageLimit,
          showAvatar: doc.layout.showAvatar,
        },
      }),
    [
      activeDomain,
      activeSecondaryDomain,
      activeTrack,
      doc.layout.preferredPageLimit,
      doc.layout.showAvatar,
      doc.targetJd,
      doc.targetProfile?.preferredPageLimit,
      inferred.careerStage,
      inferred.states,
      packTick,
    ]
  );

  const isUnlimitedCvConfigured =
    doc.targetProfile?.preferredPageLimit === 'unlimited-cv' ||
    doc.layout.preferredPageLimit === 'unlimited-cv';

  const warmDomainPack = (domain: DomainFamilyId, secondary?: DomainFamilyId) => {
    const targets = [domain, secondary].filter(
      (item): item is DomainFamilyId => Boolean(item && item !== 'general')
    );
    if (targets.length === 0) return;
    void Promise.all(targets.map((item) => preloadDomainPack(item)))
      .then(() => {
        if (isMountedRef.current) {
          setPackTick((tick) => tick + 1);
        }
      })
      .catch(() => {});
  };

  const commitAudienceProfile = (patch: Partial<AudienceProfile>) => {
    const nextDomain = patch.domainFamily ?? activeDomain;
    const rawSecondary =
      'secondaryDomainFamily' in patch ? patch.secondaryDomainFamily : activeSecondaryDomain;
    const nextSecondary =
      rawSecondary && rawSecondary !== nextDomain && rawSecondary !== 'general'
        ? rawSecondary
        : undefined;
    const nextTrack = patch.submissionTrack ?? activeTrack;
    const nextStates = patch.states ?? doc.audienceProfile?.states ?? [...inferred.states];

    warmDomainPack(nextDomain, nextSecondary);

    const nextProfile: AudienceProfile = {
      domainFamily: nextDomain,
      ...(nextSecondary ? { secondaryDomainFamily: nextSecondary } : {}),
      submissionTrack: nextTrack,
      states: [...new Set(nextStates)].sort(),
      userConfirmed: true,
    };
    const shouldClearCompactLevel =
      nextTrack === 'academic-clinical-cv' && (doc.layout.compactLevel ?? 0) !== 0;

    onChangeDocument(
      {
        ...doc,
        updatedAt: new Date().toISOString(),
        audienceProfile: nextProfile,
        ...(shouldClearCompactLevel
          ? {
              layout: {
                ...doc.layout,
                compactLevel: 0,
              },
            }
          : {}),
      },
      { coalesce: false }
    );
  };

  const handleSyncUnlimitedCv = () => {
    const baseTargetProfile = doc.targetProfile || DEFAULT_TARGET_PROFILE;
    onChangeDocument(
      {
        ...doc,
        updatedAt: new Date().toISOString(),
        targetProfile: {
          ...baseTargetProfile,
          preferredPageLimit: 'unlimited-cv',
        },
        layout: {
          ...doc.layout,
          preferredPageLimit: 'unlimited-cv',
          compactLevel: 0,
        },
      },
      { coalesce: false }
    );
  };

  const domainLabel = getDomainLabel(activeDomain, isEn);
  const secondaryDomainLabel = activeSecondaryDomain
    ? getDomainLabel(activeSecondaryDomain, isEn)
    : null;
  const trackShortLabel = getTrackShortLabel(activeTrack, isEn);

  const secondarySelectOptions = useMemo(
    () =>
      DOMAIN_FAMILY_OPTIONS.filter(
        (opt) => opt.id !== 'general' && opt.id !== activeDomain
      ),
    [activeDomain]
  );

  return (
    <div
      data-testid="audience-track-bar"
      className="space-y-2"
    >
      {/* Compact 1-Row Status Capsule */}
      <div
        role="region"
        aria-label={isEn ? 'Diagnostic and submission standard' : '诊断与投递标准'}
        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-separator-border bg-background-primary-default px-3 py-2 shadow-2xs"
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          <RiCompass3Line className="size-4 shrink-0 text-accent-600" aria-hidden />
          <span className="text-caption-1-medium text-text-secondary">
            {isEn ? 'Standard:' : '诊断与投递标准：'}
          </span>
          <span
            data-testid="audience-track-summary"
            className="truncate text-body-2-semibold text-text-primary"
          >
            {domainLabel}
            {secondaryDomainLabel ? ` + ${secondaryDomainLabel}` : ''}
            {' · '}
            {trackShortLabel}
          </span>
          {showLowConfidenceHint ? (
            <Chip color="soft" variant="caption" className="gap-1 py-0.5">
              <RiSparkling2Line className="size-3 shrink-0 text-accent-600" aria-hidden />
              <span>{isEn ? 'Auto-inferred · Click to adjust' : '智能推断 · 点击微调'}</span>
            </Chip>
          ) : null}
          {activeTrack === 'academic-clinical-cv' ? (
            <Chip color="lime" variant="caption" className="py-0.5">
              {isEn ? 'Free Multi-page CV' : '多页免费'}
            </Chip>
          ) : null}
        </div>

        <Button
          variant="secondary"
          size="xs"
          aria-expanded={isOpen}
          aria-controls={panelId}
          title={isEn ? 'Switch domain and submission track' : '切换诊断与投递标准'}
          onClick={() => setIsOpen((prev) => !prev)}
          className="shrink-0 gap-1"
        >
          <span>{isEn ? 'Switch' : '切换'}</span>
          <RiArrowDownSLine
            className={cx(
              'size-3.5 shrink-0 transition-transform duration-150',
              isOpen && 'rotate-180'
            )}
            aria-hidden
          />
        </Button>
      </div>

      {/* Lightweight Inline Selector Popover Surface */}
      {isOpen ? (
        <div
          id={panelId}
          data-testid="audience-track-panel"
          className="space-y-4 rounded-3xl border border-border-button-default bg-background-primary-default p-4 shadow-sm"
        >
          {/* 1. Submission Track (5-choice cards) */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-body-2-semibold text-text-primary">
                {isEn ? '1. Submission Track' : '1. 投递渠道轨'}
              </span>
              <span className="text-caption-2-regular text-text-tertiary">
                {isEn
                  ? 'Controls page limits, avatar visibility & review rules'
                  : '决定页数偏好、照片合规与诊断口径'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {SUBMISSION_TRACK_OPTIONS.map((trackOpt) => {
                const selected = activeTrack === trackOpt.id;
                return (
                  <button
                    key={trackOpt.id}
                    type="button"
                    data-track-id={trackOpt.id}
                    aria-pressed={selected}
                    onClick={() => commitAudienceProfile({ submissionTrack: trackOpt.id })}
                    className={cx(
                      'flex w-full cursor-pointer items-start justify-between gap-2.5 rounded-2xl border px-3 py-2.5 text-start transition-colors outline-none',
                      'focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                      selected
                        ? 'border-accent-500/45 bg-status-blue-background/35 text-text-primary'
                        : 'border-separator-border bg-background-secondary-default/55 text-text-primary hover:border-border-button-hover hover:bg-background-secondary-hover'
                    )}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-body-2-medium text-text-primary">
                          {isEn ? trackOpt.labelEn : trackOpt.labelZh}
                        </span>
                        {trackOpt.badgeZh ? (
                          <Chip color="lime" variant="caption" className="py-0">
                            {isEn ? trackOpt.badgeEn : trackOpt.badgeZh}
                          </Chip>
                        ) : null}
                      </div>
                      <p className="text-caption-2-regular text-text-secondary">
                        {isEn ? trackOpt.descEn : trackOpt.descZh}
                      </p>
                    </div>
                    <span
                      aria-hidden
                      className={cx(
                        'mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full border',
                        selected
                          ? 'border-accent-600 bg-accent-600 text-text-white'
                          : 'border-border-button-default bg-background-primary-default'
                      )}
                    >
                      {selected ? <RiCheckLine className="size-3" /> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Academic / Clinical CV free unlimited-page prompt */}
          {activeTrack === 'academic-clinical-cv' ? (
            <div
              role="status"
              data-testid="academic-cv-page-limit-prompt"
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-accent-500/30 bg-status-blue-background/30 px-3 py-2.5"
            >
              <div className="flex min-w-0 flex-1 items-start gap-2">
                <RiInformationLine className="mt-0.5 size-4 shrink-0 text-status-blue-text" aria-hidden />
                <p className="text-caption-1-regular text-text-primary">
                  {isUnlimitedCvConfigured
                    ? isEn
                      ? 'Academic/Clinical multi-page CV mode is synced (free, no paywall). Forced 1-page compression is turned off.'
                      : '已同步为学术/临床长 CV 不限页模式（免费开放，无付费墙），已关闭强制压一页。'
                    : isEn
                      ? 'Academic/Clinical CV supports unlimited pages for free (no paywall) and disables forced 1-page compression.'
                      : '学术/临床长 CV 支持多页免费展示（无付费墙），并自动关闭强制压一页；可一键同步篇幅偏好。'}
                </p>
              </div>
              {!isUnlimitedCvConfigured ? (
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={handleSyncUnlimitedCv}
                  className="shrink-0 border-accent-500/40 bg-background-primary-default text-accent-600 hover:bg-background-primary-hover"
                >
                  {isEn ? 'Sync Unlimited CV (Free)' : '同步为不限页长 CV（免费）'}
                </Button>
              ) : null}
            </div>
          ) : null}

          {/* 2. Domain Family (10 industries + General) & Optional Secondary Domain */}
          <div className="space-y-3 border-t border-separator-border pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-body-2-semibold text-text-primary">
                {isEn ? '2. Industry Domain' : '2. 行业赛道'}
              </span>
              <span className="text-caption-2-regular text-text-tertiary">
                {policy.packLoaded || activeDomain === 'general'
                  ? isEn
                    ? 'Domain rules active'
                    : '专属行业包已就绪'
                  : isEn
                    ? 'Preloading domain pack…'
                    : '正在预热行业包…'}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5" role="group" aria-label={isEn ? 'Primary industry domain' : '主行业赛道'}>
              {DOMAIN_FAMILY_OPTIONS.map((domainOpt) => {
                const selected = activeDomain === domainOpt.id;
                return (
                  <button
                    key={domainOpt.id}
                    type="button"
                    data-domain-id={domainOpt.id}
                    aria-pressed={selected}
                    onClick={() => commitAudienceProfile({ domainFamily: domainOpt.id })}
                    className={cx(
                      'inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-caption-1-medium transition-colors outline-none',
                      'focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                      selected
                        ? 'border-accent-500/45 bg-status-blue-background text-status-blue-text'
                        : 'border-separator-border bg-background-secondary-default text-text-secondary hover:border-border-button-hover hover:bg-background-secondary-hover hover:text-text-primary'
                    )}
                  >
                    {selected ? <RiCheckLine className="size-3 shrink-0" aria-hidden /> : null}
                    <span>{isEn ? domainOpt.labelEn : domainOpt.labelZh}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-end justify-between gap-2">
              <div className="min-w-0 flex-1 sm:max-w-xs">
                <Select
                  label={isEn ? 'Secondary domain (optional)' : '辅赛道（可选）'}
                  size="sm"
                  triggerClassName="h-8"
                  selectedKey={activeSecondaryDomain ?? 'none'}
                  onSelectionChange={(key) => {
                    const nextKey = String(key);
                    commitAudienceProfile({
                      secondaryDomainFamily:
                        nextKey === 'none' ? undefined : (nextKey as DomainFamilyId),
                    });
                  }}
                >
                  <SelectItem id="none">
                    {isEn ? 'None (single domain)' : '不设置辅赛道'}
                  </SelectItem>
                  {secondarySelectOptions.map((opt) => (
                    <SelectItem key={opt.id} id={opt.id}>
                      {isEn ? opt.labelEn : opt.labelZh}
                    </SelectItem>
                  ))}
                </Select>
              </div>

              <Button
                variant="ghost"
                size="xs"
                onClick={() => setIsOpen(false)}
              >
                {isEn ? 'Done' : '完成'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
