import React, { useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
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
  RiMagicLine,
  RiQuestionAnswerLine,
  RiRuler2Line,
  RiShieldCheckLine,
  RiShieldKeyholeLine,
  RiSparkling2Line,
  RiVipCrownLine,
} from '@remixicon/react';
import { Chip } from '@/components/base/badges/chip';
import { StatusDot } from '@/components/base/badges/status-dot';
import { type UiLocale } from '@/core/i18n';
import { cx } from '@/utils/cx';
import { type LandingCopy } from './landingCopy';
import {
  EDITORIAL_EASE_OUT,
  EDITORIAL_SPRING_PILL,
  EditorialReveal,
  EditorialSectionHeader,
  RegistrationCross,
} from './primitives/EditorialPrimitives';
import { SpotlightSurface } from './primitives/SpotlightSurface';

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
  mustHavesZh: string[];
  mustHavesEn: string[];
  bonusZh: string[];
  bonusEn: string[];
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
    mustHavesZh: ['TypeScript / React 19', 'Web Worker', 'LCP 1.2s'],
    mustHavesEn: ['TypeScript / React 19', 'Web Worker', 'LCP 1.2s'],
    bonusZh: ['Zod 校验', '多模型流式'],
    bonusEn: ['Zod Schema', 'LLM Streaming'],
    evidenceZh: '母版实证召回：增量虚拟化 + Web Worker 压降万字键入延迟至 42ms，崩溃率降 92%',
    evidenceEn: 'Master recall: incremental virtualization + Web Worker cut typing INP to 42ms (-92% crashes)',
  },
  {
    id: 'role-platform',
    companyZh: '云杉数据',
    companyEn: 'Spruce Cloud',
    roleZh: '设计系统 Tech Lead',
    roleEn: 'Design Systems Lead',
    fit: 86,
    mustHavesZh: ['pnpm Monorepo', '46 无障碍组件', 'WCAG'],
    mustHavesEn: ['pnpm Monorepo', '46 WCAG Primitives', 'Design Tokens'],
    bonusZh: ['6 条产品线', '交付提速 35%'],
    bonusEn: ['6 Product Lines', '-35% Cycle'],
    evidenceZh: '母版实证召回：协作搭建 46 个 WCAG 基础组件覆盖 6 条产品线，新页面交付缩短 35%',
    evidenceEn: 'Master recall: co-built 46 WCAG primitives across 6 product lines (-35% delivery cycle)',
  },
  {
    id: 'role-agent',
    companyZh: '极光工坊',
    companyEn: 'Aurora Labs',
    roleZh: 'AI 应用工程负责人',
    roleEn: 'AI App Engineering Lead',
    fit: 81,
    mustHavesZh: ['SSE 流式修复', '99.6% 解析率', 'Vitest'],
    mustHavesEn: ['SSE JSON Repair', '99.6% Parse Rate', 'Vitest'],
    bonusZh: ['Playwright', '10 分钟接入'],
    bonusEn: ['Playwright', '10-Min SDK'],
    evidenceZh: '母版实证召回：容错状态机解析器将大模型结构化解析成功率从 83.4% 提至 99.6%',
    evidenceEn: 'Master recall: state-machine JSON parser raised structured parse success from 83.4% to 99.6%',
  },
];

type RecastStyleKey = 'xyz' | 'car' | 'concise';

interface RecastStylePreset {
  key: RecastStyleKey;
  labelZh: string;
  labelEn: string;
  tagZh: string;
  tagEn: string;
  resultZh: string;
  resultEn: string;
  rationaleZh: string;
  rationaleEn: string;
}

