import React, { useMemo } from 'react';
import {
  RiAlertLine,
  RiArrowRightUpLine,
  RiCheckboxCircleLine,
  RiCloseCircleLine,
  RiCompass3Line,
  RiShieldCheckLine,
} from '@remixicon/react';
import { Button } from '@/components/base/buttons/button';
import { Chip, type ChipColor } from '@/components/base/badges/chip';
import type { ResumeDocument } from '@/core/resumeSchema';
import {
  inferAudienceCoordinates,
  resolvePolicySync,
} from '@/methodology/policy/policyResolver';
import { evaluateHardGateReadiness } from '@/methodology/policy/resumeViewProjector';
import type {
  DomainFamilyId,
  HardGateCheck,
  HardGateReadinessReport,
  HardGateStatus,
  SubmissionTrackId,
} from '@/methodology/policy/types';
import { cx } from '@/utils/cx';

export interface HardGateReadinessCardProps {
  doc: ResumeDocument;
  uiLocale: 'zh-CN' | 'en-US';
  onLocateSection?: (section: string) => void;
  /** Optional explicit track override; defaults to audience coordinates inferred from the document. */
  submissionTrackOverride?: SubmissionTrackId;
  /** Show the inferred industry badge alongside the active submission track badge. */
  showAudienceBadge?: boolean;
  className?: string;
}

const HAN_TEXT = /\p{Script=Han}/u;

const TRACK_LABELS: Record<SubmissionTrackId, { zh: string; en: string }> = {
  'cn-ats-resume': { zh: '企业附件', en: 'Enterprise ATS' },
  'cn-platform-card': { zh: 'BOSS・猎聘卡片', en: 'BOSS / Liepin Card' },
  'cn-institutional': { zh: '体制报名表', en: 'Public / Institutional Form' },
  'academic-clinical-cv': { zh: '学术临床长 CV', en: 'Academic / Clinical CV' },
  'international-en': { zh: '海外英文', en: 'International English' },
};

const DOMAIN_LABELS: Record<DomainFamilyId, { zh: string; en: string }> = {
  general: { zh: '通用行业', en: 'General' },
  'software-ai': { zh: '软件与 AI', en: 'Software & AI' },
  'product-growth': { zh: '产品与增长', en: 'Product & Growth' },
  'finance-legal-consulting': { zh: '金融法务咨询', en: 'Finance, Legal & Consulting' },
  'hardware-manufacturing-eng': { zh: '制造与工程', en: 'Hardware & Engineering' },
  'healthcare-pharma': { zh: '医疗卫生', en: 'Healthcare & Pharma' },
  'academic-research': { zh: '学术科研', en: 'Academic & Research' },
  'public-sector-education': { zh: '体制国央企', en: 'Public Sector & Education' },
  'sales-service-retail': { zh: '销售与服务', en: 'Sales & Service' },
  'design-creative-media': { zh: '设计与创意', en: 'Design & Media' },
  'skilled-trades-frontline': { zh: '技工与一线', en: 'Skilled Trades' },
};

const STATUS_META: Record<
  HardGateStatus,
  {
    zhBadge: string;
    enBadge: string;
    zhSummary: string;
    enSummary: string;
    chipColor: ChipColor;
    icon: typeof RiShieldCheckLine;
    cardBorderClass: string;
    iconWrapClass: string;
  }
> = {
  ready: {
    zhBadge: '可投递 · 硬门槛已过',
    enBadge: 'Ready to apply · Hard gates passed',
    zhSummary: '当前轨道硬性资格门槛均已核对通过，可继续打磨表达与量化细节。',
    enSummary: 'All checked hard eligibility gates pass on this track; continue refining phrasing and metrics.',
    chipColor: 'lime',
    icon: RiCheckboxCircleLine,
    cardBorderClass: 'border-status-lime-text/30',
    iconWrapClass: 'bg-status-lime-background text-status-lime-text',
  },
  warning: {
    zhBadge: '需核验 · 存在待确认项',
    enBadge: 'Needs review · Items to confirm',
    zhSummary: '存在待补全或待核验的资格项，建议先核对再投递以免被机筛误拒。',
    enSummary: 'Some eligibility fields need verification or completion before submitting.',
    chipColor: 'orange',
    icon: RiAlertLine,
    cardBorderClass: 'border-status-orange-text/35',
    iconWrapClass: 'bg-status-orange-background text-status-orange-text',
  },
  blocked: {
    zhBadge: '暂不建议直接投递 · 存在硬门槛冲突',
    enBadge: 'Hold application · Hard-gate conflict',
    zhSummary: '检测到硬性资格或渠道合规冲突，建议先定位补齐或调整投递轨道。',
    enSummary: 'A blocking eligibility or channel compliance conflict was detected; resolve it before submitting.',
    chipColor: 'rose',
    icon: RiCloseCircleLine,
    cardBorderClass: 'border-border-error-default/65',
    iconWrapClass: 'bg-status-rose-background text-status-rose-text',
  },
};

