import React, { useState } from 'react';
import {
  RiArchiveLine,
  RiCheckLine,
  RiContractUpDownLine,
  RiEyeLine,
  RiEyeOffLine,
  RiFileSearchLine,
  RiFileTextLine,
  RiFileWord2Line,
  RiGitBranchLine,
  RiQuestionAnswerLine,
  RiRuler2Line,
  RiShieldCheckLine,
  RiShieldKeyholeLine,
  RiSparkling2Line,
  RiVipCrownLine,
} from '@remixicon/react';
import { Chip } from '@/components/base/badges/chip';
import { ProgressTrack } from '@/components/base/progress/progress';
import { type UiLocale } from '@/core/i18n';
import { cx } from '@/utils/cx';
import { type LandingCopy } from './landingCopy';

export interface BentoWorkflowSectionProps {
  locale: UiLocale;
  copy: LandingCopy;
}

interface RadarRoleItem {
  id: string;
  companyZh: string;
  companyEn: string;
  roleZh: string;
  roleEn: string;
  fit: number;
  recoveredZh: string[];
  recoveredEn: string[];
  evidenceZh: string;
  evidenceEn: string;
}

const RADAR_ROLES: ReadonlyArray<RadarRoleItem> = [
  {
    id: 'role-ai-fe',
    companyZh: '星河智能',
    companyEn: 'Nova AI',
    roleZh: '高级前端架构师',
    roleEn: 'Senior Frontend Architect',
    fit: 92,
    recoveredZh: ['Web Worker', 'Zod 校验', 'LCP 1.2s'],
    recoveredEn: ['Web Worker', 'Zod Schema', 'LCP 1.2s'],
    evidenceZh: '母版实证召回：增量虚拟化 + Web Worker 压降万字键入延迟至 42ms',
    evidenceEn: 'Master recall: incremental virtualization + Web Worker cut typing INP to 42ms',
  },
  {
    id: 'role-platform',
    companyZh: '云杉数据',
    companyEn: 'Spruce Cloud',
    roleZh: '设计系统 Tech Lead',
    roleEn: 'Design Systems Lead',
    fit: 86,
    recoveredZh: ['pnpm Monorepo', '46 无障碍组件', 'WCAG'],
    recoveredEn: ['pnpm Monorepo', '46 WCAG Primitives', 'Design Tokens'],
    evidenceZh: '母版实证召回：搭建 46 个无障碍组件覆盖 6 条产品线，交付提速 35%',
    evidenceEn: 'Master recall: shipped 46 WCAG primitives across 6 product lines (-35% cycle)',
  },
  {
    id: 'role-agent',
    companyZh: '极光工坊',
    companyEn: 'Aurora Labs',
    roleZh: 'AI 应用工程负责人',
    roleEn: 'AI App Engineering Lead',
    fit: 81,
    recoveredZh: ['SSE 流式修复', '99.6% 解析率', 'Vitest'],
    recoveredEn: ['SSE JSON Repair', '99.6% Parse Rate', 'Vitest'],
    evidenceZh: '母版实证召回：容错状态机解析器将结构化解析率由 83.4% 提至 99.6%',
    evidenceEn: 'Master recall: state-machine JSON parser lifted structured parse rate to 99.6%',
  },
];

const ATS_MINI_DIMENSIONS = [
  { key: 'ats', labelZh: 'ATS 结构', labelEn: 'ATS', score: 98 },
  { key: 'method', labelZh: 'XYZ 深度', labelEn: 'XYZ', score: 94 },
  { key: 'quant', labelZh: '量化密度', labelEn: 'Metrics', score: 96 },
  { key: 'verbs', labelZh: '动词力度', labelEn: 'Verbs', score: 95 },
  { key: 'layout', labelZh: 'A4 均衡', labelEn: 'A4 Fit', score: 96 },
  { key: 'jd', labelZh: 'JD 契合', labelEn: 'JD Fit', score: 91 },
] as const;