const RECAST_STYLES: ReadonlyArray<RecastStylePreset> = [
  {
    key: 'xyz',
    labelZh: '结果冲击 XYZ',
    labelEn: 'Impact XYZ',
    tagZh: '结果前置 · 高管/大厂偏好',
    tagEn: 'Outcome-first · Big Tech',
    resultZh:
      '将供应链经营看板首屏 LCP 从 3.4s 压降至 1.2s、周留存提升 14.5%，通过路由级代码分割、请求瀑布流预取与静态资源预压缩实现。',
    resultEn:
      'Cut supply-chain dashboard LCP from 3.4s to 1.2s and lifted weekly retention by 14.5% via route-level splitting, waterfall prefetching, and asset precompression.',
    rationaleZh: '保留原数字 3.4s / 1.2s / 14.5%，将业务战果置顶首行',
    rationaleEn: 'Preserves exact 3.4s / 1.2s / 14.5% metrics with outcome leading line 1',
  },
  {
    key: 'car',
    labelZh: '方法过程 CAR',
    labelEn: 'Action CAR',
    tagZh: '工程链路 · 技术面深挖',
    tagEn: 'Engineering path · Tech deep-dive',
    resultZh:
      '针对供应链经营看板首屏加载缓慢瓶颈，重构路由级代码分割、请求瀑布流预取与静态资源预压缩链路，最终使 LCP 由 3.4s 降至 1.2s（周留存 +14.5%）。',
    resultEn:
      'Resolved slow supply-chain dashboard startup by refactoring route splitting, request prefetching, and asset precompression—bringing LCP from 3.4s to 1.2s (+14.5% retention).',
    rationaleZh: '按「瓶颈 → 方案 → 验收」三段排布，便于面试官顺线追问',
    rationaleEn: 'Structured as Challenge → Action → Result for clean technical follow-ups',
  },
  {
    key: 'concise',
    labelZh: '极简一页',
    labelEn: 'Concise 1-Page',
    tagZh: '紧凑省行 · 1 行高密成句',
    tagEn: 'Dense 1-line · Space saver',
    resultZh:
      '重构路由分割、请求预取与资源预压缩，供应链看板 LCP 3.4s→1.2s，周留存 +14.5%。',
    resultEn:
      'Refactored route splitting, prefetching & precompression: dashboard LCP 3.4s→1.2s, weekly retention +14.5%.',
    rationaleZh: '压缩 42% 冗余修饰词，省出 1 整行空间且零信息损失',
    rationaleEn: 'Trims 42% filler words to reclaim a full line with zero fact loss',
  },
];

const MINING_DIMENSIONS = [
  { key: 'scale', zh: '规模基线', en: 'Scale', sampleZh: '供应链看板', sampleEn: 'Dashboard' },
  { key: 'perf', zh: '性能跃升', en: 'Speed', sampleZh: '3.4s → 1.2s', sampleEn: '3.4s → 1.2s' },
  { key: 'biz', zh: '业务结果', en: 'Business', sampleZh: '留存 +14.5%', sampleEn: '+14.5% ret.' },
  { key: 'eff', zh: '零虚构锁', en: 'Fact Lock', sampleZh: '3 锚点对齐', sampleEn: '3 anchors' },
] as const;

type XrayTabKey = 'hr6s' | 'ats' | 'pack';