const CHECK_KIND_META: Record<
  HardGateCheck['kind'],
  { zh: string; en: string; section: string }
> = {
  degree: { zh: '学历门槛', en: 'Degree', section: 'education' },
  major: { zh: '专业匹配', en: 'Major', section: 'education' },
  years: { zh: '有效全职年限', en: 'Full-time tenure', section: 'experience' },
  credential: { zh: '执业资格状态', en: 'Credentials', section: 'extension:credentials' },
  language: { zh: '语言门槛', en: 'Language', section: 'education' },
  'political-status': {
    zh: '政治面貌',
    en: 'Political status',
    section: 'extension:channel-dossier',
  },
  education: { zh: '教育四要素', en: 'Education fields', section: 'education' },
  internship: { zh: '实习/全职分列', en: 'Internship split', section: 'experience' },
  eeo: { zh: '渠道合规（EEO）', en: 'Channel compliance (EEO)', section: 'basics' },
  'representative-works': {
    zh: '代表性成果',
    en: 'Representative works',
    section: 'extension:publications',
  },
};

const CHECK_STATUS_ORDER: Record<HardGateStatus, number> = {
  blocked: 0,
  warning: 1,
  ready: 2,
};

const CHECK_STATUS_CHIP: Record<HardGateStatus, { color: ChipColor; zh: string; en: string }> = {
  ready: { color: 'lime', zh: '已过', en: 'Pass' },
  warning: { color: 'orange', zh: '待核验', en: 'Review' },
  blocked: { color: 'rose', zh: '冲突', en: 'Conflict' },
};

export function getTrackDisplayLabel(
  trackId: SubmissionTrackId,
  uiLocale: 'zh-CN' | 'en-US',
): string {
  const entry = TRACK_LABELS[trackId] ?? TRACK_LABELS['cn-ats-resume'];
  return uiLocale === 'en-US' ? entry.en : entry.zh;
}

export function getDomainDisplayLabel(
  domainId: DomainFamilyId,
  uiLocale: 'zh-CN' | 'en-US',
): string {
  const entry = DOMAIN_LABELS[domainId] ?? DOMAIN_LABELS.general;
  return uiLocale === 'en-US' ? entry.en : entry.zh;
}

function translateCredentialNameEn(raw: string): string {
  if (/规培|住院医师规范化培训/.test(raw)) return 'Residency Training Certificate';
  if (/执业医师|医师资格|医师执业/.test(raw)) return 'Medical Practitioner License';
  if (/护士执业|执业护士/.test(raw)) return 'Registered Nurse License';
  if (/执业药师/.test(raw)) return 'Licensed Pharmacist Certificate';
  if (/主任医师/.test(raw) && !/副主任医师/.test(raw)) return 'Chief Physician Title';
  if (/副主任医师/.test(raw)) return 'Associate Chief Physician Title';
  if (/主治医师/.test(raw)) return 'Attending Physician Title';
  if (/教师资格/.test(raw)) return 'Teaching Certificate';
  if (/注册会计师|\bCPA\b/i.test(raw)) return 'CPA License';
  if (/律师执业|法律职业资格|法考/.test(raw)) return 'Legal Practice License';
  if (/一级建造师/.test(raw)) return 'Class-1 Constructor License';
  if (/二级建造师/.test(raw)) return 'Class-2 Constructor License';
  if (/特种作业|电工证|焊工证|叉车证/.test(raw)) return 'Special Operations Permit';
  return 'Required license / qualification';
}

