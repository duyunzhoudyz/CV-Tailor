import {
  normalizeBulletText,
  type ResumeDocument,
  type ResumeLocale,
  type RoleCategory,
  type TargetProfile,
  type VerifiedFact,
} from '../core/resumeSchema';
import {
  METRIC_PLACEHOLDER_REGEX,
  extractNumericClaims,
  resolveScopedVerifiedFacts,
  verifyEditedCandidate,
  type FactTargetScope,
} from './aiRiskGuard';
import { METRIC_REGEX } from './resumeAuditEngine';
import { computeReadableDiff, type DiffToken } from './resumeOptimizer';

export type QuantDimension = 'efficiency' | 'scale' | 'quality' | 'cost';

export type MetricCalcMode = 'before-after' | 'single-scale';

export type QuantMetricUnit =
  | 'ms'
  | 's'
  | '分钟'
  | '小时'
  | '天'
  | '%'
  | '万元'
  | '亿元'
  | '元'
  | '人'
  | '例'
  | '台'
  | '篇'
  | '课时'
  | '件'
  | '单'
  | '家'
  | 'mm'
  | 'MB'
  | 'KB'
  | '条产线'
  | '个模块'
  | '万用户'
  | 'QPS';

export interface MetricCalculationInput {
  dimension: QuantDimension;
  mode: MetricCalcMode;
  metricLabel: string;
  beforeValue?: number;
  afterValue?: number;
  singleValue?: number;
  unit: QuantMetricUnit;
  confidentialMask?: boolean;
  locale?: ResumeLocale;
  roleCategory?: RoleCategory;
}

export interface ComputedMetricOption {
  id: 'full-anchor' | 'multiplier' | 'percentage-points' | 'masked-ratio' | 'scale-anchor';
  label: string;
  metricPhrase: string;
  fusedBulletText: string;
  verifiedFactText: string;
}

export type LocalRewriteStyle = 'impact-xyz' | 'method-car' | 'concise-onepage';

export interface MultiStyleLocalCandidate {
  style: LocalRewriteStyle;
  label: string;
  rewrittenText: string;
  rationale: string;
  charDelta: number;
  diffTokens: DiffToken[];
  riskClean: boolean;
}

export interface QuantDimensionMeta {
  id: QuantDimension;
  label: string;
  labelEn: string;
  shortLabel: string;
  shortLabelEn: string;
  promptQuestion: string;
  promptQuestionEn: string;
  defaultMetricLabel: string;
  defaultMetricLabelEn: string;
  defaultMode: MetricCalcMode;
  defaultUnit: QuantMetricUnit;
  exampleHint: string;
  exampleHintEn: string;
}

export interface CampusProxyPreset {
  id: string;
  label: string;
  labelEn: string;
  dimension: QuantDimension;
  mode: MetricCalcMode;
  metricLabel: string;
  metricLabelEn: string;
  unit: QuantMetricUnit;
  domainTag?: 'tech' | 'business' | 'medical-research' | 'education-humanities' | 'engineering-mfg';
  roleCategories?: readonly RoleCategory[];
}

export type EvidenceSlotType = 'scale' | 'mechanism' | 'impact';

export interface EvidenceMicroCapsule {
  id: string;
  slot: EvidenceSlotType;
  label: string;
  promptPrefix: string;
  placeholder: string;
  suggestedDimension?: QuantDimension;
  suggestedMode?: MetricCalcMode;
}

export interface EvidenceSlotStatus {
  slot: EvidenceSlotType;
  label: string;
  present: boolean;
  reason: string;
  capsules: EvidenceMicroCapsule[];
}

export interface BulletEvidenceSlotDiagnosis {
  bulletText: string;
  locale: 'zh-CN' | 'en-US';
  allComplete: boolean;
  missingSlots: EvidenceSlotType[];
  slots: Record<EvidenceSlotType, EvidenceSlotStatus>;
  slotList: EvidenceSlotStatus[];
}

export interface ParsedBulletClauseSlots {
  cleanedOriginal: string;
  isEn: boolean;
  ownershipTier: 'collaborative' | 'sole' | 'lead' | 'neutral-weak' | 'action';
  ownershipLock: string;
  contextClauses: string[];
  actionClauses: string[];
  methodClauses: string[];
  outcomeClauses: string[];
  hasExistingMetric: boolean;
}

export const QUANT_DIMENSION_META: Record<QuantDimension, QuantDimensionMeta> = {
  efficiency: {
    id: 'efficiency',
    label: '效率与耗时',
    labelEn: 'Efficiency & Latency',
    shortLabel: '效率耗时',
    shortLabelEn: 'Latency',
    promptQuestion: '改造前耗时 / 响应周期 vs 改造后耗时 / 响应周期是多少？',
    promptQuestionEn: 'What was the latency or processing cycle before vs. after your change?',
    defaultMetricLabel: '核心处理耗时',
    defaultMetricLabelEn: 'processing latency',
    defaultMode: 'before-after',
    defaultUnit: '分钟',
    exampleHint: '如：人工对账耗时 120 分钟 → 15 分钟，或接口 P99 延迟 420ms → 38ms',
    exampleHintEn: 'e.g. reconciliation time 120 min -> 15 min, or P99 latency 420ms -> 38ms',
  },
  scale: {
    id: 'scale',
    label: '规模与覆盖',
    labelEn: 'Scale & Coverage',
    shortLabel: '规模覆盖',
    shortLabelEn: 'Scale',
    promptQuestion: '覆盖了多少条业务线 / 核心模块，或承载了多少用户 / 并发 QPS？',
    promptQuestionEn: 'How many product lines, core modules, users, or peak QPS did this cover?',
    defaultMetricLabel: '核心业务覆盖',
    defaultMetricLabelEn: 'service coverage',
    defaultMode: 'single-scale',
    defaultUnit: '个模块',
    exampleHint: '如：覆盖 6 条产线 / 46 个模块，或承载 12 万用户 / 1200 QPS',
    exampleHintEn: 'e.g. 6 product lines / 46 modules, or 120K users / 1200 QPS',
  },
  quality: {
    id: 'quality',
    label: '质量与稳定',
    labelEn: 'Quality & Reliability',
    shortLabel: '质量稳定',
    shortLabelEn: 'Quality',
    promptQuestion: '报错率 / 故障率由多少降到多少，或单测覆盖率 / 准确率达到多少？',
    promptQuestionEn: 'How did the error/incident rate drop, or what test coverage / accuracy was reached?',
    defaultMetricLabel: '一次通过率',
    defaultMetricLabelEn: 'pass rate',
    defaultMode: 'before-after',
    defaultUnit: '%',
    exampleHint: '如：结构化解析成功率 83% → 99%（自动区分 +pp 与相对 %）',
    exampleHintEn: 'e.g. parse success rate 83% -> 99% (distinguishes +pp vs. relative %)',
  },
  cost: {
    id: 'cost',
    label: '成本与资源',
    labelEn: 'Cost & Resources',
    shortLabel: '成本资源',
    shortLabelEn: 'Cost',
    promptQuestion: '经费开销、采购/资源消耗或人工工时由多少压降到多少？',
    promptQuestionEn: 'How much did budget spend, resource consumption, or manual hours drop?',
    defaultMetricLabel: '资源与工时成本',
    defaultMetricLabelEn: 'resource & effort cost',
    defaultMode: 'before-after',
    defaultUnit: '小时',
    exampleHint: '如：周度人工工时 12 小时 → 2 小时，或年度费用/预算 120 万元 → 85 万元',
    exampleHintEn: 'e.g. weekly manual effort 12h -> 2h, or annual spend $120K -> $85K',
  },
};

function isTechQuantRole(roleCategory?: RoleCategory): boolean {
  return (
    roleCategory === 'backend' ||
    roleCategory === 'frontend' ||
    roleCategory === 'ai-algorithm'
  );
}

/**
 * Returns role-aware dimension metadata so engineering roles retain infra/bundle examples
 * while non-tech roles receive general business/budget/effort defaults.
 */
export function getQuantDimensionMeta(
  dimension: QuantDimension,
  roleCategory?: RoleCategory
): QuantDimensionMeta {
  const base = QUANT_DIMENSION_META[dimension];
  if (dimension === 'cost') {
    if (isTechQuantRole(roleCategory)) {
      return {
        ...base,
        promptQuestion: '包体积 / 内存占用 / 机器资源或人工工时由多少压降到多少？',
        promptQuestionEn: 'How much did bundle size, memory footprint, infra spend, or manual hours drop?',
        defaultMetricLabel: '构建产物包体积',
        defaultMetricLabelEn: 'bundle footprint',
        defaultUnit: 'MB',
        exampleHint: '如：首屏包体积 4.8MB → 1.4MB，或周度人工工时 12 小时 → 2 小时',
        exampleHintEn: 'e.g. initial bundle 4.8MB -> 1.4MB, or weekly manual effort 12h -> 2h',
      };
    }
    if (
      roleCategory === 'general-function' ||
      roleCategory === 'operations' ||
      roleCategory === 'product' ||
      roleCategory === 'management'
    ) {
      return {
        ...base,
        promptQuestion: '年度经费、采购/税务成本或人工工时由多少压降到多少？',
        promptQuestionEn: 'How much did operating spend, procurement/tax cost, or manual effort drop?',
        defaultMetricLabel: '业务费用成本',
        defaultMetricLabelEn: 'operating cost',
        defaultUnit: '万元',
        exampleHint: '如：年度采购/税务成本 120 万元 → 85 万元，或月度人工工时 24 小时 → 6 小时',
        exampleHintEn: 'e.g. annual operating cost 120 -> 85 (10k CNY), or monthly effort 24h -> 6h',
      };
    }
  }
  return base;
}

export function getQuantDimensionMetaMap(
  roleCategory?: RoleCategory
): Record<QuantDimension, QuantDimensionMeta> {
  return {
    efficiency: getQuantDimensionMeta('efficiency', roleCategory),
    scale: getQuantDimensionMeta('scale', roleCategory),
    quality: getQuantDimensionMeta('quality', roleCategory),
    cost: getQuantDimensionMeta('cost', roleCategory),
  };
}

export const QUANT_UNIT_OPTIONS: ReadonlyArray<{
  value: QuantMetricUnit;
  label: string;
  enLabel: string;
}> = [
  { value: 'ms', label: 'ms（毫秒）', enLabel: 'ms' },
  { value: 's', label: 's（秒）', enLabel: 's' },
  { value: '分钟', label: '分钟', enLabel: 'min' },
  { value: '小时', label: '小时', enLabel: 'h' },
  { value: '天', label: '天', enLabel: 'days' },
  { value: '%', label: '%（百分点防呆）', enLabel: '% (pp-safe)' },
  { value: '万元', label: '万元', enLabel: '10k CNY' },
  { value: '亿元', label: '亿元', enLabel: '100M CNY' },
  { value: '元', label: '元', enLabel: 'CNY' },
  { value: '人', label: '人', enLabel: 'people' },
  { value: '例', label: '例（病例/案例）', enLabel: 'cases' },
  { value: '台', label: '台（手术/设备）', enLabel: 'units' },
  { value: '篇', label: '篇（论文/稿件）', enLabel: 'papers' },
  { value: '课时', label: '课时', enLabel: 'class hours' },
  { value: '件', label: '件（案件/材料）', enLabel: 'items' },
  { value: '单', label: '单（订单/工单）', enLabel: 'orders' },
  { value: '家', label: '家（客户/门店）', enLabel: 'clients' },
  { value: 'mm', label: 'mm（公差/尺寸）', enLabel: 'mm' },
  { value: 'MB', label: 'MB', enLabel: 'MB' },
  { value: 'KB', label: 'KB', enLabel: 'KB' },
  { value: '条产线', label: '条产线', enLabel: 'product lines' },
  { value: '个模块', label: '个模块', enLabel: 'modules' },
  { value: '万用户', label: '万用户', enLabel: '10k users' },
  { value: 'QPS', label: 'QPS', enLabel: 'QPS' },
];