export const BentoWorkflowSection: React.FC<BentoWorkflowSectionProps> = ({ locale, copy }) => {
  const isEn = locale === 'en-US';
  const [selectedRoleId, setSelectedRoleId] = useState<string>(RADAR_ROLES[0].id);
  const [fittedOnePage, setFittedOnePage] = useState<boolean>(true);
  const [atsMode, setAtsMode] = useState<'human' | 'machine'>('machine');
  const [maskedPreview, setMaskedPreview] = useState<boolean>(false);

  const activeRole = RADAR_ROLES.find((item) => item.id === selectedRoleId) ?? RADAR_ROLES[0];

  return (
    <section
      id="experience"
      className="scroll-mt-20 mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24"
    >
      {/* Section Header */}
      <div className="max-w-2xl">
        <span className="inline-flex items-center gap-1.5 font-mono text-caption-1-semibold tracking-wider text-accent-600 uppercase">
          <span className="size-1.5 rounded-full bg-accent-600" aria-hidden="true" />
          {copy.bentoEyebrow}
        </span>
        <h2 className="mt-3 text-title-1-semibold tracking-tight text-text-primary [text-wrap:balance] sm:text-display-4-semibold">
          {copy.bentoTitle}
        </h2>
        <p className="mt-3 text-body-regular leading-relaxed text-text-secondary sm:text-headline-regular">
          {copy.bentoSubtitle}
        </p>
      </div>

      {/* Asymmetric 12-Column Bento Theater (7+5 / 5+7 inspired by 21st.dev bento-grid-features) */}
      <div className="mt-10 grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Card 1 (7 cols): One Master × Multi-JD Win-Rate Radar */}
        <article className="flex flex-col overflow-hidden rounded-3xl border border-border-button-default bg-background-primary-default shadow-card lg:col-span-7">
          {/* Interactive Visual Stage */}
          <div className="flex flex-1 flex-col justify-between gap-3.5 border-b border-separator-border bg-background-secondary-default/75 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-lg bg-status-blue-background text-status-blue-text">
                  <RiGitBranchLine className="size-4" aria-hidden="true" />
                </span>
                <span className="text-body-2-semibold text-text-primary">
                  {isEn ? 'Master Library → 3 Target JDs' : '母版全量履历 → 3 个目标 JD 胜率排行'}
                </span>
              </div>
              <Chip color="lime" variant="caption">
                {copy.bentoMasterBadge}
              </Chip>
            </div>

            <div className="space-y-2" role="listbox" aria-label={copy.bentoMasterTitle}>
              {RADAR_ROLES.map((item, idx) => {
                const selected = item.id === activeRole.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => setSelectedRoleId(item.id)}
                    className={cx(
                      'flex w-full cursor-pointer flex-col gap-1.5 rounded-2xl border p-3 text-start transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                      selected
                        ? 'border-accent-500 bg-background-primary-default shadow-xs'
                        : 'border-separator-border bg-background-primary-default/65 hover:border-border-button-hover hover:bg-background-primary-default',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        {idx === 0 ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-status-orange-background px-1.5 py-0.5 text-caption-2-semibold text-status-orange-text">
                            <RiVipCrownLine className="size-3" aria-hidden="true" />
                            #1
                          </span>
                        ) : (
                          <span className="inline-flex shrink-0 items-center rounded-md bg-background-tertiary-default px-1.5 py-0.5 font-mono text-caption-2-semibold text-text-secondary tabular-nums">
                            #{idx + 1}
                          </span>
                        )}
                        <span className="truncate text-body-2-semibold text-text-primary">
                          {isEn ? item.companyEn : item.companyZh} ·{' '}
                          {isEn ? item.roleEn : item.roleZh}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono text-body-2-semibold text-accent-600 tabular-nums">
                        {item.fit}%
                      </span>
                    </div>
                    <ProgressTrack
                      percentage={item.fit}
                      size="sm"
                      className={idx === 0 ? 'text-accent-600' : 'text-chart-1-active'}
                    />
                  </button>
                );
              })}
            </div>

            {/* Live Grounded Evidence Recall Footer inside Visual Stage */}
            <div className="rounded-2xl border border-separator-border bg-background-primary-default p-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-caption-2-semibold text-text-secondary">
                  {isEn ? 'Recovered from master:' : '母版零编造召回：'}
                </span>
                {(isEn ? activeRole.recoveredEn : activeRole.recoveredZh).map((kw) => (
                  <Chip key={kw} color="blue" variant="caption" className="py-0.5">
                    + {kw}
                  </Chip>
                ))}
              </div>
              <p className="mt-1.5 text-caption-1-regular text-text-secondary">
                {isEn ? activeRole.evidenceEn : activeRole.evidenceZh}
              </p>
            </div>
          </div>

          {/* Card Footer Copy */}
          <div className="p-6">
            <h3 className="text-title-3-semibold text-text-primary">{copy.bentoMasterTitle}</h3>
            <p className="mt-2 text-body-2-regular leading-relaxed text-text-secondary">
              {copy.bentoMasterDesc}
            </p>
          </div>
        </article>

        {/* Card 2 (5 cols): 297mm True Physical Pagination × One-Click Fit to 1 Page */}
        <article className="flex flex-col overflow-hidden rounded-3xl border border-border-button-default bg-background-primary-default shadow-card lg:col-span-5">
          <div className="flex flex-1 flex-col justify-between gap-4 border-b border-separator-border bg-background-secondary-default/75 p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <Chip color="blue" variant="caption" className="gap-1">
                <RiRuler2Line className="size-3" aria-hidden="true" />
                {copy.bentoPaginationBadge}
              </Chip>

              <button
                type="button"
                aria-pressed={fittedOnePage}
                onClick={() => setFittedOnePage((prev) => !prev)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-border-button-default bg-background-primary-default px-2.5 py-1 text-caption-1-semibold text-accent-600 shadow-2xs transition-colors hover:border-accent-500 outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
              >
                <RiContractUpDownLine className="size-3.5" aria-hidden="true" />
                <span>
                  {fittedOnePage
                    ? isEn
                      ? 'Preview overflow'
                      : '查看溢出态'
                    : isEn
                      ? 'Fit to 1 page'
                      : '一键压至 1 页'}
                </span>
              </button>
            </div>

            {/* Interactive A4 297mm Physical Ruler Mockup */}
            <div className="relative rounded-2xl border border-border-button-default bg-background-primary-default p-4 shadow-xs">
              <div className="flex items-center justify-between gap-2 text-caption-2-medium">
                <span className="font-mono text-text-secondary tabular-nums">ISO A4 · 210×297mm</span>
                <Chip color={fittedOnePage ? 'lime' : 'orange'} variant="caption" className="py-0.5 tabular-nums">
                  {fittedOnePage
                    ? isEn
                      ? '94% · 1.0 Page'
                      : '94% · 完美 1 页'
                    : isEn
                      ? '112% · +28mm overflow'
                      : '112% · 第 2 页溢出 28mm'}
                </Chip>
              </div>

              {/* Miniature paper blocks converging inside 297mm boundary */}
              <div className="mt-3 space-y-2">
                <div className="h-3 w-2/5 rounded-sm bg-text-primary/80" />
                <div className="h-1.5 w-3/4 rounded-full bg-background-tertiary-default" />
                <div className="mt-3 space-y-1.5 rounded-xl border border-separator-border bg-background-secondary-default/70 p-2.5">
                  <div className="h-2 w-1/3 rounded-sm bg-accent-600/70" />
                  <div className="h-1.5 w-full rounded-full bg-background-tertiary-default" />
                  <div className="h-1.5 w-11/12 rounded-full bg-background-tertiary-default" />
                </div>
                <div className="space-y-1.5 rounded-xl border border-separator-border bg-background-secondary-default/70 p-2.5">
                  <div className="h-2 w-2/5 rounded-sm bg-accent-600/70" />
                  <div className="h-1.5 w-10/12 rounded-full bg-background-tertiary-default" />
                </div>
              </div>

              {/* 297mm Cutline Marker */}
              <div className="mt-3 flex items-center gap-2">
                <span className="h-px flex-1 border-t border-dashed border-accent-500" />
                <span className="font-mono text-caption-2-semibold text-accent-600 tabular-nums">
                  297mm
                </span>
                <span className="h-px flex-1 border-t border-dashed border-accent-500" />
              </div>

              {/* Overflow tail collapses cleanly when fittedOnePage is active */}
              <div
                className={cx(
                  'mt-2 overflow-hidden rounded-xl border px-2.5 transition-all duration-300 motion-reduce:transition-none',
                  fittedOnePage
                    ? 'max-h-10 border-status-lime-text/25 bg-status-lime-background/45 py-1.5'
                    : 'max-h-16 border-status-orange-text/30 bg-status-orange-background/50 py-2',
                )}
              >
                <div className="flex items-center justify-between gap-2 text-caption-2-medium">
                  <span className={fittedOnePage ? 'text-status-lime-text' : 'text-status-orange-text'}>
                    {fittedOnePage
                      ? isEn
                        ? 'Zero orphan headings · Balanced bottom margin'
                        : '无孤行断页 · 底部留白均衡收口'
                      : isEn
                        ? 'Page 2 stray tail: 2 lines of Education pushed over'
                        : '第 2 页孤尾：教育背景最后 2 行被顶出'}
                  </span>
                  {fittedOnePage ? (
                    <RiCheckLine className="size-3.5 shrink-0 text-status-lime-text" aria-hidden="true" />
                  ) : null}
                </div>
              </div>
            </div>
          </div>

          <div className="p-6">
            <h3 className="text-title-3-semibold text-text-primary">{copy.bentoPaginationTitle}</h3>
            <p className="mt-2 text-body-2-regular leading-relaxed text-text-secondary">
              {copy.bentoPaginationDesc}
            </p>
          </div>
        </article>

        {/* Card 3 (5 cols): Deterministic 6D ATS × Human/Machine X-Ray */}
        <article className="flex flex-col overflow-hidden rounded-3xl border border-border-button-default bg-background-primary-default shadow-card lg:col-span-5">
          <div className="flex flex-1 flex-col justify-between gap-4 border-b border-separator-border bg-background-secondary-default/75 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Chip color="purple" variant="caption" className="gap-1">
                <RiFileSearchLine className="size-3" aria-hidden="true" />
                {copy.bentoAtsBadge}
              </Chip>

              {/* Human vs ATS Machine X-Ray Mini Toggle */}
              <div
                role="group"
                aria-label={isEn ? 'Preview perspective' : '切换透视视角'}
                className="inline-flex rounded-xl border border-separator-border bg-segmented-control-background p-0.5"
              >
                <button
                  type="button"
                  aria-pressed={atsMode === 'human'}
                  onClick={() => setAtsMode('human')}
                  className={cx(
                    'cursor-pointer rounded-lg px-2 py-0.5 text-caption-2-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                    atsMode === 'human'
                      ? 'bg-segmented-control-selected-background text-text-primary shadow-2xs'
                      : 'text-text-secondary hover:text-text-primary',
                  )}
                >
                  {isEn ? 'Human' : '人眼'}
                </button>
                <button
                  type="button"
                  aria-pressed={atsMode === 'machine'}
                  onClick={() => setAtsMode('machine')}
                  className={cx(
                    'cursor-pointer rounded-lg px-2 py-0.5 text-caption-2-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                    atsMode === 'machine'
                      ? 'bg-segmented-control-selected-background text-text-primary shadow-2xs'
                      : 'text-text-secondary hover:text-text-primary',
                  )}
                >
                  {isEn ? 'ATS X-Ray' : '机器透视'}
                </button>
              </div>
            </div>

            {/* Perspective Inspection Box */}
            <div className="rounded-2xl border border-border-button-default bg-background-primary-default p-3.5 shadow-xs">
              {atsMode === 'machine' ? (
                <div className="space-y-2 font-mono text-caption-2-regular">
                  <div className="flex items-center justify-between border-b border-separator-border pb-1.5">
                    <span className="text-accent-600">[PDF CMap Check]</span>
                    <span className="inline-flex items-center gap-1 text-status-lime-text">
                      <RiShieldCheckLine className="size-3" aria-hidden="true" />
                      {isEn ? '100% Extractable' : '字符映射完好 · 0 乱码'}
                    </span>
                  </div>
                  <p className="text-text-primary">
                    {isEn
                      ? '> SECTION: EXPERIENCE · Linear reading order OK'
                      : '> SECTION: 工作经历 · 单栏线性抽取无串栏'}
                  </p>
                  <p className="text-text-secondary">
                    {isEn
                      ? '> KEYWORDS: TypeScript, React 19, Zod, LCP 1.2s'
                      : '> 命中实证词: TypeScript · React 19 · Zod · LCP 1.2s'}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between border-b border-separator-border pb-1.5">
                    <span className="text-caption-1-semibold text-text-primary">
                      {isEn ? '6-Second Recruiter Scan' : 'HR 首屏 6 秒视觉动线'}
                    </span>
                    <Chip color="lime" variant="caption" className="py-0.5">
                      {isEn ? 'Grade S' : 'S 级成稿'}
                    </Chip>
                  </div>
                  <p className="text-caption-1-regular text-text-secondary">
                    {isEn
                      ? 'Metrics highlighted inline; clear F-pattern hierarchy across role titles and outcomes.'
                      : '量化指标自动锚点高亮，职级头衔、时间轴与核心战功构成清晰 F 型扫读层级。'}
                  </p>
                </div>
              )}

              {/* 6-Dimension Compact Score Grid */}
              <div className="mt-3 grid grid-cols-3 gap-1.5 border-t border-separator-border pt-3">
                {ATS_MINI_DIMENSIONS.map((dim) => (
                  <div
                    key={dim.key}
                    className="flex items-center justify-between rounded-lg bg-background-secondary-default px-2 py-1"
                  >
                    <span className="truncate text-caption-2-regular text-text-secondary">
                      {isEn ? dim.labelEn : dim.labelZh}
                    </span>
                    <span className="font-mono text-caption-2-semibold text-text-primary tabular-nums">
                      {dim.score}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="p-6">
            <h3 className="text-title-3-semibold text-text-primary">{copy.bentoAtsTitle}</h3>
            <p className="mt-2 text-body-2-regular leading-relaxed text-text-secondary">
              {copy.bentoAtsDesc}
            </p>
          </div>
        </article>

        {/* Card 4 (7 cols): Zero-Key Job Delivery Pack × Privacy Redaction */}
        <article className="flex flex-col overflow-hidden rounded-3xl border border-border-button-default bg-background-primary-default shadow-card lg:col-span-7">
          <div className="flex flex-1 flex-col justify-between gap-4 border-b border-separator-border bg-background-secondary-default/75 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-lg bg-status-lime-background text-status-lime-text">
                  <RiArchiveLine className="size-4" aria-hidden="true" />
                </span>
                <span className="text-body-2-semibold text-text-primary">
                  {isEn ? 'Role Delivery Bundle (.zip)' : '一岗一投递包（零 Key 本地生成）'}
                </span>
              </div>

              {/* Interactive Privacy Redaction Switch */}
              <button
                type="button"
                aria-pressed={maskedPreview}
                onClick={() => setMaskedPreview((prev) => !prev)}
                className={cx(
                  'inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-1 text-caption-1-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                  maskedPreview
                    ? 'border-accent-500 bg-status-blue-background/70 text-status-blue-text'
                    : 'border-border-button-default bg-background-primary-default text-text-secondary hover:text-text-primary',
                )}
              >
                {maskedPreview ? (
                  <RiEyeOffLine className="size-3.5" aria-hidden="true" />
                ) : (
                  <RiEyeLine className="size-3.5" aria-hidden="true" />
                )}
                <span>
                  {maskedPreview
                    ? isEn
                      ? 'Privacy Mask ON'
                      : '在职脱敏已开启'
                    : isEn
                      ? 'Toggle Privacy Mask'
                      : '试看一键脱敏'}
                </span>
              </button>
            </div>

            {/* 4-File Bundle Grid */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {[
                {
                  icon: RiFileWord2Line,
                  title: isEn ? 'Tailored Résumé (.docx)' : '定制原生 Word (.docx)',
                  meta: maskedPreview
                    ? isEn
                      ? 'Lin ** · Company A · Redacted'
                      : '林** · 某科技企业 A · 全文脱敏'
                    : isEn
                      ? 'Zhiyuan Lin · CloudMatrix AI'
                      : '林知远 · 云矩智能科技 · 无水印',
                },
                {
                  icon: RiFileTextLine,
                  title: isEn ? 'Grounded Cover Letter' : '零编造求职信草稿',
                  meta: isEn
                    ? 'Anchored only to verified bullets'
                    : '严格引用已核实履历，零幻觉',
                },
                {
                  icon: RiQuestionAnswerLine,
                  title: isEn ? 'Interview Prep Prompts' : '高频面试追问提纲',
                  meta: isEn
                    ? 'Targeted around your edited metrics'
                    : '围绕本次改写要点生成 STAR 追问',
                },
                {
                  icon: RiSparkling2Line,
                  title: isEn ? 'Word-Level Change Receipt' : '逐字变更审计回执',
                  meta: isEn
                    ? 'Before/After diff + Risk Guard log'
                    : '保留红删绿增记录 + 0 虚构核验单',
                },
              ].map((file) => {
                const Icon = file.icon;
                return (
                  <div
                    key={file.title}
                    className="flex items-start gap-2.5 rounded-2xl border border-separator-border bg-background-primary-default p-3 shadow-2xs"
                  >
                    <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-background-secondary-default text-accent-600">
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-body-2-semibold text-text-primary">
                        {file.title}
                      </div>
                      <p className="mt-0.5 truncate text-caption-2-regular text-text-secondary">
                        {file.meta}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Live Redaction Identity Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-separator-border bg-background-primary-default px-3.5 py-2.5 text-caption-1-medium">
              <div className="flex items-center gap-2 text-text-secondary">
                <RiShieldKeyholeLine className="size-4 shrink-0 text-status-lime-text" aria-hidden="true" />
                <span className="font-mono text-caption-2-medium text-text-primary">
                  {maskedPreview
                    ? isEn
                      ? 'Lin ** · 138-****-8000 · [email masked] · Tech Co. A'
                      : '林** · 138-****-8000 · [邮箱已脱敏] · 某科技企业 A'
                    : isEn
                      ? 'Zhiyuan Lin · 138-0013-8000 · zhiyuan.lin@example.com'
                      : '林知远 · 138-0013-8000 · zhiyuan.lin@example.com'}
                </span>
              </div>
              <Chip color={maskedPreview ? 'blue' : 'soft'} variant="caption" className="py-0.5">
                {maskedPreview
                  ? isEn
                    ? 'Safe for stealth job search'
                    : '在职看机会安全投递'
                  : copy.bentoPackBadge}
              </Chip>
            </div>
          </div>

          <div className="p-6">
            <h3 className="text-title-3-semibold text-text-primary">{copy.bentoPackTitle}</h3>
            <p className="mt-2 text-body-2-regular leading-relaxed text-text-secondary">
              {copy.bentoPackDesc}
            </p>
          </div>
        </article>
      </div>
    </section>
  );
};