function formatRequirementLabel(check: HardGateCheck, isEn: boolean): string {
  if (!isEn) return check.requirement;
  const trimmed = check.requirement.trim();
  if (trimmed && !HAN_TEXT.test(trimmed)) return trimmed;

  const fixedMap: Record<string, string> = {
    教育经历四要素: '4 core education fields',
    实习与全职分列: 'Separate internships from full-time roles',
    '海外英文投递 EEO': 'International English EEO compliance',
    代表性成果与取得状态: 'Representative works & publication status',
    公告要求党员身份: 'Party membership required by posting',
  };
  if (fixedMap[trimmed]) return fixedMap[trimmed];

  if (check.kind === 'years') {
    const match = trimmed.match(/(\d+(?:\.\d+)?)/);
    return match ? `${match[1]}+ years full-time experience` : 'Full-time experience threshold';
  }
  if (check.kind === 'degree') {
    if (/博士/.test(trimmed)) return 'Doctoral degree required';
    if (/硕士|研究生/.test(trimmed)) return 'Master’s degree or above';
    if (/本科/.test(trimmed)) return 'Bachelor’s degree or above';
    if (/大专/.test(trimmed)) return 'Associate degree or above';
    return 'Degree requirement in posting';
  }
  if (check.kind === 'major') return 'Required academic major in posting';
  if (check.kind === 'credential') return translateCredentialNameEn(trimmed);
  if (check.kind === 'language') return 'Language proficiency requirement';
  if (check.kind === 'political-status') return 'Political status requirement';

  const fallback = CHECK_KIND_META[check.kind].en;
  return HAN_TEXT.test(fallback) ? 'Eligibility check' : fallback;
}

function formatCheckNote(
  check: HardGateCheck,
  report: HardGateReadinessReport,
  isEn: boolean,
): string {
  if (!isEn) return check.note;

  switch (check.kind) {
    case 'education':
      return check.status === 'ready'
        ? 'School, degree, major, and start/end dates are filled.'
        : 'Complete school, degree, major, and start/end dates.';
    case 'internship':
      return check.status === 'ready'
        ? 'Internships and full-time roles are cleanly separated by employment type.'
        : 'Split internships from full-time roles so tenure is counted accurately.';
    case 'eeo':
      return check.status === 'ready'
        ? 'No visible photo or common EEO-sensitive personal fields detected.'
        : 'Hide visible photo and remove age, marital, or political fields before English submission.';
    case 'representative-works':
      return check.status === 'ready'
        ? 'Representative works with verified acceptance/publication status are listed.'
        : 'Add accepted, published, granted, or awarded works; keep under-review manuscripts separate.';
    case 'political-status':
      if (check.status === 'ready') {
        return 'Political status satisfies the official posting requirement on this track.';
      }
      if (check.status === 'blocked') {
        return 'Recorded political status conflicts with the posting requirement.';
      }
      return 'Verify political status against the official posting requirement.';
    case 'years': {
      if (report.effectiveFullTimeMonths === null) {
        return 'Add complete start and end months for full-time roles.';
      }
      const suffix = check.note.includes('仍有未核实')
        ? ' Some full-time dates still need verification.'
        : '';
      return `Verified ${report.effectiveFullTimeMonths} months of full-time tenure (internships, part-time, freelance, and overlapping months excluded).${suffix}`;
    }
    case 'credential':
      if (check.note.includes('规培')) {
        return 'A residency training certificate cannot substitute for a medical practice license.';
      }
      if (check.status === 'ready') {
        return 'An active matching credential without expiration flags is recorded.';
      }
      if (check.status === 'blocked') {
        return 'Current record is not held, in progress, expired, or revoked.';
      }
      return 'Verify the official credential name, active status, and expiration date.';
    case 'degree':
      if (check.status === 'ready') {
        return check.note.includes('院校层级')
          ? 'Degree level and listed university tier match the posting requirement.'
          : 'Attained degree level meets the posting requirement.';
      }
      if (check.status === 'blocked') {
        return 'Attained degree level appears below the posting requirement.';
      }
      if (check.note.includes('全日制') || check.note.includes('985')) {
        return 'Degree level matches; verify full-time or university-tier conditions against the posting.';
      }
      return 'Verify degree level against the posting requirement.';
    case 'major':
      if (check.status === 'ready') {
        return 'Education major matches the posting requirement.';
      }
      if (check.status === 'blocked') {
        return 'Recorded major does not match the explicit major required by the posting.';
      }
      return 'Verify your major name against the posting’s approved discipline catalog.';
    case 'language':
      if (check.status === 'ready') {
        return 'Language requirement is covered in your résumé.';
      }
      if (check.status === 'blocked') {
        return 'Language requirement is not yet satisfied by current résumé records.';
      }
      return 'Verify language test score or certificate against the posting.';
  }
}