export const CAMPUS_PROXY_PRESETS: ReadonlyArray<CampusProxyPreset> = [
  {
    id: 'campus-latency',
    label: '本地压测延迟 (ms)',
    labelEn: 'Benchmark latency (ms)',
    dimension: 'efficiency',
    mode: 'before-after',
    metricLabel: '接口压测 P99 延迟',
    metricLabelEn: 'benchmark P99 latency',
    unit: 'ms',
    domainTag: 'tech',
    roleCategories: ['backend', 'frontend', 'ai-algorithm'],
  },
  {
    id: 'campus-qps',
    label: '压测并发吞吐 (QPS)',
    labelEn: 'Peak throughput (QPS)',
    dimension: 'scale',
    mode: 'single-scale',
    metricLabel: '核心接口压测吞吐',
    metricLabelEn: 'benchmark throughput',
    unit: 'QPS',
    domainTag: 'tech',
    roleCategories: ['backend', 'frontend', 'ai-algorithm'],
  },
  {
    id: 'campus-coverage',
    label: '单测覆盖率 (%)',
    labelEn: 'Unit test coverage (%)',
    dimension: 'quality',
    mode: 'single-scale',
    metricLabel: '核心模块单测覆盖率',
    metricLabelEn: 'unit test coverage',
    unit: '%',
    domainTag: 'tech',
    roleCategories: ['backend', 'frontend', 'ai-algorithm'],
  },
  {
    id: 'campus-bundle',
    label: '首屏包体积瘦身 (KB)',
    labelEn: 'Bundle size reduction (KB)',
    dimension: 'cost',
    mode: 'before-after',
    metricLabel: '首屏构建包体积',
    metricLabelEn: 'initial bundle size',
    unit: 'KB',
    domainTag: 'tech',
    roleCategories: ['backend', 'frontend', 'ai-algorithm'],
  },
  {
    id: 'campus-biz-survey',
    label: '调研/访谈样本量 (人)',
    labelEn: 'Research sample size (people)',
    dimension: 'scale',
    mode: 'single-scale',
    metricLabel: '有效调研与访谈样本',
    metricLabelEn: 'validated survey sample',
    unit: '人',
    domainTag: 'business',
    roleCategories: ['product', 'operations', 'management', 'general-function', 'design', 'general-business'],
  },
  {
    id: 'campus-biz-deliverable',
    label: '实习/课题交付量 (件)',
    labelEn: 'Internship deliverables (items)',
    dimension: 'scale',
    mode: 'single-scale',
    metricLabel: '独立输出报告与方案',
    metricLabelEn: 'completed deliverables',
    unit: '件',
    domainTag: 'business',
    roleCategories: ['product', 'operations', 'management', 'general-function', 'design', 'general-business'],
  },
  {
    id: 'campus-biz-efficiency',
    label: '材料整理耗时缩短 (小时)',
    labelEn: 'Prep cycle reduction (h)',
    dimension: 'efficiency',
    mode: 'before-after',
    metricLabel: '单次材料与数据整理耗时',
    metricLabelEn: 'data & report prep time',
    unit: '小时',
    domainTag: 'business',
    roleCategories: ['product', 'operations', 'management', 'general-function', 'design', 'general-business'],
  },
  {
    id: 'campus-med-cases',
    label: '临床跟诊/病例数 (例)',
    labelEn: 'Clinical case volume (cases)',
    dimension: 'scale',
    mode: 'single-scale',
    metricLabel: '跟诊与病历整理规模',
    metricLabelEn: 'clinical cases assisted',
    unit: '例',
    domainTag: 'medical-research',
    roleCategories: ['general-business'],
  },
  {
    id: 'campus-research-papers',
    label: '科研论文/文稿产出 (篇)',
    labelEn: 'Publications / articles (papers)',
    dimension: 'scale',
    mode: 'single-scale',
    metricLabel: '参与撰写与发表论文/稿件',
    metricLabelEn: 'papers & manuscripts authored',
    unit: '篇',
    domainTag: 'medical-research',
    roleCategories: ['general-business', 'operations'],
  },
  {
    id: 'campus-edu-hours',
    label: '试讲/实习授课课时 (课时)',
    labelEn: 'Teaching practice hours',
    dimension: 'scale',
    mode: 'single-scale',
    metricLabel: '实习与支教累计授课',
    metricLabelEn: 'student-teaching hours',
    unit: '课时',
    domainTag: 'education-humanities',
    roleCategories: ['general-business'],
  },
  {
    id: 'campus-mfg-tolerance',
    label: '样件加工精度控制 (mm)',
    labelEn: 'Prototype tolerance (mm)',
    dimension: 'quality',
    mode: 'before-after',
    metricLabel: '课程样件尺寸偏差',
    metricLabelEn: 'prototype tolerance deviation',
    unit: 'mm',
    domainTag: 'engineering-mfg',
    roleCategories: ['general-business'],
  },
  {
    id: 'campus-mfg-yield',
    label: '实验/样件一次合格率 (%)',
    labelEn: 'Experiment pass rate (%)',
    dimension: 'quality',
    mode: 'before-after',
    metricLabel: '实验与样件一次通过率',
    metricLabelEn: 'first-pass experiment yield',
    unit: '%',
    domainTag: 'engineering-mfg',
    roleCategories: ['general-business'],
  },
];

/**
 * Returns campus proxy presets tailored to roleCategory/roleSubcategory so technical benchmark presets
 * (P99/QPS/unit-test coverage/bundle size) are strictly scoped to technical R&D tracks.
 */
export function getCampusProxyPresetsForRole(
  roleCategory?: RoleCategory,
  roleSubcategory?: string
): CampusProxyPreset[] {
  if (isTechQuantRole(roleCategory)) {
    return CAMPUS_PROXY_PRESETS.filter((preset) => preset.domainTag === 'tech');
  }
  const nonTech = CAMPUS_PROXY_PRESETS.filter((preset) => preset.domainTag !== 'tech');
  if (roleCategory === 'general-business') {
    const preferredTag =
      roleSubcategory === 'healthcare-clinical'
        ? 'medical-research'
        : roleSubcategory === 'education-training'
          ? 'education-humanities'
          : roleSubcategory === 'manufacturing-eng'
            ? 'engineering-mfg'
            : null;
    if (preferredTag) {
      const primary = nonTech.filter((preset) => preset.domainTag === preferredTag);
      const secondary = nonTech.filter((preset) => preset.domainTag === 'business');
      return [...primary, ...secondary];
    }
    return nonTech;
  }
  if (roleCategory) {
    const matched = nonTech.filter(
      (preset) => !preset.roleCategories || preset.roleCategories.includes(roleCategory)
    );
    if (matched.length > 0) return matched;
  }
  return nonTech.filter((preset) => preset.domainTag === 'business');
}

const PLACEHOLDER_BRIDGE_REGEX = new RegExp(
  `(?:(?:^|[，,；;])\\s*(?:最终交付|根治瓶颈并达成|达成|实现|带来|提升|降低|降至|[dD]elivering|[aA]chieving|[cC]utting)?\\s*)?(?:${METRIC_PLACEHOLDER_REGEX.source})`,
  'g'
);

const DIMENSION_RULES: Record<QuantDimension, Array<{ pattern: RegExp; weight: number }>> = {
  efficiency: [
    {
      pattern:
        /构建|打包|编译|导出|查询|接口|渲染|首屏|加载|延迟|耗时|响应|提速|加速|审批|部署|发布|脚本|自动化|周期|对账|流水线|LCP|INP|FCP|TTFT|P99|P95|latency|speed|deploy|build|pipeline|query|export|automation|runtime/gi,
      weight: 2,
    },
    { pattern: /流程|效率|性能|缓存|索引|分页|异步|并发|处理|速度/gi, weight: 1 },
  ],
  scale: [
    {
      pattern:
        /组件库?|平台|接入|模块|迁移|用户|客户|门店|产线|业务线|SKU|流量|日活|月活|DAU|MAU|页面|推广|覆盖|支撑|QPS|TPS|component|platform|module|migration|user|client|team|scale|traffic|adoption|rollout/gi,
      weight: 2,
    },
    { pattern: /服务|系统|渠道|项目|多端|跨团队|全量/gi, weight: 1 },
  ],
  quality: [
    {
      pattern:
        /故障|报错|崩溃|异常|测试|单测|覆盖率|校验|告警|准确率|召回|幻觉|可用性|容灾|降级|熔断|SLA|通过率|缺陷|拦截|一致性|Bug|error|crash|bug|test|coverage|accuracy|recall|stability|reliability|hallucination|incident/gi,
      weight: 3,
    },
    { pattern: /重构|稳定|质量|排查|修复|治理|回归|监控/gi, weight: 1 },
  ],
  cost: [
    {
      pattern:
        /包体积|体积|内存占用|显存|带宽|服务器成本|机器成本|人力成本|人工工时|成本|预算|费用|资费|开销|采购|投放|外包|算力|存储占用|瘦身|压缩|bundle\s*size|memory|cost|budget|spend|saving|infra|footprint/gi,
      weight: 3,
    },
    { pattern: /服务器|内存|实例|资源|人力|工时|机器/gi, weight: 1 },
  ],
};

function normalizeBulletPreservingDecimal(text: string): string {
  const body = text.replace(/^(?:\s|[•·*●▪■◆▸➢➤▶–—]|-\s)+/, '');
  return /^(?:\d{1,2}\.\d|[-−+]\d)/.test(body)
    ? body.replace(/\s+/g, ' ').replace(/(\d)\s+%/g, '$1%').trim()
    : normalizeBulletText(text);
}

function stripUnfilledPlaceholders(text: string): string {
  return text
    .replace(PLACEHOLDER_BRIDGE_REGEX, '')
    .replace(/\s+([，,；;。.!?！？])/g, '$1')
    .replace(/[，,；;]\s*([。.!?！？])/g, '$1')
    .replace(/[，,；;]{2,}/g, '，')
    .replace(/^[，,；;。.!?！？\s]+/, '')
    .trim();
}

function isValidFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function roundOneDecimal(value: number): number {
  const rounded = Math.round(value * 10) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function formatInputNumber(value: number): string {
  const rounded = Number(value.toFixed(4));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function formatValueWithUnit(value: number, unit: QuantMetricUnit, isEn: boolean): string | null {
  const displayValue =
    isEn && (unit === '万用户' || unit === '万元')
      ? roundOneDecimal(value * 10)
      : isEn && unit === '亿元'
        ? roundOneDecimal(value * 100)
        : value;
  if (!Number.isFinite(displayValue)) return null;
  const numStr = formatInputNumber(displayValue);
  if (value > 0 && Number(numStr) === 0) return null;
  if (isEn) {
    switch (unit) {
      case 'ms':
      case 's':
      case '%':
      case 'MB':
      case 'KB':
      case 'mm':
        return `${numStr}${unit}`;
      case 'QPS':
        return `${numStr} QPS`;
      case '分钟':
        return `${numStr} min`;
      case '小时':
        return `${numStr} h`;
      case '天':
        return `${numStr} days`;
      case '万元':
        return `${numStr}K CNY`;
      case '亿元':
        return `${numStr}M CNY`;
      case '元':
        return `${numStr} CNY`;
      case '人':
        return `${numStr} people`;
      case '例':
        return `${numStr} cases`;
      case '台':
        return `${numStr} units`;
      case '篇':
        return `${numStr} papers`;
      case '课时':
        return `${numStr} class hours`;
      case '件':
        return `${numStr} items`;
      case '单':
        return `${numStr} orders`;
      case '家':
        return `${numStr} clients`;
      case '条产线':
        return `${numStr} product lines`;
      case '个模块':
        return `${numStr} modules`;
      case '万用户':
        return `${numStr}K users`;
    }
  }
  switch (unit) {
    case 'ms':
    case 's':
    case '%':
    case 'MB':
    case 'KB':
    case 'mm':
      return `${numStr}${unit}`;
    case 'QPS':
      return `${numStr} QPS`;
    default:
      return `${numStr} ${unit}`;
  }
}

function isTimeUnit(unit: QuantMetricUnit): boolean {
  return unit === 'ms' || unit === 's' || unit === '分钟' || unit === '小时' || unit === '天';
}

function sanitizeMetricLabel(
  rawLabel: string,
  dimension: QuantDimension,
  isEn: boolean,
  roleCategory?: RoleCategory
): string {
  const cleaned = stripUnfilledPlaceholders(rawLabel)
    .replace(/[，,；;。.!?！？\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned) return cleaned;
  const meta = getQuantDimensionMeta(dimension, roleCategory);
  return isEn ? meta.defaultMetricLabelEn : meta.defaultMetricLabel;
}

function fuseBulletWithPhrase(
  originalBullet: string,
  metricPhrase: string,
  isEn: boolean
): string {
  const normalizedOrig = normalizeBulletPreservingDecimal(originalBullet);
  const cleanedBase = stripUnfilledPlaceholders(normalizedOrig).replace(
    /[，,；;。.!?！？]+$/,
    ''
  );
  const terminal = isEn ? '.' : '。';
  if (!cleanedBase) {
    return `${metricPhrase}${terminal}`;
  }
  if (isEn) {
    return `${cleanedBase}, ${metricPhrase}${terminal}`;
  }
  return `${cleanedBase}，${metricPhrase}${terminal}`;
}

function buildSelfVerifiedOption(params: {
  id: ComputedMetricOption['id'];
  label: string;
  metricPhrase: string;
  rawFactPrefix: string;
  originalBullet: string;
  isEn: boolean;
}): ComputedMetricOption {
  const fusedBulletText = fuseBulletWithPhrase(
    params.originalBullet,
    params.metricPhrase,
    params.isEn
  );
  const sep = params.isEn ? '; ' : '；';
  const verifiedFactText = params.rawFactPrefix
    ? `${params.rawFactPrefix}${sep}${params.metricPhrase}`
    : params.metricPhrase;

  return {
    id: params.id,
    label: params.label,
    metricPhrase: params.metricPhrase,
    fusedBulletText,
    verifiedFactText,
  };
}

/**
 * Deterministically classifies a resume bullet into the most relevant quantification dimension.
 */
export function classifyBulletQuantDimension(
  bulletText: string,
  roleCategory?: RoleCategory
): QuantDimension {
  const text = (bulletText || '').trim();
  const scores: Record<QuantDimension, number> = {
    efficiency: 0,
    scale: 0,
    quality: 0,
    cost: 0,
  };

  if (text) {
    for (const dim of ['efficiency', 'scale', 'quality', 'cost'] as const) {
      for (const rule of DIMENSION_RULES[dim]) {
        const matches = text.match(rule.pattern);
        if (matches) {
          scores[dim] += matches.length * rule.weight;
        }
      }
    }
  }

  const maxScore = Math.max(scores.efficiency, scores.scale, scores.quality, scores.cost);
  if (maxScore === 0) {
    if (roleCategory === 'ai-algorithm') return 'quality';
    if (
      roleCategory === 'product' ||
      roleCategory === 'operations' ||
      roleCategory === 'management'
    ) {
      return 'scale';
    }
    return 'efficiency';
  }

  const order: QuantDimension[] =
    roleCategory === 'product' || roleCategory === 'operations' || roleCategory === 'management'
      ? ['scale', 'efficiency', 'quality', 'cost']
      : roleCategory === 'ai-algorithm'
        ? ['quality', 'efficiency', 'cost', 'scale']
        : ['efficiency', 'quality', 'cost', 'scale'];

  let best: QuantDimension = order[0];
  let bestScore = -1;
  for (const dim of order) {
    if (scores[dim] > bestScore) {
      bestScore = scores[dim];
      best = dim;
    }
  }
  return best;
}

/**
 * Computes zero-hallucination quantification options from real user-entered values.
 * Strictly distinguishes percentage points (pp) vs relative percentage change when unit === '%',
 * supports confidential masking, and safely degrades on 0 / negative / NaN inputs without throwing.
 */
export function computeQuantificationOptions(
  originalBullet: string,
  input: MetricCalculationInput
): ComputedMetricOption[] {
  if (!input) return [];
  const isEn = input.locale === 'en-US';
  const metricLabel = sanitizeMetricLabel(
    input.metricLabel || '',
    input.dimension,
    isEn,
    input.roleCategory
  );
  const maskFirst = Boolean(input.confidentialMask);

  if (input.mode === 'single-scale') {
    const val = input.singleValue;
    if (!isValidFiniteNumber(val) || val <= 0) {
      return [];
    }
    const valStr = formatValueWithUnit(val, input.unit, isEn);
    if (valStr === null) return [];
    let metricPhrase: string;
    if (isEn) {
      if (input.unit === '%') {
        metricPhrase = `achieving ${valStr} ${metricLabel}`;
      } else if (input.unit === 'QPS') {
        metricPhrase = `sustaining ${valStr} peak ${metricLabel}`;
      } else if (input.dimension === 'cost') {
        metricPhrase = `saving ${valStr} in ${metricLabel}`;
      } else if (input.dimension === 'efficiency') {
        metricPhrase = `keeping ${metricLabel} at ${valStr}`;
      } else {
        metricPhrase = `covering ${valStr} for ${metricLabel}`;
      }
    } else if (input.unit === '%') {
      metricPhrase =
        input.dimension === 'quality'
          ? `保障${metricLabel}达 ${valStr}`
          : `实现${metricLabel}达 ${valStr}`;
    } else if (input.unit === 'QPS') {
      metricPhrase = `支撑${metricLabel}峰值 ${valStr}`;
    } else if (input.dimension === 'cost') {
      metricPhrase = `累计节省${metricLabel} ${valStr}`;
    } else if (input.dimension === 'efficiency') {
      metricPhrase = `将${metricLabel}稳定控制在 ${valStr}`;
    } else if (input.dimension === 'quality') {
      metricPhrase = `保障${metricLabel}稳定达 ${valStr}`;
    } else {
      metricPhrase = `覆盖${metricLabel} ${valStr}`;
    }

    const rawFactPrefix = isEn
      ? `${metricLabel} verified scale ${valStr}`
      : `${metricLabel}实测规模 ${valStr}`;

    return [
      buildSelfVerifiedOption({
        id: 'scale-anchor',
        label: isEn ? 'Verified Scale Anchor' : '单值规模锚点版',
        metricPhrase,
        rawFactPrefix,
        originalBullet,
        isEn,
      }),
    ];
  }

  // before-after comparison mode
  const before = input.beforeValue;
  const after = input.afterValue;
  if (
    !isValidFiniteNumber(before) ||
    !isValidFiniteNumber(after) ||
    before <= 0 ||
    after < 0 ||
    before === after
  ) {
    return [];
  }

  const beforeStr = formatValueWithUnit(before, input.unit, isEn);
  const afterStr = formatValueWithUnit(after, input.unit, isEn);
  if (beforeStr === null || afterStr === null) return [];

  const absDiff = Math.abs(after - before);
  const relDelta = roundOneDecimal((absDiff / before) * 100);
  if (!Number.isFinite(relDelta)) return [];

  const zhAfterBeforeSpace = /[A-Za-z0-9%]$/.test(beforeStr) ? ' ' : '';
  const options: ComputedMetricOption[] = [];

  if (input.unit === '%') {
    const isIncrease = after > before;
    const ppDiff = roundOneDecimal(absDiff) || Number(absDiff.toFixed(3));
    if (!Number.isFinite(ppDiff)) return [];
    const sign = isIncrease ? '+' : '-';

    const ppFact = ppDiff > 0
      ? isEn
        ? `${sign}${ppDiff} pp, `
        : `绝对变化 ${sign}${ppDiff} 个百分点 (pp)，`
      : '';
    const rawFactPrefix = isEn
      ? `${metricLabel} baseline ${beforeStr} -> ${afterStr} (${ppFact}relative ${sign}${relDelta}%)`
      : `${metricLabel}原值 ${beforeStr} → ${afterStr}（${ppFact}相对变化 ${sign}${relDelta}%）`;

    const relOption = buildSelfVerifiedOption({
      id: 'full-anchor',
      label: isEn
        ? `Relative Change (${sign}%)`
        : isIncrease
          ? '相对提升对比版 (%)'
          : '相对降幅对比版 (%)',
      metricPhrase: isEn
        ? isIncrease
          ? `improving ${metricLabel} from ${beforeStr} to ${afterStr} (relative +${relDelta}%)`
          : `cutting ${metricLabel} from ${beforeStr} to ${afterStr} (relative -${relDelta}%)`
        : isIncrease
          ? `将${metricLabel}由 ${beforeStr} 提升至 ${afterStr}（相对提升 +${relDelta}%）`
          : `将${metricLabel}由 ${beforeStr} 压降至 ${afterStr}（相对降幅 ${relDelta}%）`,
      rawFactPrefix,
      originalBullet,
      isEn,
    });

    const maskedOption = buildSelfVerifiedOption({
      id: 'masked-ratio',
      label: isEn ? 'Confidential Masked Ratio' : '在职脱敏比例版',
      metricPhrase: isEn
        ? isIncrease
          ? `delivering a +${relDelta}% relative lift in ${metricLabel}`
          : `delivering a ${relDelta}% relative reduction in ${metricLabel}`
        : isIncrease
          ? `实现${metricLabel}相对提升 +${relDelta}%`
          : `实现${metricLabel}相对降幅 ${relDelta}%`,
      rawFactPrefix,
      originalBullet,
      isEn,
    });

    if (ppDiff === 0) return maskFirst ? [maskedOption, relOption] : [relOption, maskedOption];

    const ppOption = buildSelfVerifiedOption({
      id: 'percentage-points',
      label: isEn
        ? `Absolute Percentage Points (${sign}pp)`
        : isIncrease
          ? '绝对百分点严谨版 (+pp)'
          : '绝对百分点严谨版 (-pp)',
      metricPhrase: isEn
        ? isIncrease
          ? `lifting ${metricLabel} from ${beforeStr} to ${afterStr} (+${ppDiff} percentage points / pp)`
          : `reducing ${metricLabel} from ${beforeStr} to ${afterStr} (-${ppDiff} percentage points / pp)`
        : isIncrease
          ? `将${metricLabel}由 ${beforeStr} 提升至 ${afterStr}（绝对提升 +${ppDiff} 个百分点 (pp)）`
          : `将${metricLabel}由 ${beforeStr} 压降至 ${afterStr}（绝对下降 ${ppDiff} 个百分点 (pp)）`,
      rawFactPrefix,
      originalBullet,
      isEn,
    });

    return maskFirst ? [maskedOption, ppOption, relOption] : [ppOption, relOption, maskedOption];
  }

  // Non-percentage before -> after
  const isReduction = before > after;
  const rawFactPrefix = isEn
    ? `${metricLabel} baseline ${beforeStr} -> ${afterStr}`
    : `${metricLabel}原值 ${beforeStr} → ${afterStr}`;

  if (isReduction) {
    const zhVerb =
      isTimeUnit(input.unit) && input.unit !== 'ms'
        ? '缩短至'
        : input.dimension === 'cost'
          ? '压降至'
          : '降至';

    const fullAnchor = buildSelfVerifiedOption({
      id: 'full-anchor',
      label: isEn ? 'Before/After Full Anchor' : '前后锚点完整版',
      metricPhrase: isEn
        ? `reducing ${metricLabel} from ${beforeStr} to ${afterStr} (${relDelta}% reduction)`
        : `将${metricLabel}由 ${beforeStr}${zhAfterBeforeSpace}${zhVerb} ${afterStr}（压降 ${relDelta}%）`,
      rawFactPrefix,
      originalBullet,
      isEn,
    });

    const maskedRatio = buildSelfVerifiedOption({
      id: 'masked-ratio',
      label: isEn ? 'Confidential Masked Ratio' : '在职脱敏比例版',
      metricPhrase: isEn
        ? `cutting ${metricLabel} by ${relDelta}%`
        : `将${metricLabel}压降 ${relDelta}%`,
      rawFactPrefix,
      originalBullet,
      isEn,
    });

    let multiplierOption: ComputedMetricOption | null = null;
    if (after > 0 && isTimeUnit(input.unit)) {
      const speedup = roundOneDecimal(before / after);
      if (Number.isFinite(speedup) && speedup >= 1.2) {
        multiplierOption = buildSelfVerifiedOption({
          id: 'multiplier',
          label: isEn ? 'Speedup Multiplier Highlight' : '提速倍数亮点版',
          metricPhrase: isEn
            ? `cutting ${metricLabel} from ${beforeStr} to ${afterStr} (${speedup}x faster)`
            : `将${metricLabel}由 ${beforeStr}${zhAfterBeforeSpace}${zhVerb} ${afterStr}（提速 ${speedup} 倍）`,
          rawFactPrefix,
          originalBullet,
          isEn,
        });
      }
    }

    if (maskFirst) {
      options.push(maskedRatio, fullAnchor);
      if (multiplierOption) options.push(multiplierOption);
    } else {
      options.push(fullAnchor);
      if (multiplierOption) options.push(multiplierOption);
      options.push(maskedRatio);
    }
    return options;
  }

  // Growth / expansion (after > before > 0)
  const mult = roundOneDecimal(after / before);
  const fullAnchor = buildSelfVerifiedOption({
    id: 'full-anchor',
    label: isEn ? 'Before/After Growth Anchor' : '前后增长完整版',
    metricPhrase: isEn
      ? `scaling ${metricLabel} from ${beforeStr} to ${afterStr} (+${relDelta}%)`
      : `将${metricLabel}由 ${beforeStr}${zhAfterBeforeSpace}提升至 ${afterStr}（提升 ${relDelta}%）`,
    rawFactPrefix,
    originalBullet,
    isEn,
  });

  const maskedRatio = buildSelfVerifiedOption({
    id: 'masked-ratio',
    label: isEn ? 'Confidential Masked Ratio' : '在职脱敏比例版',
    metricPhrase: isEn
      ? `increasing ${metricLabel} by ${relDelta}%`
      : `实现${metricLabel}提升 ${relDelta}%`,
    rawFactPrefix,
    originalBullet,
    isEn,
  });

  const multiplierOption =
    Number.isFinite(mult) && mult >= 1.5
      ? buildSelfVerifiedOption({
          id: 'multiplier',
          label: isEn ? 'Growth Multiplier Highlight' : '倍增亮点版',
          metricPhrase: isEn
            ? `expanding ${metricLabel} from ${beforeStr} to ${afterStr} (${mult}x growth)`
            : `将${metricLabel}由 ${beforeStr}${zhAfterBeforeSpace}提升至 ${afterStr}（增长至 ${mult} 倍）`,
          rawFactPrefix,
          originalBullet,
          isEn,
        })
      : null;

  if (maskFirst) {
    options.push(maskedRatio, fullAnchor);
    if (multiplierOption) options.push(multiplierOption);
  } else {
    options.push(fullAnchor);
    if (multiplierOption) options.push(multiplierOption);
    options.push(maskedRatio);
  }
  return options;
}

/* -------------------------------------------------------------------------- */
/*  Zero-Key Multi-Style Deterministic Rewrite Lab                            */
/* -------------------------------------------------------------------------- */

const ZH_COLLAB_PREFIX =
  /^(?:主要|日常)?(参与|协助|配合|辅助|帮助|协同)(?:开展了?|进行了?|了(?!不起|解|结|却|断|然|如|无|得|事|望|账|局|悟|手|债|清|毕|当|愿|难)(?=[\u4e00-\u9fffA-Za-z0-9]{2,}))?/;
const ZH_SOLE_PREFIX =
  /^((?:独立|独自|单独)(?:负责|承担|完成|交付|主导|设计|开发|落地|推进)|全权负责)/;
const ZH_LEAD_PREFIX = /^(主导|牵头|统筹|带领|总负责)/;
const ZH_NEUTRAL_WEAK_PREFIX =
  /^(?:主要|日常)?(?:负责|承担|做过|曾经接触过|接触过|写了不少|日常维护)/;

const EN_COLLAB_PREFIX =
  /^(participated\s+in|assisted\s+(?:in|with)|assisted|helped\s+(?:out\s+)?(?:with|in)|helped|supported|contributed\s+to|collaborated\s+on)\b/i;
const EN_SOLE_PREFIX = /^(solely|single[- ]?handedly|independently)\b/i;
const EN_LEAD_PREFIX = /^(led|spearheaded|headed|owned|drove)\b/i;
const EN_NEUTRAL_WEAK_PREFIX = /^(?:was\s+)?(?:responsible\s+for|worked\s+on|handled)\b/i;

const ZH_CONTEXT_CLAUSE =
  /^(?:针对|面对|为解决|为了|鉴于|在.+?(?:过程|期间|场景|背景)中?)/;
const ZH_METHOD_CLAUSE =
  /^(?:通过|基于|采用|利用|引入|借助|使用|运用|依托|结合|用[\u4e00-\u9fffA-Za-z0-9])/;
const ZH_OUTCOME_CLAUSE =
  /^(?:使|使得|让|将.+?(?:降|提|缩短|压降|减少|控制|稳定|优化)|实现|达成|带来|支撑|保障|最终|累计|缩短|降低|降至|降到|提升|提至|提升至|节省|查询速度|响应速度|系统稳定性|稳定性)/;

const EN_CONTEXT_CLAUSE = /^(?:to\s+address|facing|due\s+to|for\s+high-|in\s+response\s+to)\b/i;
const EN_METHOD_CLAUSE =
  /^(?:by|via|using|through|leveraging|with|helping\s+(?:optimize|build|design|refactor|implement))\b/i;
const EN_OUTCOME_CLAUSE =
  /^(?:reducing|cutting|improving|increasing|achieving|delivering|lifting|boosting|resulting\s+in|saving|to\s+(?:cut|reduce|improve|boost|save))\b/i;

const ZH_ALREADY_STRONG_START =
  /^(?:重构|设计|构建|自研|搭建|攻克|优化|调优|落地|推动|推进|驱动|制定|治理|拆解|实现|孵化|精简|统一|压缩|编写|维护|开发|搭建|梳理|排查|保障)/;

function splitClausesPreservingParens(text: string, isEn: boolean): string[] {
  const parts: string[] = [];
  let buf = '';
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '(' || ch === '（' || ch === '[' || ch === '【') {
      depth += 1;
      buf += ch;
      continue;
    }
    if (ch === ')' || ch === '）' || ch === ']' || ch === '】') {
      depth = Math.max(0, depth - 1);
      buf += ch;
      continue;
    }
    const isDelim =
      depth === 0 && (ch === '，' || ch === '；' || ch === ';' || (isEn && ch === ','));
    if (isDelim) {
      const trimmed = buf.trim();
      if (trimmed) parts.push(trimmed);
      buf = '';
    } else {
      buf += ch;
    }
  }
  const tail = buf.trim();
  if (tail) parts.push(tail);
  return parts;
}

function selectTier0ZhVerb(body: string): string {
  if (/性能|延迟|耗时|缓存|查询|渲染|速度|慢|SQL|JVM|LCP|INP/i.test(body)) return '优化';
  if (/重构|改造|迁移|拆解|升级|解耦|历史/i.test(body)) return '重构';
  if (/架构|系统|平台|组件|框架|脚手架|管线|流水线|服务|接口/i.test(body)) return '构建';
  if (/故障|稳定|告警|监控|测试|校验|容灾|问题|风险|异常/i.test(body)) return '治理';
  if (/项目|需求|方案|活动|增长|转化|推广|运营|流程|上线|交付/i.test(body)) return '推动';
  return '落地';
}

function selectTier0EnVerb(body: string): string {
  if (/latency|performance|cache|query|render|speed|load/i.test(body)) return 'Optimized';
  if (/refactor|migrat|legacy|decoupl/i.test(body)) return 'Refactored';
  if (/architect|platform|system|pipeline|service|api|component|module/i.test(body)) return 'Built';
  if (/bug|crash|test|monitor|alert|incident|stabil/i.test(body)) return 'Improved';
  return 'Delivered';
}

function stripZhProcessFiller(clause: string): string {
  return clause
    .replace(/^在(?:项目|业务|产品)?(?:开发|研发|迭代|运营|实施)?(?:过程|期间)中[，,]?\s*/, '')
    .replace(/^(?:主要|日常)(?=负责|参与|协助|配合|帮助|承担)/, '')
    .replace(
      /^(?:主要|日常)?负责对\s*([^，。]+?)\s*进行了?(?:相关的?)?(重构|优化|改造|升级|治理|封装|开发|测试|排查|调优)(?:工作)?/,
      '$2$1'
    )
    .replace(/进行了?(?:相关的?)?(重构|优化|改造|升级|治理|封装|开发|测试|排查|调优)(?:工作)?/g, '$1')
    .replace(/(?:日常)?开发(?:和|与)维护工作/g, '开发与维护')
    .replace(/(?:的)?(?:日常)?(?:开发|维护|优化|测试|执行|整理|治理|建设)工作$/g, (m) =>
      m.replace(/^的/, '').replace(/日常/, '').replace(/工作$/, '')
    )
    .replace(/(?:了|着)?(?:相关的?)(?=[\u4e00-\u9fff])/g, '')
    .replace(/变快了很多/g, '提升')
    .replace(/快了很多/g, '提升')
    .replace(/改善了很多/g, '改善')
    .replace(/提高了很多/g, '提高')
    .replace(/降低了不少/g, '降低')
    .replace(/(?:大幅|显著|很好地|较好地|一定程度上)(?=提升|提高|降低|改善|减少|优化|增强)/g, '')
    .replace(/^改了(?=[\u4e00-\u9fffA-Za-z])/, '调整')
    .replace(/^写了不少/, '编写')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripEnProcessFiller(clause: string): string {
  return clause
    .replace(/\bon a daily basis\b/gi, 'daily')
    .replace(/\bin order to\b/gi, 'to')
    .replace(/\bduring the (?:development|project) process,?\s*/gi, '')
    .replace(/\b(?:assisted in|participated in|helped with) the development and (?:daily )?maintenance of\b/gi, (m) => {
      const lead = m.match(/^(assisted in|participated in|helped with)/i)?.[1] ?? 'Participated in';
      return `${lead} developing and maintaining`;
    })
    .replace(/\b(assisted in|participated in|helped with) the development of\b/gi, '$1 developing')
    .replace(/\b(?:daily )?development and (?:daily )?maintenance of the\s+/gi, 'developing and maintaining the ')
    .replace(/\s+/g, ' ')
    .trim();
}

function upgradeZhNeutralWeakOpening(clause: string): string {
  const cleaned = stripZhProcessFiller(clause);
  if (ZH_COLLAB_PREFIX.test(cleaned) || ZH_SOLE_PREFIX.test(cleaned) || ZH_LEAD_PREFIX.test(cleaned)) {
    return cleaned;
  }
  if (!ZH_NEUTRAL_WEAK_PREFIX.test(cleaned)) {
    return cleaned;
  }
  const rest = cleaned
    .replace(/^(?:主要|日常)?(?:负责|承担|做过|曾经接触过|接触过)(?:了|对)?/, '')
    .replace(/^写了不少/, '编写')
    .replace(/^日常维护/, '维护')
    .trim();
  if (!rest) return cleaned;
  if (ZH_ALREADY_STRONG_START.test(rest)) {
    return rest;
  }
  // Convert "X 的开发与维护" / "X 性能优化" into crisp verb + object
  const nominalMatch = rest.match(/^(.+?)(?:的)?(性能优化|开发与维护|重构|优化|治理|搭建|开发|测试|维护)$/);
  if (nominalMatch) {
    const target = nominalMatch[1].replace(/的$/, '').trim();
    const action = nominalMatch[2];
    if (action === '性能优化') return `优化${target}性能`;
    if (action === '开发与维护') return `构建并维护${target}`;
    return `${action}${target}`;
  }
  const verb = selectTier0ZhVerb(rest);
  return `${verb}${rest}`;
}

function upgradeEnNeutralWeakOpening(clause: string): string {
  const cleaned = stripEnProcessFiller(clause);
  if (EN_COLLAB_PREFIX.test(cleaned) || EN_SOLE_PREFIX.test(cleaned) || EN_LEAD_PREFIX.test(cleaned)) {
    return cleaned;
  }
  if (!EN_NEUTRAL_WEAK_PREFIX.test(cleaned)) {
    return cleaned;
  }
  const rest = cleaned
    .replace(EN_NEUTRAL_WEAK_PREFIX, '')
    .replace(/^(?:the\s+)?(?:development\s+of\s+|building\s+|implementing\s+)?/i, '')
    .trim();
  if (!rest) return cleaned;
  const verb = selectTier0EnVerb(rest);
  return `${verb} ${rest}`;
}

function tightenZhCollaborativeClause(clause: string): string {
  return stripZhProcessFiller(clause)
    .replace(
      /^(参与|协助|配合|辅助|帮助|协同)(?:开展了?|进行了?|了(?!不起|解|结|却|断|然|如|无|得|事|望|账|局|悟|手|债|清|毕|当|愿|难)(?=[\u4e00-\u9fffA-Za-z0-9]{2,}))(?!性)/,
      '$1'
    )
    .replace(/^((?:参与|协助|配合|辅助|帮助|协同))公司/, '$1');
}

function restructureZhVoClause(clause: string, isCollaborative: boolean): string {
  const base = isCollaborative ? tightenZhCollaborativeClause(clause) : upgradeZhNeutralWeakOpening(clause);
  const collabVo = base.match(
    /^(参与|协助|配合|辅助|帮助|协同)([\u4e00-\u9fffA-Za-z0-9_-]{2,18})的(开发与维护|开发|维护|搭建|重构|优化|治理|执行与数据整理|执行|落地)$/
  );
  if (collabVo) {
    return `${collabVo[1]}${collabVo[3]}${collabVo[2]}`;
  }
  const plainVo = base.match(
    /^([\u4e00-\u9fffA-Za-z0-9_-]{2,18})的(开发与维护|性能优化|重构|治理|搭建)$/
  );
  if (plainVo) {
    return `${plainVo[2]}${plainVo[1]}`;
  }
  return base;
}

function compactZhMethodPhrase(methodClause: string): string {
  return stripZhProcessFiller(methodClause)
    .replace(/^(?:通过|基于|采用|利用|借助|使用|运用|依托|用)\s*/, '')
    .replace(/^引入/, '引入 ')
    .replace(/\s+/g, ' ')
    .trim();
}

function compactZhConciseClause(clause: string): string {
  return stripZhProcessFiller(clause)
    .replace(/使得/g, '使')
    .replace(/从\s*(\d+(?:\.\d+)?\s*[a-zA-Z%％分钟小时天万亿]*)\s*降到\s*/g, '由 $1 降至 ')
    .replace(/从\s*(\d+(?:\.\d+)?\s*[a-zA-Z%％分钟小时天万亿]*)\s*提高到\s*/g, '由 $1 提至 ')
    .replace(/从\s*(\d+(?:\.\d+)?\s*[a-zA-Z%％分钟小时天万亿]*)\s*提升到\s*/g, '由 $1 提至 ')
    .replace(/通过(?:引入|采用|使用|利用)/g, '采用')
    .replace(/并且/g, '并')
    .replace(/以及/g, '与')
    .replace(/\s+/g, ' ')
    .trim();
}

function ensureTerminalPunctuation(text: string, isEn: boolean): string {
  const trimmed = text
    .replace(/[，,；;]+$/g, '')
    .replace(/\s+([，,；;。.!?！？])/g, '$1')
    .replace(/[，,；;]{2,}/g, isEn ? ', ' : '，')
    .trim();
  if (!trimmed) return '';
  if (/[。.!?！？]$/.test(trimmed)) return trimmed;
  return `${trimmed}${isEn ? '.' : '。'}`;
}

function resolveCoachScopedFactAnswers(params: {
  verifiedFacts?: VerifiedFact[];
  targetScope?: FactTargetScope;
  bulletId?: string;
  doc?: ResumeDocument;
}): string[] {
  const { verifiedFacts, targetScope, doc } = params;
  if (!verifiedFacts?.length) return [];
  const bulletId = targetScope?.bulletId ?? params.bulletId;
  if (targetScope && (targetScope.itemId || !bulletId)) {
    return resolveScopedVerifiedFacts(verifiedFacts, { ...targetScope, bulletId }, doc);
  }
  if (!bulletId || !doc) return [];

  let scope: FactTargetScope | undefined;
  for (const section of ['experience', 'projects'] as const) {
    for (const item of doc[section]) {
      for (const bullet of item.bullets) {
        if (bullet.id !== bulletId) continue;
        if (scope) return [];
        scope = { section, itemId: item.id, bulletId };
      }
    }
  }
  if (!scope || (targetScope && scope.section !== targetScope.section)) return [];
  return resolveScopedVerifiedFacts(verifiedFacts, scope, doc);
}

const SLOT_CAPSULE_PREFIX_REGEX =
  /^(?:业务与流量规模|用户与业务规模|覆盖系统范围|场景核心约束|核心技术方案|业务推进机制|关键工程机制|个人核心动作|性能耗时变化|质量稳定结果|效率或成本收益|核心业务结果|System & traffic scale|Business & user scale|Coverage scope|Core constraint|Technical approach|Workflow mechanism|Engineering mechanism|Personal contribution|Latency or cycle change|Quality & stability outcome|Efficiency or cost impact|Business outcome)\s*[:：]\s*/i;

function stripSlotCapsulePrefix(segment: string): string {
  return segment.replace(SLOT_CAPSULE_PREFIX_REGEX, '').trim();
}

function findMatchingVerifiedFactPhrase(
  scopedFactAnswers: string[],
  currentText: string,
  isEn = false
): string | null {
  if (scopedFactAnswers.length === 0) return null;

  const existingClaims = new Set(extractNumericClaims(currentText).map((c) => c.toLowerCase()));
  for (const rawAnswer of scopedFactAnswers) {
    const answer = (rawAnswer || '').trim();
    if (!answer) continue;
    const hasSlotPrefix = SLOT_CAPSULE_PREFIX_REGEX.test(answer);
    const segments = answer
      .split(/[；;]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const isCalcDerivedPair =
      segments.length > 1 &&
      /(?:原值|实测规模|\bbaseline\b|\bverified scale\b)/i.test(segments[0]);
    const preferredRaw = isCalcDerivedPair
      ? segments[segments.length - 1]
      : segments.length > 1
        ? segments
            .map(stripSlotCapsulePrefix)
            .filter(Boolean)
            .join(isEn ? ', ' : '，')
        : stripSlotCapsulePrefix(answer);
    const preferred = preferredRaw.trim();
    if (preferred && !currentText.includes(preferred)) {
      const factClaims = extractNumericClaims(preferred);
      const addsNewGroundedMetric = factClaims.some((c) => !existingClaims.has(c.toLowerCase()));
      if (addsNewGroundedMetric || !METRIC_REGEX.test(currentText) || hasSlotPrefix) {
        return preferred.replace(/[。.!?！？]+$/, '');
      }
    }
  }
  return null;
}

function findUnusedSafeTechStack(techStack: string[] | undefined, currentText: string): string[] {
  if (!techStack || techStack.length === 0) return [];
  const lower = currentText.toLowerCase();
  return techStack
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !lower.includes(t.toLowerCase()))
    // Exclude tech tokens that look like bare numbers so Risk Guard stays 100% clean
    .filter((t) => extractNumericClaims(t).length === 0)
    .slice(0, 2);
}

/**
 * Parses a resume bullet into deterministic clause slots while locking ownership boundaries.
 */
export function parseBulletClauseSlots(
  bulletText: string,
  locale?: ResumeLocale
): ParsedBulletClauseSlots {
  const normalized = normalizeBulletPreservingDecimal(bulletText || '');
  const cleanedOriginal = stripUnfilledPlaceholders(normalized);
  const isEn =
    locale === 'en-US' ||
    (/^[A-Za-z0-9]/.test(cleanedOriginal) && !/[\u4e00-\u9fff]/.test(cleanedOriginal));

  const bodyNoEnd = cleanedOriginal.replace(/[。.!?！？]+$/, '').trim();
  const bodyWithoutLeadContext = isEn
    ? bodyNoEnd.replace(/^during the (?:development|project) process,?\s*/i, '')
    : bodyNoEnd.replace(/^在(?:项目|业务|产品)?(?:开发|研发|迭代|运营|实施)?(?:过程|期间)中[，,]?\s*/, '');

  let ownershipTier: ParsedBulletClauseSlots['ownershipTier'] = 'action';
  let ownershipLock = '';

  if (isEn) {
    const collab = bodyWithoutLeadContext.match(EN_COLLAB_PREFIX);
    const sole = bodyWithoutLeadContext.match(EN_SOLE_PREFIX);
    const lead = bodyWithoutLeadContext.match(EN_LEAD_PREFIX);
    const weak = bodyWithoutLeadContext.match(EN_NEUTRAL_WEAK_PREFIX);
    if (collab) {
      ownershipTier = 'collaborative';
      ownershipLock = collab[1];
    } else if (sole) {
      ownershipTier = 'sole';
      ownershipLock = sole[1];
    } else if (lead) {
      ownershipTier = 'lead';
      ownershipLock = lead[1];
    } else if (weak) {
      ownershipTier = 'neutral-weak';
      ownershipLock = weak[0];
    }
  } else {
    const collab = bodyWithoutLeadContext.match(ZH_COLLAB_PREFIX);
    const sole = bodyWithoutLeadContext.match(ZH_SOLE_PREFIX);
    const lead = bodyWithoutLeadContext.match(ZH_LEAD_PREFIX);
    const weak = bodyWithoutLeadContext.match(ZH_NEUTRAL_WEAK_PREFIX);
    if (collab) {
      ownershipTier = 'collaborative';
      ownershipLock = collab[1];
    } else if (sole) {
      ownershipTier = 'sole';
      ownershipLock = sole[1];
    } else if (lead) {
      ownershipTier = 'lead';
      ownershipLock = lead[1];
    } else if (weak) {
      ownershipTier = 'neutral-weak';
      ownershipLock = weak[0];
    }
  }

  const rawClauses = splitClausesPreservingParens(bodyNoEnd, isEn);
  const contextClauses: string[] = [];
  const actionClauses: string[] = [];
  const methodClauses: string[] = [];
  const outcomeClauses: string[] = [];

  for (let i = 0; i < rawClauses.length; i += 1) {
    const clause = rawClauses[i];
    if (isEn) {
      if (i === 0 && EN_CONTEXT_CLAUSE.test(clause) && rawClauses.length > 1) {
        contextClauses.push(clause);
      } else if (EN_OUTCOME_CLAUSE.test(clause)) {
        outcomeClauses.push(clause);
      } else if (i > 0 && EN_METHOD_CLAUSE.test(clause)) {
        methodClauses.push(clause);
      } else if (i > 0 && (METRIC_REGEX.test(clause) || extractNumericClaims(clause).length > 0)) {
        outcomeClauses.push(clause);
      } else {
        actionClauses.push(clause);
      }
    } else if (
      i === 0 &&
      ZH_CONTEXT_CLAUSE.test(clause) &&
      rawClauses.length > 1 &&
      !/负责|参与|协助|配合|主导|重构|优化|构建|设计|开发/.test(clause)
    ) {
      contextClauses.push(clause);
    } else if (i > 0 && ZH_OUTCOME_CLAUSE.test(clause)) {
      outcomeClauses.push(clause);
    } else if (i > 0 && ZH_METHOD_CLAUSE.test(clause)) {
      // Split embedded outcome inside a method clause e.g. "用索引优化将查询耗时从 800ms 降到 120ms"
      const splitIdx = clause.search(/(?:将|使|实现|达成|让)/);
      if (splitIdx >= 3 && (METRIC_REGEX.test(clause.slice(splitIdx)) || /降|提|缩短|压降|速度/.test(clause.slice(splitIdx)))) {
        methodClauses.push(clause.slice(0, splitIdx).trim());
        outcomeClauses.push(clause.slice(splitIdx).trim());
      } else {
        methodClauses.push(clause);
      }
    } else if (i > 0 && (METRIC_REGEX.test(clause) || extractNumericClaims(clause).length > 0)) {
      outcomeClauses.push(clause);
    } else if (
      i > 0 &&
      /^(?:改了|调整|优化|增加|新增|编写|搭建|重构|排查|梳理)/.test(clause) &&
      outcomeClauses.length === 0 &&
      i < rawClauses.length - 1
    ) {
      methodClauses.push(clause);
    } else {
      actionClauses.push(clause);
    }
  }

  // If English single clause contains "by/using ... to cut/reduce ...", split cleanly
  if (isEn && rawClauses.length === 1 && actionClauses.length === 1) {
    const single = actionClauses[0];
    const toOutcome = single.match(/^(.+?)\s+(to\s+(?:cut|reduce|improve|boost|increase|save)\s+.+)$/i);
    if (toOutcome) {
      actionClauses[0] = toOutcome[1].trim();
      outcomeClauses.push(toOutcome[2].trim());
    }
  }

  return {
    cleanedOriginal,
    isEn,
    ownershipTier,
    ownershipLock,
    contextClauses,
    actionClauses,
    methodClauses,
    outcomeClauses,
    hasExistingMetric:
      METRIC_REGEX.test(cleanedOriginal) || extractNumericClaims(cleanedOriginal).length > 0,
  };
}

function finalizeCandidate(params: {
  style: LocalRewriteStyle;
  label: string;
  rewrittenText: string;
  fallbackSafeText: string;
  rationale: string;
  originalNormalized: string;
  factAnswers: string[];
  techStack?: string[];
}): MultiStyleLocalCandidate {
  let finalText = params.rewrittenText;
  let audit = verifyEditedCandidate(params.originalNormalized, finalText, params.factAnswers, {
    techStack: params.techStack,
  });

  // Never allow an accidental ownership escalation to escape into UI candidates
  if (
    audit.warnings.some((w) => w.code === 'OWNERSHIP_ESCALATION') &&
    params.fallbackSafeText &&
    params.fallbackSafeText !== finalText
  ) {
    finalText = params.fallbackSafeText;
    audit = verifyEditedCandidate(params.originalNormalized, finalText, params.factAnswers, {
      techStack: params.techStack,
    });
  }

  return {
    style: params.style,
    label: params.label,
    rewrittenText: finalText,
    rationale: params.rationale,
    charDelta: finalText.length - params.originalNormalized.length,
    diffTokens: computeReadableDiff(params.originalNormalized, finalText),
    riskClean: audit.passed,
  };
}

/**
 * Generates 3 genuinely differentiated, zero-API-Key conservative rewrite candidates:
 * - impact-xyz: Outcome-frontloaded XYZ version
 * - method-car: Challenge-Method-Result CAR/STAR depth version
 * - concise-onepage: Filler-stripped one-page compact version
 * Strictly enforces ownership lock (never escalates 参与/协助/配合/participated) and Risk Guard verification.
 */
export function buildMultiStyleLocalRewrites(params: {
  bulletText: string;
  targetProfile?: TargetProfile;
  techStack?: string[];
  verifiedFacts?: VerifiedFact[];
  bulletId?: string;
  targetScope?: FactTargetScope;
  doc?: ResumeDocument;
  locale?: ResumeLocale;
}): MultiStyleLocalCandidate[] {
  const originalNormalized = normalizeBulletPreservingDecimal(params.bulletText || '');
  if (!originalNormalized) {
    return [];
  }

  const slots = parseBulletClauseSlots(originalNormalized, params.locale);
  const { isEn, ownershipTier } = slots;
  const isCollaborative = ownershipTier === 'collaborative';

  const factAnswers = resolveCoachScopedFactAnswers({
    verifiedFacts: params.verifiedFacts,
    targetScope: params.targetScope,
    bulletId: params.bulletId,
    doc: params.doc,
  });
  const boundFactPhrase = findMatchingVerifiedFactPhrase(
    factAnswers,
    slots.cleanedOriginal,
    isEn
  );
  const unusedStack = findUnusedSafeTechStack(params.techStack, slots.cleanedOriginal);

  // Safe baseline text (strips placeholders & pure filler without changing ownership)
  const safeBaseline = ensureTerminalPunctuation(
    isEn
      ? stripEnProcessFiller(slots.cleanedOriginal.replace(/[。.!?！？]+$/, ''))
      : stripZhProcessFiller(slots.cleanedOriginal.replace(/[。.!?！？]+$/, '')),
    isEn
  );

  if (isEn) {
    const primaryAction = slots.actionClauses[0] || slots.cleanedOriginal.replace(/[.!?]+$/, '');
    const cleanAction = isCollaborative
      ? stripEnProcessFiller(primaryAction)
      : upgradeEnNeutralWeakOpening(primaryAction);
    const extraActions = slots.actionClauses.slice(1).map(stripEnProcessFiller);
    const methods = slots.methodClauses.map(stripEnProcessFiller);
    const outcomes = [
      ...slots.outcomeClauses.map(stripEnProcessFiller),
      ...(boundFactPhrase ? [boundFactPhrase] : []),
    ];

    // 1. Impact-First XYZ
    let impactParts: string[];
    if (outcomes.length > 0) {
      const outcomeStr = outcomes.join(', ');
      const methodTail =
        methods.length > 0 || extraActions.length > 0
          ? ` (${[...extraActions, ...methods].join('; ')})`
          : '';
      impactParts = [`${cleanAction}, ${outcomeStr}${methodTail}`];
    } else if (unusedStack.length > 0) {
      impactParts = [`${cleanAction} with ${unusedStack.join(' & ')}`];
    } else {
      const restructured = cleanAction
        .replace(/^((?:Participated in|Assisted in|Helped with))\s+the\s+(.+?)\s+of\s+/i, '$1 $2 for ')
        .replace(/\bdeveloping and maintaining the\s+/i, 'delivering and maintaining ');
      impactParts = [
        restructured !== cleanAction
          ? restructured
          : [cleanAction, ...extraActions, ...methods].join(', '),
      ];
    }
    const impactText = ensureTerminalPunctuation(impactParts.join(', '), true);

    // 2. Method Depth CAR
    let methodTextRaw: string;
    if (methods.length > 0 && outcomes.length > 0) {
      const ctxPrefix = slots.contextClauses.length > 0 ? `${slots.contextClauses[0]}, ` : '';
      methodTextRaw = `${ctxPrefix}${cleanAction}, ${[...extraActions, ...methods].join(', ')}, ${outcomes.join(', ')}`;
    } else if (outcomes.length > 0) {
      methodTextRaw = `${cleanAction} through structured execution, ${outcomes.join(', ')}`;
    } else if (unusedStack.length > 0) {
      methodTextRaw = `Using ${unusedStack.join(' & ')}, ${cleanAction.charAt(0).toLowerCase()}${cleanAction.slice(1)}`;
    } else {
      const flipped = cleanAction.match(
        /^(Participated in|Assisted (?:in|with)|Helped (?:with|in)|Supported|Contributed to)\s+(?:developing\s+and\s+maintaining|developing|building)?\s*(?:the\s+)?(.+)$/i
      );
      methodTextRaw = flipped
        ? `For ${flipped[2]}, ${flipped[1].toLowerCase()} core implementation`
        : `${cleanAction} with end-to-end engineering focus`;
    }
    const methodText = ensureTerminalPunctuation(methodTextRaw, true);

    // 3. Concise One-Page
    const conciseCore = [cleanAction, ...extraActions, ...methods, ...outcomes]
      .join(', ')
      .replace(/\bthe\s+(?=[A-Za-z])/gi, '')
      .replace(/\bon a daily basis\b/gi, 'daily')
      .replace(/\bdaily\s+(?=maintenance|development)/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    const conciseText = ensureTerminalPunctuation(conciseCore || safeBaseline, true);

    return [
      finalizeCandidate({
        style: 'impact-xyz',
        label: 'Impact-First',
        rewrittenText: impactText,
        fallbackSafeText: safeBaseline,
        rationale: boundFactPhrase
          ? 'Front-loads verified metric fact while preserving exact contribution scope.'
          : 'Leads with concrete deliverable and measurable outcome in XYZ order.',
        originalNormalized,
        factAnswers,
        techStack: params.techStack,
      }),
      finalizeCandidate({
        style: 'method-car',
        label: 'Method Depth',
        rewrittenText: methodText,
        fallbackSafeText: safeBaseline,
        rationale: isCollaborative
          ? 'Clarifies engineering method chain while locking collaborative scope.'
          : 'Highlights challenge-to-method causal structure using strong Tier-0 verbs.',
        originalNormalized,
        factAnswers,
        techStack: params.techStack,
      }),
      finalizeCandidate({
        style: 'concise-onepage',
        label: 'Concise One-Page',
        rewrittenText: conciseText,
        fallbackSafeText: safeBaseline,
        rationale: 'Strips filler phrases to save line space without dropping facts or numbers.',
        originalNormalized,
        factAnswers,
        techStack: params.techStack,
      }),
    ];
  }

  // Chinese multi-style deterministic rewrite
  const rawAction = slots.actionClauses[0] || slots.cleanedOriginal.replace(/[。.!?！？]+$/, '');
  const cleanAction = isCollaborative
    ? tightenZhCollaborativeClause(rawAction)
    : upgradeZhNeutralWeakOpening(rawAction);
  const extraActions = slots.actionClauses
    .slice(1)
    .map((c) => (ZH_COLLAB_PREFIX.test(c) ? tightenZhCollaborativeClause(c) : stripZhProcessFiller(c)));
  const cleanedMethods = slots.methodClauses.map(stripZhProcessFiller).filter(Boolean);
  const cleanedOutcomes = [
    ...slots.outcomeClauses.map(stripZhProcessFiller).filter(Boolean),
    ...(boundFactPhrase ? [boundFactPhrase] : []),
  ];
  const cleanedContext = slots.contextClauses.map(stripZhProcessFiller).filter(Boolean);

  // Style A: impact-xyz (结果前置版)
  let impactRaw: string;
  if (cleanedOutcomes.length > 0) {
    const outcomeJoin = cleanedOutcomes.join('，');
    const methodDetails = [...extraActions, ...cleanedMethods.map(compactZhMethodPhrase)].filter(Boolean);
    const methodNote = methodDetails.length > 0 ? `（基于${methodDetails.join('，')}）` : '';
    impactRaw = `${cleanAction}，${outcomeJoin}${methodNote}`;
  } else {
    const voAction = restructureZhVoClause(rawAction, isCollaborative);
    const extras = [...extraActions, ...cleanedMethods].filter(Boolean);
    if (extras.length > 0) {
      impactRaw = `${voAction}，${extras.join('，')}`;
    } else if (unusedStack.length > 0) {
      impactRaw = `${voAction}（基于 ${unusedStack.join(' / ')}）`;
    } else if (voAction !== cleanAction) {
      impactRaw = voAction;
    } else {
      impactRaw = cleanAction.replace(/的(?=开发|维护|优化|重构|测试|治理|搭建|执行)/, '');
    }
  }
  const impactText = ensureTerminalPunctuation(impactRaw, false);

  // Style B: method-car (方法纵深版)
  let methodRaw: string;
  if (cleanedMethods.length > 0 && cleanedOutcomes.length > 0) {
    const ctxLead = cleanedContext.length > 0 ? `${cleanedContext[0]}，` : '';
    const methodFormatted = cleanedMethods
      .map((m) => (/^(?:通过|基于|采用|引入|借助|利用|依托)/.test(m) ? m : `采用${m}`))
      .join('，');
    const actionChain = [cleanAction, ...extraActions].filter(Boolean).join('并');
    methodRaw = `${ctxLead}${actionChain}，${methodFormatted}，最终${cleanedOutcomes.join('，').replace(/^最终/, '')}`;
  } else if (cleanedOutcomes.length > 0) {
    const methodStack = unusedStack.length > 0 ? `结合 ${unusedStack.join('、')} 落地实施，` : '';
    methodRaw = `${cleanedContext.length > 0 ? `${cleanedContext[0]}，` : ''}${cleanAction}，${methodStack}${cleanedOutcomes.join('，')}`;
  } else {
    const objectMatch = cleanAction.match(
      /^(参与|协助|配合|辅助|帮助|协同|构建|重构|优化|治理|推动|落地|主导|统筹|牵头|设计|搭建|开发|维护)(.+)$/
    );
    if (objectMatch) {
      const verb = objectMatch[1];
      const obj = objectMatch[2].replace(/^的/, '').trim();
      const tailMatch = obj.match(/^(.+?)(?:的)?(开发与维护|开发|维护|优化|重构|治理|测试|执行与数据整理|执行|搭建)$/);
      if (tailMatch && tailMatch[1].length >= 2) {
        const stackHint = unusedStack.length > 0 ? `基于 ${unusedStack.join('、')} ` : '';
        methodRaw = `面向${tailMatch[1]}，${stackHint}${verb}${tailMatch[2]}`;
      } else if (unusedStack.length > 0) {
        methodRaw = `基于 ${unusedStack.join('、')}，${cleanAction}`;
      } else {
        methodRaw = `围绕${obj}，${verb}落地与持续推进`;
        // Ensure zero fabricated nouns if collaborative; keep strict original wording:
        if (isCollaborative) {
          methodRaw = `面向${obj}，${verb}日常推进与落地`;
        }
      }
    } else {
      methodRaw =
        unusedStack.length > 0
          ? `基于 ${unusedStack.join('、')}，${cleanAction}`
          : [cleanAction, ...extraActions, ...cleanedMethods].filter(Boolean).join('，');
    }
  }
  const methodText = ensureTerminalPunctuation(methodRaw, false);

  // Style C: concise-onepage (极简省行版)
  const conciseParts = [
    compactZhConciseClause(cleanAction),
    ...extraActions.map(compactZhConciseClause),
    ...cleanedMethods.map(compactZhConciseClause),
    ...cleanedOutcomes.map(compactZhConciseClause),
  ].filter(Boolean);
  let conciseRaw = conciseParts.join('，');
  // Further tighten redundant connectors & particles without touching numeric comparators
  conciseRaw = conciseRaw
    .replace(/(?<=[\u4e00-\u9fff])的(?=开发|维护|优化|重构|搭建|治理|测试|执行|排查|整理|改造|升级)/g, '')
    .replace(/，使(?=(?:查询|接口|首屏|页面|系统|核心|平均|P99|LCP))/g, '，')
    .replace(/，通过(?=[\u4e00-\u9fffA-Za-z])/g, '，以')
    .replace(/，采用(?=[\u4e00-\u9fffA-Za-z])/g, '，以');

  // Ensure concise style is never longer than original unless bound verifiedFact wasn't in original
  if (
    conciseRaw.length >= originalNormalized.length &&
    boundFactPhrase &&
    cleanedOutcomes.length === 1
  ) {
    // Keep one-page concise focused strictly on tightening the existing bullet
    conciseRaw = [
      compactZhConciseClause(cleanAction),
      ...extraActions.map(compactZhConciseClause),
      ...cleanedMethods.map(compactZhConciseClause),
    ]
      .filter(Boolean)
      .join('，')
      .replace(/(?<=[\u4e00-\u9fff])的(?=开发|维护|优化|重构|搭建|治理|测试|执行|排查|整理|改造|升级)/g, '');
  }
  const conciseText = ensureTerminalPunctuation(conciseRaw || safeBaseline, false);

  return [
    finalizeCandidate({
      style: 'impact-xyz',
      label: '结果前置版',
      rewrittenText: impactText,
      fallbackSafeText: safeBaseline,
      rationale: boundFactPhrase
        ? '已融合该条目已核实量化事实，并将核心交付结果前置锚定。'
        : cleanedOutcomes.length > 0
          ? '保留原有职责边界，将核心产出与量化结果前置，手段后置凝练。'
          : '清理过程套话并将动作与核心交付直述前置，适合高扫读效率场景。',
      originalNormalized,
      factAnswers,
      techStack: params.techStack,
    }),
    finalizeCandidate({
      style: 'method-car',
      label: '方法纵深版',
      rewrittenText: methodText,
      fallbackSafeText: safeBaseline,
      rationale: isCollaborative
        ? '突出「场景 → 工程/方法抓手 → 结果」因果链，严格锁定协作边界不越权。'
        : '强化「场景痛点 → 方法抓手 → 闭环结果」纵深结构，采用 Tier 0 专业执行动词。',
      originalNormalized,
      factAnswers,
      techStack: params.techStack,
    }),
    finalizeCandidate({
      style: 'concise-onepage',
      label: '极简省行版',
      rewrittenText: conciseText,
      fallbackSafeText: safeBaseline,
      rationale: '无损脱水过程壳子与冗余虚词，保留全部技术栈与真实数字，助力一页纸控行。',
      originalNormalized,
      factAnswers,
      techStack: params.techStack,
    }),
  ];
}

/* -------------------------------------------------------------------------- */
/*  Wave 3 · Two-Stage STAR/XYZ Evidence Slot Micro-Diagnosis                 */
/* -------------------------------------------------------------------------- */

const ZH_SCALE_SIGNAL_REGEX =
  /(?:高并发|并发|海量|大规模|峰值|日活|月活|DAU|MAU|QPS|TPS|RPS|千万级|百万级|十万级|万级|亿级|多端|多租户|跨部门|跨团队|跨产线|跨业务线|全链路|复杂约束|\d+(?:\.\d+)?\s*(?:万|亿|千)?\+?\s*(?:条产线|条业务线|个模块|个组件|个服务|个节点|个接口|个页面|台|家|名|人|用户|客户|门店|端|SKU|实例|集群))/i;

const EN_SCALE_SIGNAL_REGEX =
  /\b(?:high[- ]concurrency|large[- ]scale|multi[- ]tenant|cross[- ]functional|multi[- ]region|enterprise[- ]wide|peak\s+(?:load|traffic|qps|tps)|dau|mau|qps|tps|rps|\d+(?:[.,]\d+)?[kKmMbB]?\+?\s*(?:users?|clients?|customers?|teams?|engineers?|developers?|modules?|components?|services?|nodes?|instances?|product\s+lines?|endpoints?|pages?|regions?|requests?|queries|stores?))\b/i;

const ZH_MECHANISM_SIGNAL_REGEX =
  /(?:通过|基于|采用|引入|借助|依托|利用|自研|设计并落地|重构.+?(?:链路|管线|架构|机制)|实现.+?(?:解析器|状态机|调度器|引擎|管线)|缓存|索引|分片|异步|幂等|熔断|降级|限流|状态机|虚拟列表|虚拟滚动|虚拟化|代码分割|路由分包|分包|预取|预压缩|流水线|脚手架|Monorepo|AST|Schema|Web\s*Worker|Worker|SSE|WebSocket|RAG|微调|蒸馏|量化|特征工程|归因|漏斗|分层|SOP|自动化脚本|容灾|读写分离|池化|零拷贝)/i;

const EN_MECHANISM_SIGNAL_REGEX =
  /\b(?:by\s+\w+ing|via\s+\w+|leveraging|implementing|engineering|re-?architect\w*|decoupl\w*|caching|cache|indexing|sharding|async\w*|idempoten\w*|circuit[- ]breaker|fallback|rate[- ]limit\w*|state[- ]machine|virtualiz\w*|code[- ]splitting|prefetch\w*|pipeline|monorepo|schema|worker|streaming|sse|rag|fine[- ]tun\w*|distill\w*|funnel|cohort|automation|sop|read[- ]replica|pooling)\b/i;

const ZH_OUTCOME_METRIC_SIGNAL_REGEX =
  /(?:(?:由|从)\s*\d.+?(?:降至|降到|缩短至|压降至|提至|提升至|提高到)\s*\d|(?:提升|提高|降低|下降|缩短|压降|减少|节省|提速|增长)\s*[+-]?\d|(?:\bP9[059]|\bP50|\bLCP|\bINP|\bFCP|\bTTFT|\bSLA|\bROI|\bAUC|\bF1).{0,16}\d|(?:通过率|成功率|准确率|召回率|覆盖率|留存率?|转化率?|可用性|崩溃率|报错率|故障率|交付周期|耗时|延迟).{0,14}\d|零故障)/i;

const EN_OUTCOME_METRIC_SIGNAL_REGEX =
  /\b(?:from\s+\d.+?\bto\s+\d|(?:reduced|cut|lowered|improved|lifted|increased|boosted|shortened|saved|accelerated)\b[^.]{0,36}\d|(?:\bp9[059]|\bp50|\blcp|\binp|\bsla|\broi|\bauc|\bf1)\b[^.]{0,18}\d|\d+(?:\.\d+)?%\s*(?:reduction|drop|lift|increase|improvement|faster|uptime|sla|coverage|accuracy|conversion|retention)|\d+(?:\.\d+)?x\s*(?:faster|growth|speedup)|zero\s+(?:sev-?\w+\s+)?(?:incidents?|downtime|outages?))\b/i;

function buildEvidenceSlotCapsules(
  slot: EvidenceSlotType,
  roleCategory: RoleCategory | undefined,
  isEn: boolean
): EvidenceMicroCapsule[] {
  const isBusinessRole =
    roleCategory === 'product' ||
    roleCategory === 'operations' ||
    roleCategory === 'management' ||
    roleCategory === 'general-business' ||
    roleCategory === 'general-function';

  if (slot === 'scale') {
    if (isEn) {
      return [
        {
          id: 'slot-scale-volume',
          slot: 'scale',
          label: isBusinessRole ? 'User / business scale' : 'Traffic / concurrency tier',
          promptPrefix: isBusinessRole ? 'Business & user scale: ' : 'System & traffic scale: ',
          placeholder: isBusinessRole
            ? 'Enter real user tier, client segments, or org scope'
            : 'Enter real peak load, request volume, or data tier',
          suggestedDimension: 'scale',
          suggestedMode: 'single-scale',
        },
        {
          id: 'slot-scale-scope',
          slot: 'scale',
          label: 'Modules / product lines',
          promptPrefix: 'Coverage scope: ',
          placeholder: 'Specify real modules, services, or product lines covered',
          suggestedDimension: 'scale',
          suggestedMode: 'single-scale',
        },
        {
          id: 'slot-scale-constraint',
          slot: 'scale',
          label: 'Constraint / bottleneck',
          promptPrefix: 'Core constraint: ',
          placeholder: 'Describe real SLA pressure, legacy coupling, or tight deadline',
        },
      ];
    }
    return [
      {
        id: 'slot-scale-volume',
        slot: 'scale',
        label: isBusinessRole ? '用户/业务量级' : '并发/流量量级',
        promptPrefix: isBusinessRole ? '用户与业务规模：' : '业务与流量规模：',
        placeholder: isBusinessRole
          ? '填写真实服务客群、业务盘子或协同团队范围'
          : '填写真实峰值并发、请求体量或数据规模',
        suggestedDimension: 'scale',
        suggestedMode: 'single-scale',
      },
      {
        id: 'slot-scale-scope',
        slot: 'scale',
        label: '覆盖模块/产线',
        promptPrefix: '覆盖系统范围：',
        placeholder: '填写实际覆盖的核心模块、服务或业务线范围',
        suggestedDimension: 'scale',
        suggestedMode: 'single-scale',
      },
      {
        id: 'slot-scale-constraint',
        slot: 'scale',
        label: '极端约束背景',
        promptPrefix: '场景核心约束：',
        placeholder: '填写高负载、历史耦合或紧迫交付等真实约束背景',
      },
    ];
  }

  if (slot === 'mechanism') {
    if (isEn) {
      return [
        {
          id: 'slot-mech-arch',
          slot: 'mechanism',
          label: isBusinessRole ? 'Core strategy / workflow' : 'Architecture / core scheme',
          promptPrefix: isBusinessRole ? 'Workflow mechanism: ' : 'Technical approach: ',
          placeholder: isBusinessRole
            ? 'Describe real funnel redesign, SOP, or experimentation workflow'
            : 'Describe real caching, async pipeline, sharding, or decoupling scheme',
        },
        {
          id: 'slot-mech-automation',
          slot: 'mechanism',
          label: 'Tooling / guardrails',
          promptPrefix: 'Engineering mechanism: ',
          placeholder: 'Describe real validation pipeline, automation script, or monitoring gate',
        },
        {
          id: 'slot-mech-ownership',
          slot: 'mechanism',
          label: 'Personal ownership',
          promptPrefix: 'Personal contribution: ',
          placeholder: 'Clarify exact decisions, modules, or deliverables you personally executed',
        },
      ];
    }
    return [
      {
        id: 'slot-mech-arch',
        slot: 'mechanism',
        label: isBusinessRole ? '核心策略/SOP机制' : '核心架构/技术机制',
        promptPrefix: isBusinessRole ? '业务推进机制：' : '核心技术方案：',
        placeholder: isBusinessRole
          ? '填写实际落地的分层运营、漏斗改版或标准化流程机制'
          : '填写实际采用的缓存、异步、分片、状态机或解耦方案',
      },
      {
        id: 'slot-mech-automation',
        slot: 'mechanism',
        label: '工程/自动化防线',
        promptPrefix: '关键工程机制：',
        placeholder: '填写实际搭建的校验管线、自动化脚本或监控兜底机制',
      },
      {
        id: 'slot-mech-ownership',
        slot: 'mechanism',
        label: '个人主导边界',
        promptPrefix: '个人核心动作：',
        placeholder: '写明本人独立设计、排障或拍板交付的具体环节',
      },
    ];
  }

  // impact
  if (isEn) {
    return [
      {
        id: 'slot-impact-latency',
        slot: 'impact',
        label: isBusinessRole ? 'Conversion / growth delta' : 'Latency / cycle change',
        promptPrefix: isBusinessRole ? 'Business outcome: ' : 'Latency or cycle change: ',
        placeholder: isBusinessRole
          ? 'Enter real before/after conversion, retention, or cycle shift'
          : 'Enter real before/after latency, build time, or response cycle',
        suggestedDimension: 'efficiency',
        suggestedMode: 'before-after',
      },
      {
        id: 'slot-impact-quality',
        slot: 'impact',
        label: 'Stability / error drop',
        promptPrefix: 'Quality & stability outcome: ',
        placeholder: 'Enter real incident reduction, pass rate, or SLA improvement',
        suggestedDimension: 'quality',
        suggestedMode: 'before-after',
      },
      {
        id: 'slot-impact-cost',
        slot: 'impact',
        label: 'Hours / cost saved',
        promptPrefix: 'Efficiency or cost impact: ',
        placeholder: 'Enter real manual hours saved, bundle shrink, or infra reduction',
        suggestedDimension: 'cost',
        suggestedMode: 'before-after',
      },
    ];
  }

  return [
    {
      id: 'slot-impact-latency',
      slot: 'impact',
      label: isBusinessRole ? '转化/留存真实变化' : '耗时或延迟变化',
      promptPrefix: isBusinessRole ? '核心业务结果：' : '性能耗时变化：',
      placeholder: isBusinessRole
        ? '填写改造前后真实的转化率、留存或交付周期对比'
        : '填写改造前后真实的接口延迟、构建耗时或处理周期对比',
      suggestedDimension: 'efficiency',
      suggestedMode: 'before-after',
    },
    {
      id: 'slot-impact-quality',
      slot: 'impact',
      label: '稳定性或准确率变化',
      promptPrefix: '质量稳定结果：',
      placeholder: '填写故障率下降、解析通过率或测试覆盖率真实结果',
      suggestedDimension: 'quality',
      suggestedMode: 'before-after',
    },
    {
      id: 'slot-impact-cost',
      slot: 'impact',
      label: '工时或成本节省',
      promptPrefix: '效率或成本收益：',
      placeholder: '填写人工工时缩短、包体积瘦身或资源开销真实降幅',
      suggestedDimension: 'cost',
      suggestedMode: 'before-after',
    },
  ];
}

/**
 * Pure deterministic 2-stage evidence slot diagnosis:
 * Evaluates whether a bullet covers (1) complexity/scale, (2) concrete mechanism/action,
 * and (3) verifiable outcome impact, returning missingSlots and zero-hallucination micro-capsules
 * (strictly 0 preset fake numbers).
 */
export function diagnoseBulletEvidenceSlots(
  bulletText: string,
  roleCategory?: RoleCategory,
  locale?: 'zh-CN' | 'en-US'
): BulletEvidenceSlotDiagnosis {
  const raw = (bulletText || '').trim();
  const inferredLocale: 'zh-CN' | 'en-US' =
    locale ?? (/^[A-Za-z0-9]/.test(raw) && !/[\u4e00-\u9fff]/.test(raw) ? 'en-US' : 'zh-CN');
  const isEn = inferredLocale === 'en-US';
  const cleaned = stripUnfilledPlaceholders(normalizeBulletPreservingDecimal(raw));
  const parsed = parseBulletClauseSlots(raw, inferredLocale);

  const hasScale =
    Boolean(cleaned) &&
    (ZH_SCALE_SIGNAL_REGEX.test(cleaned) ||
      EN_SCALE_SIGNAL_REGEX.test(cleaned) ||
      (parsed.contextClauses.length > 0 &&
        /(?:瓶颈|痛点|挑战|复杂|高负载|峰值|耦合|碎片化|bottleneck|constraint|legacy|fragmented|spike)/i.test(
          parsed.contextClauses.join(' ')
        )));

  const hasMechanism =
    Boolean(cleaned) &&
    (parsed.methodClauses.length > 0 ||
      ZH_MECHANISM_SIGNAL_REGEX.test(cleaned) ||
      EN_MECHANISM_SIGNAL_REGEX.test(cleaned));

  const hasImpact =
    Boolean(cleaned) &&
    (ZH_OUTCOME_METRIC_SIGNAL_REGEX.test(cleaned) ||
      EN_OUTCOME_METRIC_SIGNAL_REGEX.test(cleaned) ||
      (parsed.outcomeClauses.length > 0 &&
        METRIC_REGEX.test(parsed.outcomeClauses.join(' '))));

  const scaleStatus: EvidenceSlotStatus = {
    slot: 'scale',
    label: isEn ? 'Complexity & Scale' : '复杂度与规模',
    present: hasScale,
    reason: hasScale
      ? isEn
        ? 'Covers system scale, coverage scope, or constraint context.'
        : '已交代业务量级、覆盖范围或约束背景。'
      : isEn
        ? 'Missing system scale, concurrency, user volume, or constraint context.'
        : '缺少系统量级、业务规模、并发或约束背景。',
    capsules: buildEvidenceSlotCapsules('scale', roleCategory, isEn),
  };

  const mechanismStatus: EvidenceSlotStatus = {
    slot: 'mechanism',
    label: isEn ? 'Core Mechanism' : '机制与动作',
    present: hasMechanism,
    reason: hasMechanism
      ? isEn
        ? 'Includes concrete technical approach or execution mechanism.'
        : '已体现具体技术方案、工程机制或推进动作。'
      : isEn
        ? 'Stays at high-level duty wording without concrete technical/workflow mechanism.'
        : '仅停留在常规职责描述，缺少具体技术方案或流程机制。',
    capsules: buildEvidenceSlotCapsules('mechanism', roleCategory, isEn),
  };

  const impactStatus: EvidenceSlotStatus = {
    slot: 'impact',
    label: isEn ? 'Verifiable Impact' : '结果口径',
    present: hasImpact,
    reason: hasImpact
      ? isEn
        ? 'Backed by verifiable outcome metrics.'
        : '已包含可验证的量化结果口径。'
      : isEn
        ? 'Missing verifiable outcome metrics (latency, throughput, error rate, cost, or cycle).'
        : '缺少可验证结果口径（耗时、吞吐、成本、转化、故障率或交付周期）。',
    capsules: buildEvidenceSlotCapsules('impact', roleCategory, isEn),
  };

  const slotList: EvidenceSlotStatus[] = [scaleStatus, mechanismStatus, impactStatus];
  const missingSlots = slotList.filter((s) => !s.present).map((s) => s.slot);

  return {
    bulletText: raw,
    locale: inferredLocale,
    allComplete: missingSlots.length === 0,
    missingSlots,
    slots: {
      scale: scaleStatus,
      mechanism: mechanismStatus,
      impact: impactStatus,
    },
    slotList,
  };
}