const XRAY_TABS: ReadonlyArray<{ key: XrayTabKey; zh: string; en: string }> = [
  { key: 'hr6s', zh: 'HR 6秒视线', en: '6s HR Scan' },
  { key: 'ats', zh: 'ATS CMap 透视', en: 'ATS CMap' },
  { key: 'pack', zh: '一岗投递包 ZIP', en: 'Delivery ZIP' },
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
  const prefersReduced = useReducedMotion();

  const [selectedRoleId, setSelectedRoleId] = useState<string>(RADAR_ROLES[0].id);
  const [recastStyle, setRecastStyle] = useState<RecastStyleKey>('xyz');
  const [fittedOnePage, setFittedOnePage] = useState<boolean>(true);
  const [xrayTab, setXrayTab] = useState<XrayTabKey>('hr6s');
  const [maskedPreview, setMaskedPreview] = useState<boolean>(false);

  const roleOptionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const xrayTabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const activeRole = RADAR_ROLES.find((item) => item.id === selectedRoleId) ?? RADAR_ROLES[0];
  const activeRecast = RECAST_STYLES.find((item) => item.key === recastStyle) ?? RECAST_STYLES[0];

  const handleRoleListboxKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const currentIndex = RADAR_ROLES.findIndex((item) => item.id === activeRole.id);
    const count = RADAR_ROLES.length;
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
    setSelectedRoleId(RADAR_ROLES[nextIndex].id);
    roleOptionRefs.current[nextIndex]?.focus();
  };

  const handleXrayTablistKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const currentIndex = XRAY_TABS.findIndex((tab) => tab.key === xrayTab);
    const count = XRAY_TABS.length;
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % count;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + count) % count;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = count - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    setXrayTab(XRAY_TABS[nextIndex].key);
    xrayTabRefs.current[nextIndex]?.focus();
  };

  return (
    <section
      id="experience"
      className="scroll-mt-20 mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-28"
    >
      <EditorialReveal>
        <EditorialSectionHeader
          indexLabel="01"
          eyebrow={copy.bentoEyebrow}
          title={copy.bentoTitle}
          subtitle={copy.bentoSubtitle}
        />
      </EditorialReveal>

      {/* Vercel / 21st Seamless 1px Architectural Bento Grid (12-col asymmetric: 7+5 / 5+7) */}
      <EditorialReveal delay={0.08} className="relative mt-12">
        <RegistrationCross className="absolute -start-[5.5px] -top-[5.5px] z-30 hidden sm:block" />
        <RegistrationCross className="absolute -end-[5.5px] -top-[5.5px] z-30 hidden sm:block" />
        <RegistrationCross className="absolute -start-[5.5px] -bottom-[5.5px] z-30 hidden sm:block" />
        <RegistrationCross className="absolute -end-[5.5px] -bottom-[5.5px] z-30 hidden sm:block" />

        <div className="grid grid-cols-1 gap-px overflow-hidden rounded-3xl border border-separator-border bg-separator-border shadow-md lg:grid-cols-12">
          {/* ENGINE 1 (7 cols): One Master × Hard-Gate JD Win-Rate Radar */}
          <SpotlightSurface
            as="article"
            className="flex flex-col justify-between bg-background-primary-default p-6 sm:p-7 lg:col-span-7"
          >
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-8 items-center justify-center rounded-xl border border-separator-border bg-background-secondary-default text-accent-600">
                    <RiGitBranchLine className="size-4" aria-hidden="true" />
                  </span>
                  <span className="font-mono text-caption-2-semibold text-text-tertiary uppercase">
                    01 · MASTER-TO-TAILORED
                  </span>
                </div>
                <Chip color="lime" variant="caption" className="rounded-full px-2.5">
                  {copy.bentoMasterBadge}
                </Chip>
              </div>

              <h3 className="mt-4 text-title-3-semibold text-text-primary">
                {copy.bentoMasterTitle}
              </h3>
              <p className="mt-1.5 text-body-2-regular text-text-secondary">
                {copy.bentoMasterDesc}
              </p>

              {/* Interactive Multi-JD Selector + Animated Win-Rate Bars */}
              <div
                className="mt-5 space-y-2"
                role="listbox"
                aria-label={copy.bentoMasterTitle}
                onKeyDown={handleRoleListboxKeyDown}
              >
                {RADAR_ROLES.map((item, idx) => {
                  const selected = item.id === activeRole.id;
                  return (
                    <button
                      key={item.id}
                      ref={(node) => {
                        roleOptionRefs.current[idx] = node;
                      }}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      tabIndex={selected ? 0 : -1}
                      onClick={() => setSelectedRoleId(item.id)}
                      className={cx(
                        'flex w-full cursor-pointer flex-col gap-2 rounded-2xl border p-3.5 text-start transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                        selected
                          ? 'border-accent-500 bg-background-secondary-default/80 shadow-2xs'
                          : 'border-separator-border bg-background-primary-default hover:border-border-button-hover hover:bg-background-secondary-default/45',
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
                        <span className="shrink-0 font-mono text-body-2-semibold text-status-blue-text tabular-nums">
                          {item.fit}%
                        </span>
                      </div>

                      {/* Compositor-friendly animated progress fill */}
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-background-tertiary-default">
                        <motion.div
                          initial={false}
                          animate={{ scaleX: item.fit / 100 }}
                          transition={
                            prefersReduced
                              ? { duration: 0 }
                              : { duration: 0.36, ease: EDITORIAL_EASE_OUT }
                          }
                          style={{ transformOrigin: 'left center' }}
                          className={cx(
                            'h-full w-full rounded-full',
                            selected ? 'bg-accent-600' : 'bg-chart-1-active/70',
                          )}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Stratified Hard-Gate vs Bonus + Master Evidence Proof Footer */}
            <div className="mt-4 rounded-2xl border border-separator-border bg-background-secondary-default/65 p-3.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-caption-2-semibold text-text-primary">
                  {isEn ? 'Must-Have Gates:' : '硬门槛命中：'}
                </span>
                {(isEn ? activeRole.mustHavesEn : activeRole.mustHavesZh).map((kw) => (
                  <Chip key={kw} color="blue" variant="caption" className="py-0.5">
                    ✓ {kw}
                  </Chip>
                ))}
                <span className="ms-1 text-caption-2-medium text-text-secondary">
                  {isEn ? 'Bonus:' : '加分项：'}
                </span>
                {(isEn ? activeRole.bonusEn : activeRole.bonusZh).map((kw) => (
                  <Chip key={kw} color="soft" variant="caption" className="py-0.5">
                    + {kw}
                  </Chip>
                ))}
              </div>
              <p className="mt-2 border-t border-separator-border pt-2 text-caption-1-regular text-text-secondary">
                {isEn ? activeRole.evidenceEn : activeRole.evidenceZh}
              </p>
            </div>
          </SpotlightSurface>

          {/* ENGINE 2 (5 cols): 4D Metric Mining × Zero-Key 3-Style Recast */}
          <SpotlightSurface
            as="article"
            className="flex flex-col justify-between bg-background-primary-default p-6 sm:p-7 lg:col-span-5"
          >
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-8 items-center justify-center rounded-xl border border-separator-border bg-background-secondary-default text-accent-600">
                    <RiMagicLine className="size-4" aria-hidden="true" />
                  </span>
                  <span className="font-mono text-caption-2-semibold text-text-tertiary uppercase">
                    02 · 4D MINING &amp; RECAST
                  </span>
                </div>
                <Chip color="blue" variant="caption" className="rounded-full px-2.5">
                  {copy.bentoMiningBadge}
                </Chip>
              </div>

              <h3 className="mt-4 text-title-3-semibold text-text-primary">
                {copy.bentoMiningTitle}
              </h3>
              <p className="mt-1.5 text-body-2-regular text-text-secondary">
                {copy.bentoMiningDesc}
              </p>

              {/* Original Weak Bullet Anchor */}
              <div className="mt-5 rounded-2xl border border-separator-border bg-background-secondary-default/70 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-caption-2-semibold text-text-tertiary uppercase">
                    {isEn ? 'BEFORE · RAW DRAFT' : '挖掘前 · 原始弱句'}
                  </span>
                  <span className="text-caption-2-medium text-status-orange-text">
                    {isEn ? 'Passive opening' : '弱动词起笔'}
                  </span>
                </div>
                <p className="mt-1 text-caption-1-regular text-text-secondary">
                  {isEn
                    ? 'Responsible for supply-chain dashboard loading optimization with route splitting & precompression, cutting LCP from 3.4s to 1.2s (+14.5% weekly retention).'
                    : '负责供应链经营看板首屏加载优化，改了路由分割、请求预取和资源预压缩，让首屏 LCP 从 3.4s 降到 1.2s，周留存提升 14.5%。'}
                </p>
              </div>

              {/* Interactive 3-Style Switcher with Motion layoutId Pill */}
              <div
                role="group"
                aria-label={isEn ? 'Zero-key rewrite styles' : '零 Key 三风格重铸切换'}
                data-testid="bento-recast-style-switcher"
                className="mt-3 grid grid-cols-3 gap-1 rounded-xl border border-separator-border bg-segmented-control-background p-1"
              >
                {RECAST_STYLES.map((style) => {
                  const selected = style.key === recastStyle;
                  return (
                    <button
                      key={style.key}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setRecastStyle(style.key)}
                      className={cx(
                        'relative inline-flex min-h-6 max-sm:min-h-8 cursor-pointer items-center justify-center rounded-lg px-2 py-1.5 text-caption-2-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                        selected
                          ? 'text-text-primary'
                          : 'text-text-secondary hover:text-text-primary',
                      )}
                    >
                      {selected ? (
                        <motion.span
                          layoutId={prefersReduced ? undefined : 'bento-recast-pill'}
                          transition={EDITORIAL_SPRING_PILL}
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 rounded-lg bg-segmented-control-selected-background shadow-2xs"
                        />
                      ) : null}
                      <span className="relative z-10 truncate">
                        {isEn ? style.labelEn : style.labelZh}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Recast Live Output */}
              <div className="mt-3 rounded-2xl border border-accent-500/35 bg-status-blue-background/30 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-caption-2-semibold text-status-blue-text">
                    {isEn ? activeRecast.tagEn : activeRecast.tagZh}
                  </span>
                  <span className="inline-flex items-center gap-1 text-caption-2-semibold text-status-lime-text">
                    <RiShieldCheckLine className="size-3.5" aria-hidden="true" />
                    {isEn ? '0 invented digits' : '0 新增虚构数字'}
                  </span>
                </div>
                <motion.p
                  key={activeRecast.key}
                  initial={prefersReduced ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.16, ease: EDITORIAL_EASE_OUT }}
                  data-testid="bento-recast-output"
                  className="mt-2 text-body-2-medium text-text-primary"
                >
                  {isEn ? activeRecast.resultEn : activeRecast.resultZh}
                </motion.p>
                <p className="mt-2 text-caption-2-regular text-text-secondary">
                  {isEn ? activeRecast.rationaleEn : activeRecast.rationaleZh}
                </p>
              </div>
            </div>

            {/* 4-Dimension Fact Anchor Strip */}
            <div className="mt-4 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {MINING_DIMENSIONS.map((dim) => (
                <div
                  key={dim.key}
                  className="rounded-xl border border-separator-border bg-background-secondary-default/65 px-2.5 py-2"
                >
                  <div className="text-caption-2-medium text-text-tertiary">
                    {isEn ? dim.en : dim.zh}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-caption-2-semibold text-text-primary tabular-nums">
                    {isEn ? dim.sampleEn : dim.sampleZh}
                  </div>
                </div>
              ))}
            </div>
          </SpotlightSurface>

          {/* ENGINE 3 (5 cols): 297mm Physical Pagination × Orphan Line Hunter */}
          <SpotlightSurface
            as="article"
            className="flex flex-col justify-between bg-background-primary-default p-6 sm:p-7 lg:col-span-5"
          >
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-8 items-center justify-center rounded-xl border border-separator-border bg-background-secondary-default text-accent-600">
                    <RiRuler2Line className="size-4" aria-hidden="true" />
                  </span>
                  <span className="font-mono text-caption-2-semibold text-text-tertiary uppercase">
                    03 · 297MM PREPRESS
                  </span>
                </div>

                <button
                  type="button"
                  aria-pressed={fittedOnePage}
                  data-testid="bento-pagination-toggle"
                  onClick={() => setFittedOnePage((prev) => !prev)}
                  className="inline-flex min-h-6 max-sm:min-h-8 cursor-pointer items-center gap-1.5 rounded-full border border-border-button-default bg-background-secondary-default px-3 py-1 text-caption-1-semibold text-status-blue-text transition-colors hover:border-accent-500 hover:bg-background-primary-default outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                >
                  <RiContractUpDownLine className="size-3.5" aria-hidden="true" />
                  <span>
                    {fittedOnePage
                      ? isEn
                        ? 'Show 112% overflow'
                        : '切回 112% 超页态'
                      : isEn
                        ? 'Fit cleanly to 94%'
                        : '一键脱水压至 94%'}
                  </span>
                </button>
              </div>

              <h3 className="mt-4 text-title-3-semibold text-text-primary">
                {copy.bentoPaginationTitle}
              </h3>
              <p className="mt-1.5 text-body-2-regular text-text-secondary">
                {copy.bentoPaginationDesc}
              </p>

              {/* Interactive A4 297mm Sheet + Orphan Line Counter */}
              <div className="editorial-dot-surface mt-5 rounded-2xl border border-separator-border p-4">
                <div className="rounded-xl border border-border-button-default bg-background-primary-default p-4 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-caption-2-semibold text-text-secondary tabular-nums">
                      ISO A4 · 210×297mm
                    </span>
                    <Chip
                      color={fittedOnePage ? 'lime' : 'orange'}
                      variant="caption"
                      className="rounded-full py-0.5 tabular-nums"
                    >
                      {fittedOnePage
                        ? isEn
                          ? '94% · 1.0 Page · 0 Orphans'
                          : '94% · 完美 1 页 · 0 孤行'
                        : isEn
                          ? '112% · 3 Orphans · +28mm'
                          : '112% · 含 3 处孤行 · +28mm'}
                    </Chip>
                  </div>

                  {/* Schematic A4 Type Lines */}
                  <div className="mt-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="h-2.5 w-2/5 rounded-sm bg-text-primary/85" />
                      <div className="h-1.5 w-1/4 rounded-full bg-background-tertiary-default" />
                    </div>

                    <div className="space-y-1.5 rounded-xl border border-separator-border bg-background-secondary-default/70 p-2.5">
                      <div className="flex items-center justify-between">
                        <div className="h-2 w-1/3 rounded-sm bg-accent-600/75" />
                        <span className="font-mono text-caption-2-medium text-text-tertiary tabular-nums">
                          {fittedOnePage
                            ? isEn
                              ? '−3 lines saved'
                              : '已省 3 行'
                            : isEn
                              ? '3 widow tails'
                              : '3 处孤尾'}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-background-tertiary-default" />
                      <div className="h-1.5 w-11/12 rounded-full bg-background-tertiary-default" />
                      {!fittedOnePage ? (
                        <div className="flex items-center gap-1.5">
                          <div className="h-1.5 w-10 rounded-full bg-status-orange-text/75" />
                          <span className="text-caption-2-medium text-status-orange-text">
                            {isEn ? 'orphan word' : '孤行尾词'}
                          </span>
                        </div>
                      ) : null}
                    </div>

                    <div className="space-y-1.5 rounded-xl border border-separator-border bg-background-secondary-default/70 p-2.5">
                      <div className="h-2 w-2/5 rounded-sm bg-accent-600/75" />
                      <div className="h-1.5 w-10/12 rounded-full bg-background-tertiary-default" />
                    </div>
                  </div>

                  {/* 297mm Physical Cutline */}
                  <div className="mt-3 flex items-center gap-2">
                    <span className="h-px flex-1 border-t border-dashed border-accent-500" />
                    <span className="font-mono text-caption-2-semibold text-status-blue-text tabular-nums">
                      297mm CUTLINE
                    </span>
                    <span className="h-px flex-1 border-t border-dashed border-accent-500" />
                  </div>

                  {/* Dynamic Overflow / Converged Status Strip */}
                  <div
                    className={cx(
                      'mt-2.5 flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-caption-2-medium transition-colors duration-200',
                      fittedOnePage
                        ? 'border-status-lime-text/25 bg-status-lime-background/45 text-status-lime-text'
                        : 'border-status-orange-text/30 bg-status-orange-background/50 text-status-orange-text',
                    )}
                  >
                    <span>
                      {fittedOnePage
                        ? isEn
                          ? 'Reclaimed 3 orphan lines · Balanced 14mm bottom margin'
                          : '脱水省出 3 处孤行 · 底部 14mm 呼吸留白均衡收口'
                        : isEn
                          ? 'Page 2 stray tail: 2 lines of Education pushed past 297mm'
                          : '第 2 页孤尾警告：教育背景末 2 行被顶出 297mm 边界'}
                    </span>
                    {fittedOnePage ? (
                      <RiCheckLine className="size-3.5 shrink-0" aria-hidden="true" />
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          </SpotlightSurface>

          {/* ENGINE 4 (7 cols): HR 6s Eye-Track × ATS CMap X-Ray × Zero-Key Delivery ZIP */}
          <SpotlightSurface
            as="article"
            className="flex flex-col justify-between bg-background-primary-default p-6 sm:p-7 lg:col-span-7"
          >
            <div className="flex flex-1 flex-col justify-between gap-4">
              <div className="flex flex-1 flex-col">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-8 items-center justify-center rounded-xl border border-separator-border bg-background-secondary-default text-accent-600">
                      <RiFileSearchLine className="size-4" aria-hidden="true" />
                    </span>
                    <span className="font-mono text-caption-2-semibold text-text-tertiary uppercase">
                      04 · DUAL X-RAY &amp; DELIVERY
                    </span>
                  </div>

                  {/* Real 3-Tab Switcher with Motion layoutId Slider */}
                  <div
                    role="tablist"
                    aria-label={copy.bentoXrayTitle}
                    onKeyDown={handleXrayTablistKeyDown}
                    className="inline-flex flex-wrap items-center gap-0.5 rounded-xl border border-separator-border bg-segmented-control-background p-1"
                  >
                    {XRAY_TABS.map((tab, idx) => {
                      const selected = xrayTab === tab.key;
                      return (
                        <button
                          key={tab.key}
                          ref={(node) => {
                            xrayTabRefs.current[idx] = node;
                          }}
                          id={`bento-xray-tab-${tab.key}`}
                          type="button"
                          role="tab"
                          aria-selected={selected}
                          aria-controls="bento-xray-panel"
                          tabIndex={selected ? 0 : -1}
                          onClick={() => setXrayTab(tab.key)}
                          className={cx(
                            'relative inline-flex min-h-6 max-sm:min-h-8 cursor-pointer items-center justify-center rounded-lg px-2.5 py-1 text-caption-2-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                            selected
                              ? 'text-text-primary'
                              : 'text-text-secondary hover:text-text-primary',
                          )}
                        >
                          {selected ? (
                            <motion.span
                              layoutId={prefersReduced ? undefined : 'bento-xray-pill'}
                              transition={EDITORIAL_SPRING_PILL}
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 rounded-lg bg-segmented-control-selected-background shadow-2xs"
                            />
                          ) : null}
                          <span className="relative z-10">{isEn ? tab.en : tab.zh}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <h3 className="mt-4 text-title-3-semibold text-text-primary">
                  {copy.bentoXrayTitle}
                </h3>
                <p className="mt-1.5 text-body-2-regular text-text-secondary">
                  {copy.bentoXrayDesc}
                </p>

                {/* Dynamic Interactive Tab Panel */}
                <div
                  id="bento-xray-panel"
                  role="tabpanel"
                  aria-labelledby={`bento-xray-tab-${xrayTab}`}
                  tabIndex={0}
                  className="mt-5 flex flex-1 flex-col justify-between rounded-2xl border border-separator-border bg-background-secondary-default/65 p-4 outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                >
                {xrayTab === 'hr6s' ? (
                  <motion.div
                    key="hr6s"
                    initial={prefersReduced ? false : { opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.18, ease: EDITORIAL_EASE_OUT }}
                    className="space-y-3"
                  >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <StatusDot color="green" />
                          <span className="text-body-2-semibold text-text-primary">
                            {isEn
                              ? 'F-Pattern 6-Second Recruiter Focus Zone'
                              : 'HR 首屏 6 秒 F 型黄金扫读热区'}
                          </span>
                        </div>
                        <Chip color="lime" variant="caption" className="rounded-full py-0.5">
                          {isEn ? 'Grade S · Clear hierarchy' : 'S 级成稿 · 首屏聚焦'}
                        </Chip>
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        {[
                          {
                            sec: '0–2s',
                            zh: '姓名 · 目标岗位 · 5 年核心资历',
                            en: 'Name · Role · 5-Yr Scope',
                          },
                          {
                            sec: '2–4s',
                            zh: '首屏 3 枚量化锚点（42ms / 1.2s / 92%）',
                            en: 'Top-fold metrics (42ms / 1.2s / 92%)',
                          },
                          {
                            sec: '4–6s',
                            zh: '强动词起笔 + 技术栈对齐 JD',
                            en: 'Action verbs + JD-matched stack',
                          },
                        ].map((zone) => (
                          <div
                            key={zone.sec}
                            className="rounded-xl border border-separator-border bg-background-primary-default p-3"
                          >
                            <span className="font-mono text-caption-2-semibold text-status-blue-text tabular-nums">
                              {zone.sec}
                            </span>
                            <p className="mt-1 text-caption-1-medium text-text-primary">
                              {isEn ? zone.en : zone.zh}
                            </p>
                          </div>
                        ))}
                      </div>

                      {/* 6-Dimension Compact Score Grid */}
                      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                        {ATS_MINI_DIMENSIONS.map((dim) => (
                          <div
                            key={dim.key}
                            className="flex flex-col rounded-xl border border-separator-border bg-background-primary-default px-2.5 py-2"
                          >
                            <span className="truncate text-caption-2-regular text-text-secondary">
                              {isEn ? dim.labelEn : dim.labelZh}
                            </span>
                            <span className="mt-0.5 font-mono text-body-2-semibold text-text-primary tabular-nums">
                              {dim.score}
                            </span>
                          </div>
                        ))}
                      </div>
                    </motion.div>
                  ) : null}

                  {xrayTab === 'ats' ? (
                    <motion.div
                      key="ats"
                      initial={prefersReduced ? false : { opacity: 0, y: 5 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, ease: EDITORIAL_EASE_OUT }}
                      className="space-y-3"
                    >
                      <div className="rounded-xl border border-border-button-default bg-background-primary-default p-3.5 font-mono text-caption-2-regular">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-separator-border pb-2">
                          <span className="text-status-blue-text">[PDF CMap &amp; Linear Stream Check]</span>
                          <span className="inline-flex items-center gap-1 text-status-lime-text">
                            <RiShieldCheckLine className="size-3.5" aria-hidden="true" />
                            {isEn ? '100% Extractable · 0 Garbled Glyphs' : '字符映射完好 · 0 乱码'}
                          </span>
                        </div>
                        <div className="mt-2.5 space-y-1.5 text-text-secondary">
                          <p className="text-text-primary">
                            {isEn
                              ? '> READING_ORDER: Single-pass semantic flow (0 column collision)'
                              : '> 抽取顺序: 语义线性阅读流（无双栏错行串栏）'}
                          </p>
                          <p>
                            {isEn
                              ? '> EXTRACTED_PROOF: TypeScript · React 19 · Zod · INP 280ms→42ms · LCP 3.4s→1.2s'
                              : '> 命中实证词: TypeScript · React 19 · Zod · INP 280ms→42ms · LCP 3.4s→1.2s'}
                          </p>
                          <p>
                            {isEn
                              ? '> VECTOR_EXPORT: Searchable PDF text layer + native OOXML .docx verified'
                              : '> 矢量验证: 可 Ctrl+F 检索 PDF 文本层 + 原生 OOXML .docx 通过'}
                          </p>
                        </div>
                      </div>
                    </motion.div>
                  ) : null}

                  {xrayTab === 'pack' ? (
                    <motion.div
                      key="pack"
                      initial={prefersReduced ? false : { opacity: 0, y: 5 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, ease: EDITORIAL_EASE_OUT }}
                      className="space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <RiArchiveLine className="size-4 text-accent-600" aria-hidden="true" />
                          <span className="text-body-2-semibold text-text-primary">
                            {isEn
                              ? 'Role Delivery Bundle (.zip · Offline)'
                              : '一岗一投递包 ZIP（零 Key 本地打包）'}
                          </span>
                        </div>
                        <button
                          type="button"
                          aria-pressed={maskedPreview}
                          onClick={() => setMaskedPreview((prev) => !prev)}
                          className={cx(
                            'inline-flex min-h-6 max-sm:min-h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-caption-2-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                            maskedPreview
                              ? 'border-accent-500 bg-status-blue-background/75 text-status-blue-text'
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
                                ? 'Stealth Mask ON'
                                : '在职脱敏已开启'
                              : isEn
                                ? 'Preview Stealth Mask'
                                : '试看在职一键脱敏'}
                          </span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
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
                              ? 'STAR probes on edited highlights'
                              : '围绕改写指标生成深度 STAR 追问',
                          },
                          {
                            icon: RiSparkling2Line,
                            title: isEn ? 'Word-Level Change Receipt' : '逐字变更审计回执',
                            meta: isEn
                              ? 'Before/After diff + Risk Guard log'
                              : '红删绿增对照 + 0 虚构核验记录',
                          },
                        ].map((file) => {
                          const Icon = file.icon;
                          return (
                            <div
                              key={file.title}
                              className="flex items-start gap-2.5 rounded-xl border border-separator-border bg-background-primary-default p-2.5"
                            >
                              <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-background-secondary-default text-accent-600">
                                <Icon className="size-4" aria-hidden="true" />
                              </span>
                              <div className="min-w-0">
                                <div className="truncate text-caption-1-semibold text-text-primary">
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

                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-separator-border bg-background-primary-default px-3 py-2 text-caption-2-medium">
                        <div className="flex min-w-0 items-center gap-2">
                          <RiShieldKeyholeLine
                            className="size-3.5 shrink-0 text-status-lime-text"
                            aria-hidden="true"
                          />
                          <span className="truncate font-mono text-text-primary">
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
                              ? 'Safe for stealth search'
                              : '在职看机会安全投递'
                            : copy.bentoXrayBadge}
                        </Chip>
                      </div>
                    </motion.div>
                  ) : null}
                </div>
              </div>

              {/* Bottom X-Ray & Local Delivery Status Footer (balances Card 04 height with Card 03) */}
              <div
                data-testid="bento-xray-status-footer"
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-separator-border bg-background-secondary-default/65 px-3.5 py-2.5 text-caption-1-regular text-text-secondary"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <RiShieldCheckLine
                    className="size-4 shrink-0 text-status-lime-text"
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    {xrayTab === 'hr6s'
                      ? isEn
                        ? '6s focus heatmap + 6-dimension audit run 100% deterministically in browser'
                        : 'HR 6 秒视线热区与 6 维确定性评分均纯本地即时生成，无需 AI 密钥'
                      : xrayTab === 'ats'
                        ? isEn
                          ? 'Real CMap linear stream check flags garbled glyphs before you apply'
                          : '导出前即刻核验 PDF CMap 编码与线性阅读流，杜绝招聘系统乱码串栏'
                        : isEn
                          ? 'Offline ZIP bundles .docx, diff receipt, cover letter & Q&A locally'
                          : '浏览器本地一键封装 .docx、变更回执、求职信与追问提纲，零云端留存'}
                  </span>
                </div>
                <Chip color="lime" variant="caption" className="shrink-0 rounded-full py-0.5">
                  {copy.bentoXrayBadge}
                </Chip>
              </div>
            </div>
          </SpotlightSurface>
        </div>
      </EditorialReveal>
    </section>
  );
};