export const HardGateReadinessCard: React.FC<HardGateReadinessCardProps> = ({
  doc,
  uiLocale,
  onLocateSection,
  submissionTrackOverride,
  showAudienceBadge = false,
  className,
}) => {
  const isEn = uiLocale === 'en-US';

  const { audience, policy, report, sortedChecks } = useMemo(() => {
    const inferredAudience = inferAudienceCoordinates(doc);
    const preferredPageLimit =
      doc.targetProfile?.preferredPageLimit && doc.targetProfile.preferredPageLimit !== 'auto'
        ? doc.targetProfile.preferredPageLimit
        : doc.layout.preferredPageLimit;
    const resolvedPolicy = resolvePolicySync({
      domainFamily: inferredAudience.domainFamily,
      secondaryDomainFamily: inferredAudience.secondaryDomainFamily,
      careerStage: inferredAudience.careerStage,
      submissionTrack: submissionTrackOverride ?? inferredAudience.submissionTrack,
      states: inferredAudience.states,
      postingPolicy: doc.targetJd.trim() ? { jd: doc.targetJd } : undefined,
      userOverrides: {
        preferredPageLimit,
        showAvatar: doc.layout.showAvatar,
      },
    });
    const readinessReport = evaluateHardGateReadiness(doc, resolvedPolicy);
    const ordered = [...readinessReport.checks].sort(
      (a, b) => CHECK_STATUS_ORDER[a.status] - CHECK_STATUS_ORDER[b.status],
    );
    return {
      audience: inferredAudience,
      policy: resolvedPolicy,
      report: readinessReport,
      sortedChecks: ordered,
    };
  }, [doc, submissionTrackOverride]);

  const statusMeta = STATUS_META[report.status];
  const StatusIcon = statusMeta.icon;
  const trackLabel = getTrackDisplayLabel(policy.track.id, uiLocale);
  const domainLabel = getDomainDisplayLabel(audience.domainFamily, uiLocale);
  const secondaryDomainLabel = audience.secondaryDomainFamily
    ? getDomainDisplayLabel(audience.secondaryDomainFamily, uiLocale)
    : null;

  const blockedCount = sortedChecks.filter((c) => c.status === 'blocked').length;
  const warningCount = sortedChecks.filter((c) => c.status === 'warning').length;

  return (
    <section
      data-testid="hard-gate-readiness-card"
      data-status={report.status}
      data-track={policy.track.id}
      data-domain={audience.domainFamily}
      aria-label={isEn ? 'Hard-gate application readiness' : '硬门槛可投性体检'}
      className={cx(
        'rounded-2xl border bg-background-primary-default p-4 shadow-2xs',
        statusMeta.cardBorderClass,
        className,
      )}
    >
      {/* Header: Three-state readiness badge + active submission track & industry tags */}
      <div className="flex flex-wrap items-start justify-between gap-2.5 border-b border-separator-border pb-3">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <span
            className={cx(
              'mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl',
              statusMeta.iconWrapClass,
            )}
          >
            <StatusIcon className="size-4.5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-body-semibold text-text-primary">
                {isEn ? 'Hard-Gate Readiness' : '硬门槛可投性体检'}
              </h3>
              <Chip
                data-testid="hard-gate-status-badge"
                color={statusMeta.chipColor}
                variant="caption"
                className="gap-1"
              >
                <RiShieldCheckLine className="size-3" aria-hidden="true" />
                {isEn ? statusMeta.enBadge : statusMeta.zhBadge}
              </Chip>
            </div>
            <p className="text-caption-1-regular text-text-secondary">
              {isEn ? statusMeta.enSummary : statusMeta.zhSummary}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {showAudienceBadge || audience.domainFamily !== 'general' ? (
            <Chip
              data-testid="hard-gate-domain-badge"
              color="purple"
              variant="caption"
              className="gap-1"
            >
              <RiCompass3Line className="size-3" aria-hidden="true" />
              {isEn ? `Industry: ${domainLabel}` : `行业：${domainLabel}`}
              {secondaryDomainLabel ? ` · ${secondaryDomainLabel}` : ''}
            </Chip>
          ) : null}
          <Chip
            data-testid="hard-gate-track-badge"
            color="blue"
            variant="caption"
          >
            {isEn ? `Track: ${trackLabel}` : `生效轨道：${trackLabel}`}
          </Chip>
          <Chip color="soft" variant="caption">
            {isEn ? 'Free · Offline' : '免费 · 纯本地秒算'}
          </Chip>
        </div>
      </div>

      {/* Compact metric summary bar when checks exist */}
      {sortedChecks.length > 0 ? (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-caption-1-regular text-text-tertiary">
          <span className="tabular-nums">
            {isEn
              ? `${sortedChecks.length} check(s) · ${blockedCount} conflict(s) · ${warningCount} to verify`
              : `共核对 ${sortedChecks.length} 项硬门槛 · ${blockedCount} 项冲突 · ${warningCount} 项待核验`}
          </span>
          {report.effectiveFullTimeMonths !== null ? (
            <span className="font-mono text-caption-1-medium text-text-secondary tabular-nums">
              {isEn
                ? `Verified full-time: ${report.effectiveFullTimeMonths} mo`
                : `已核对有效全职：${report.effectiveFullTimeMonths} 个月`}
            </span>
          ) : null}
        </div>
      ) : null}

      {/* Per-check itemized list */}
      {sortedChecks.length > 0 ? (
        <ul className="mt-2.5 space-y-2">
          {sortedChecks.map((check, index) => {
            const kindMeta = CHECK_KIND_META[check.kind];
            const statusChip = CHECK_STATUS_CHIP[check.status];
            const requirementLabel = formatRequirementLabel(check, isEn);
            const noteText = formatCheckNote(check, report, isEn);
            const canLocate = Boolean(onLocateSection && check.status !== 'ready');

            return (
              <li
                key={`${check.kind}-${check.requirement}-${index}`}
                data-testid={`hard-gate-check-${check.kind}`}
                data-status={check.status}
                className={cx(
                  'flex flex-wrap items-start justify-between gap-2 rounded-xl border p-2.5',
                  check.status === 'blocked'
                    ? 'border-border-error-default/40 bg-status-rose-background/30'
                    : check.status === 'warning'
                      ? 'border-status-orange-text/25 bg-status-orange-background/25'
                      : 'border-separator-border bg-background-secondary-default/70',
                )}
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Chip color={statusChip.color} variant="caption">
                      {isEn ? statusChip.en : statusChip.zh}
                    </Chip>
                    <Chip color="soft" variant="caption">
                      {isEn ? kindMeta.en : kindMeta.zh}
                    </Chip>
                    <span className="text-body-2-medium text-text-primary">
                      {requirementLabel}
                    </span>
                  </div>
                  <p className="text-caption-1-regular text-text-secondary">
                    {noteText}
                  </p>
                </div>

                {canLocate ? (
                  <Button
                    variant="secondary"
                    size="xs"
                    trailingIcon={RiArrowRightUpLine}
                    onClick={() => onLocateSection?.(kindMeta.section)}
                    className="shrink-0"
                  >
                    {isEn ? 'Locate section' : '定位补全'}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="mt-3 rounded-xl border border-separator-border bg-background-secondary-default/70 px-3 py-2.5 text-caption-1-regular text-text-secondary">
          {isEn
            ? 'No hard-gate conflicts detected on this track. Paste a target job description to verify degree, tenure, or license requirements.'
            : '当前投递轨道未检出硬门槛冲突；如需核验学历、专业、年限或执业资格，请先补充目标岗位公告（JD）。'}
        </div>
      )}
    </section>
  );
};
