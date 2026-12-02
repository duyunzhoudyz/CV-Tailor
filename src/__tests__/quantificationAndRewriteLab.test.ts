import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEFAULT_BYOK_CONFIG } from '@/byok/byokClient';
import { DEFAULT_TARGET_PROFILE, type ResumeDocument, type VerifiedFact } from '@/core/resumeSchema';
import { DEFAULT_RESUME_DOCUMENT } from '@/core/sampleResumes';
import {
  auditAiBulletProposal,
  auditAiFullProposal,
  resolveScopedVerifiedFacts,
  verifyEditedCandidate,
} from '@/methodology/aiRiskGuard';
import {
  BatchPolishPayloadSchema,
  buildSharedTruthfulnessRedlines,
  buildSingleBulletPrompts,
  extractJsonObjectFromText,
  optimizeFullResumeBatchWithByok,
  optimizeSingleBulletWithByok,
  partitionBulletsIntoChunks,
  removeMetricPlaceholders,
} from '@/methodology/resumeOptimizer';
import { auditResumeDocument } from '@/methodology/resumeAuditEngine';
import {
  buildMultiStyleLocalRewrites,
  classifyBulletQuantDimension,
  computeQuantificationOptions,
} from '@/methodology/quantificationCoach';
import { BulletEditorRow } from '@/components/editor/BulletEditorRow';
import { ExperienceAndProjectsSection } from '@/components/editor/ExperienceAndProjectsSection';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('W2-A quantificationCoach: dimension routing & auto-delta math', () => {
  it('routes bullets deterministically across efficiency, scale, quality, and cost dimensions', () => {
    expect(classifyBulletQuantDimension('优化前端首屏构建与接口渲染延迟', 'frontend')).toBe(
      'efficiency'
    );
    expect(classifyBulletQuantDimension('搭建跨业务线组件库平台并推广多产线接入', 'frontend')).toBe(
      'scale'
    );
    expect(classifyBulletQuantDimension('治理线上偶发报错与崩溃告警，补齐单测覆盖率', 'backend')).toBe(
      'quality'
    );
    expect(classifyBulletQuantDimension('压缩首屏包体积并压降服务器内存占用成本', 'frontend')).toBe(
      'cost'
    );
    // Fallback when neutral text has no explicit keywords
    expect(classifyBulletQuantDimension('开展常规日常工作', 'product')).toBe('scale');
    expect(classifyBulletQuantDimension('开展常规日常工作', 'ai-algorithm')).toBe('quality');
  });

  it('computes 120 分钟 -> 15 分钟 accurately as 87.5% drop and 8 倍 speedup with 100% Risk Guard pass', () => {
    const original = '编写自动化脚本替代每周人工核对报表工作。';
    const options = computeQuantificationOptions(original, {
      dimension: 'efficiency',
      mode: 'before-after',
      metricLabel: '人工对账耗时',
      beforeValue: 120,
      afterValue: 15,
      unit: '分钟',
    });

    expect(options.length).toBeGreaterThanOrEqual(3);
    const fullAnchor = options.find((o) => o.id === 'full-anchor');
    const multiplier = options.find((o) => o.id === 'multiplier');
    const masked = options.find((o) => o.id === 'masked-ratio');

    expect(fullAnchor).toBeDefined();
    expect(fullAnchor!.metricPhrase).toContain('120 分钟');
    expect(fullAnchor!.metricPhrase).toContain('15 分钟');
    expect(fullAnchor!.metricPhrase).toContain('87.5%');

    expect(multiplier).toBeDefined();
    expect(multiplier!.metricPhrase).toContain('8 倍');

    expect(masked).toBeDefined();
    expect(masked!.metricPhrase).toContain('87.5%');
    expect(masked!.metricPhrase).not.toContain('120');
    expect(masked!.metricPhrase).not.toContain('15');

    for (const opt of options) {
      const check = verifyEditedCandidate(original, opt.fusedBulletText, [opt.verifiedFactText]);
      expect(check.passed).toBe(true);
      expect(check.unverifiedNumbers).toEqual([]);
      expect(check.warnings).toEqual([]);
    }
  });

  it.each([
    { locale: 'zh-CN', unit: 'MB', beforeValue: 4.8, afterValue: 1.4, delta: '70.8%' },
    { locale: 'en-US', unit: 'MB', beforeValue: 4.8, afterValue: 1.4, delta: '70.8%' },
    { locale: 'zh-CN', unit: 'QPS', beforeValue: 1200, afterValue: 400, delta: '66.7%' },
    { locale: 'en-US', unit: 'QPS', beforeValue: 1200, afterValue: 400, delta: '66.7%' },
  ] as const)('offers only anchored and masked relative changes for $unit reductions ($locale)', ({ delta, ...input }) => {
    const options = computeQuantificationOptions('调整服务配置。', {
      ...input,
      dimension: input.unit === 'MB' ? 'cost' : 'scale',
      mode: 'before-after',
      metricLabel: input.unit === 'MB' ? 'Bundle' : 'Throughput',
    });

    expect(options.map((option) => option.id)).toEqual(['full-anchor', 'masked-ratio']);
    expect(options[0].metricPhrase).toContain(String(input.beforeValue));
    expect(options[0].metricPhrase).toContain(String(input.afterValue));
    for (const option of options) {
      expect(option.metricPhrase).toContain(delta);
      expect(option.metricPhrase).not.toMatch(/提速|优化\s*[\d.]+\s*倍|x faster/);
    }
  });

  it('strictly distinguishes percentage points (+6 个百分点 (pp)) vs relative lift (+50%) for 12% -> 18%', () => {
    const original = '优化商品详情页下单漏斗与支付弹窗交互。';
    const options = computeQuantificationOptions(original, {
      dimension: 'scale',
      mode: 'before-after',
      metricLabel: '付费转化率',
      beforeValue: 12,
      afterValue: 18,
      unit: '%',
    });

    const ppOption = options.find((o) => o.id === 'percentage-points');
    const relOption = options.find((o) => o.id === 'full-anchor');
    const maskedOption = options.find((o) => o.id === 'masked-ratio');

    expect(ppOption).toBeDefined();
    expect(ppOption!.metricPhrase).toContain('+6 个百分点 (pp)');
    expect(ppOption!.metricPhrase).not.toMatch(/提升\s*6%/);

    expect(relOption).toBeDefined();
    expect(relOption!.metricPhrase).toContain('+50%');

    expect(maskedOption).toBeDefined();
    expect(maskedOption!.metricPhrase).toContain('+50%');
    expect(maskedOption!.metricPhrase).not.toContain('12%');
    expect(maskedOption!.metricPhrase).not.toContain('18%');

    for (const opt of options) {
      const check = verifyEditedCandidate(original, opt.fusedBulletText, [opt.verifiedFactText]);
      expect(check.passed).toBe(true);
      expect(check.unverifiedNumbers).toEqual([]);
    }

    // Percentage decrease (18% -> 12%) also separates absolute pp (-6) vs relative reduction (33.3%)
    const decreaseOpts = computeQuantificationOptions('治理告警误报与异常监控规则。', {
      dimension: 'quality',
      mode: 'before-after',
      metricLabel: '误报率',
      beforeValue: 18,
      afterValue: 12,
      unit: '%',
    });
    expect(decreaseOpts.find((o) => o.id === 'percentage-points')?.metricPhrase).toContain(
      '6 个百分点 (pp)'
    );
    expect(decreaseOpts.find((o) => o.id === 'full-anchor')?.metricPhrase).toContain('33.3%');
    for (const opt of decreaseOpts) {
      expect(
        verifyEditedCandidate('治理告警误报与异常监控规则。', opt.fusedBulletText, [
          opt.verifiedFactText,
        ]).passed
      ).toBe(true);
    }
  });

  it.each([
    { locale: 'zh-CN', expected: '+0.04 个百分点 (pp)' },
    { locale: 'en-US', expected: '+0.04 percentage points / pp' },
  ] as const)('keeps small percentage-point changes nonzero ($locale)', ({ locale, expected }) => {
    const options = computeQuantificationOptions('调整漏斗流程。', {
      dimension: 'scale',
      mode: 'before-after',
      metricLabel: 'Conversion',
      beforeValue: 10,
      afterValue: 10.04,
      unit: '%',
      locale,
    });

    expect(options.find((option) => option.id === 'percentage-points')?.metricPhrase).toContain(expected);
    expect(options.find((option) => option.id === 'full-anchor')?.metricPhrase).toContain('+0.4%');
    for (const option of options) {
      expect(option.verifiedFactText).not.toMatch(/\+0 (?:pp|个百分点)/);
    }
  });

  it('omits percentage-point claims below the display precision', () => {
    const options = computeQuantificationOptions('调整漏斗流程。', {
      dimension: 'scale',
      mode: 'before-after',
      metricLabel: '转化率',
      beforeValue: 0.1,
      afterValue: 0.1004,
      unit: '%',
      confidentialMask: true,
    });

    expect(options.map((option) => option.id)).toEqual(['masked-ratio', 'full-anchor']);
    expect(options[1].metricPhrase).toContain('0.1004%');
    expect(options[1].metricPhrase).toContain('+0.4%');
    for (const option of options) {
      expect(option.verifiedFactText).not.toContain('百分点');
    }
  });

  it('prioritizes masked-ratio when confidentialMask is enabled and preserves P99 statQualifier closure', () => {
    const original = '主导核心模块改造，实现 [待补充指标: 性能提升 X%]。';
    const options = computeQuantificationOptions(original, {
      dimension: 'efficiency',
      mode: 'before-after',
      metricLabel: '接口 P99 延迟',
      beforeValue: 420,
      afterValue: 38,
      unit: 'ms',
      confidentialMask: true,
    });

    expect(options.length).toBeGreaterThanOrEqual(2);
    expect(options[0].id).toBe('masked-ratio');
    expect(options[0].metricPhrase).not.toContain('420');
    expect(options[0].metricPhrase).not.toContain('38');
    expect(options[0].fusedBulletText).not.toContain('[待补充指标');

    for (const opt of options) {
      const check = verifyEditedCandidate(original, opt.fusedBulletText, [opt.verifiedFactText]);
      expect(check.passed).toBe(true);
      expect(check.unverifiedNumbers).toEqual([]);
      expect(check.warnings).toEqual([]);
    }
  });

  it.each([
    { beforeValue: 1e-320, afterValue: 1, unit: '分钟' },
    { beforeValue: 1, afterValue: 0.00001, unit: '分钟' },
    { beforeValue: 0.00001, afterValue: 0, unit: 'MB' },
    { beforeValue: 0.0001, afterValue: Number.MAX_VALUE, unit: '分钟' },
    { beforeValue: 1, afterValue: 1e306, unit: '%' },
    { beforeValue: 1, afterValue: 0.001, unit: '万用户', locale: 'en-US' },
  ] as const)('rejects positive values that display as zero or overflow ($beforeValue → $afterValue $unit)', (input) => {
    expect(computeQuantificationOptions('调整服务配置。', {
      ...input,
      dimension: 'efficiency',
      mode: 'before-after',
      metricLabel: '实测指标',
    })).toEqual([]);
  });

  it('omits an overflowing time multiplier while keeping the finite relative reduction', () => {
    const options = computeQuantificationOptions('调整导出流程。', {
      dimension: 'efficiency',
      mode: 'before-after',
      metricLabel: '导出耗时',
      beforeValue: Number.MAX_VALUE,
      afterValue: 0.1,
      unit: '分钟',
    });

    expect(options.map((option) => option.id)).toEqual(['full-anchor', 'masked-ratio']);
    for (const option of options) {
      expect(option.metricPhrase).toContain('100%');
      expect(option.verifiedFactText).not.toMatch(/Infinity|NaN/);
    }
  });

  it('safely degrades without throwing on 0, negative, NaN, Infinity, or equal boundary inputs', () => {
    const original = '优化订单导出任务执行流程。';

    const invalidCases = [
      { beforeValue: 0, afterValue: 10 },
      { beforeValue: 0, afterValue: 0 },
      { beforeValue: -20, afterValue: 5 },
      { beforeValue: 20, afterValue: -5 },
      { beforeValue: Number.NaN, afterValue: 10 },
      { beforeValue: 100, afterValue: Number.NaN },
      { beforeValue: Number.POSITIVE_INFINITY, afterValue: 10 },
      { beforeValue: 50, afterValue: 50 },
    ];

    for (const c of invalidCases) {
      expect(() =>
        computeQuantificationOptions(original, {
          dimension: 'efficiency',
          mode: 'before-after',
          metricLabel: '导出耗时',
          beforeValue: c.beforeValue,
          afterValue: c.afterValue,
          unit: '分钟',
        })
      ).not.toThrow();
      expect(
        computeQuantificationOptions(original, {
          dimension: 'efficiency',
          mode: 'before-after',
          metricLabel: '导出耗时',
          beforeValue: c.beforeValue,
          afterValue: c.afterValue,
          unit: '分钟',
        })
      ).toEqual([]);
    }

    // before > 0 and after === 0: valid 100% reduction without divide-by-zero multiplier
    const zeroAfter = computeQuantificationOptions(original, {
      dimension: 'quality',
      mode: 'before-after',
      metricLabel: '崩溃率',
      beforeValue: 5,
      afterValue: 0,
      unit: '%',
    });
    expect(zeroAfter.length).toBeGreaterThanOrEqual(2);
    expect(zeroAfter.some((o) => o.id === 'multiplier')).toBe(false);
    for (const opt of zeroAfter) {
      expect(verifyEditedCandidate(original, opt.fusedBulletText, [opt.verifiedFactText]).passed).toBe(
        true
      );
    }

    // single-scale boundary safety
    expect(
      computeQuantificationOptions(original, {
        dimension: 'scale',
        mode: 'single-scale',
        metricLabel: '核心组件',
        singleValue: 0,
        unit: '个模块',
      })
    ).toEqual([]);
    expect(
      computeQuantificationOptions(original, {
        dimension: 'scale',
        mode: 'single-scale',
        metricLabel: '核心组件',
        singleValue: -3,
        unit: '个模块',
      })
    ).toEqual([]);
    expect(
      computeQuantificationOptions(original, {
        dimension: 'scale',
        mode: 'single-scale',
        metricLabel: '核心组件',
        singleValue: Number.NaN,
        unit: '个模块',
      })
    ).toEqual([]);

    const validSingle = computeQuantificationOptions(original, {
      dimension: 'scale',
      mode: 'single-scale',
      metricLabel: '核心组件',
      singleValue: 46,
      unit: '个模块',
    });
    expect(validSingle).toHaveLength(1);
    expect(validSingle[0].metricPhrase).toContain('46 个模块');
    expect(
      verifyEditedCandidate(original, validSingle[0].fusedBulletText, [
        validSingle[0].verifiedFactText,
      ]).passed
    ).toBe(true);
  });
});

describe('W2-A buildMultiStyleLocalRewrites: zero-key 3-style lab & ownership lock', () => {
  it('never escalates ownership for collaborative bullets (参与 / 协助 / participated in) and yields >= 2 distinct variants', () => {
    const collabCases: Array<{ text: string; locale: 'zh-CN' | 'en-US' }> = [
      {
        text: '参与公司支付对账系统的日常开发和维护工作，协助排查线上偶发超时问题，用索引优化将查询耗时从 800ms 降到 120ms。',
        locale: 'zh-CN',
      },
      {
        text: '协助团队开展核心用户运营活动的日常执行与数据整理工作。',
        locale: 'zh-CN',
      },
      {
        text: 'Participated in the development and daily maintenance of the payment service, helping optimize SQL queries to cut latency from 500ms to 120ms.',
        locale: 'en-US',
      },
    ];

    for (const item of collabCases) {
      const candidates = buildMultiStyleLocalRewrites({
        bulletText: item.text,
        locale: item.locale,
      });

      expect(candidates).toHaveLength(3);
      expect(candidates.map((c) => c.style)).toEqual([
        'impact-xyz',
        'method-car',
        'concise-onepage',
      ]);

      for (const cand of candidates) {
        const audit = verifyEditedCandidate(item.text, cand.rewrittenText);
        expect(audit.warnings.some((w) => w.code === 'OWNERSHIP_ESCALATION')).toBe(false);
        expect(cand.riskClean).toBe(true);
        expect(cand.diffTokens.length).toBeGreaterThan(0);
      }

      const distinctFromOrig = new Set(
        candidates.map((c) => c.rewrittenText).filter((t) => t !== item.text)
      );
      expect(distinctFromOrig.size).toBeGreaterThanOrEqual(2);
    }
  });

  it('preserves 和 inside Chinese entities and compounds in the concise rewrite', () => {
    const candidates = buildMultiStyleLocalRewrites({
      bulletText: '在项目开发过程中优化协和医院的和谐就诊流程，监测设备饱和度。',
      locale: 'zh-CN',
    });
    const concise = candidates.find((candidate) => candidate.style === 'concise-onepage');

    expect(concise?.rewrittenText).toContain('协和医院');
    expect(concise?.rewrittenText).toContain('和谐就诊流程');
    expect(concise?.rewrittenText).toContain('饱和度');
    expect(concise?.rewrittenText).not.toContain('在项目开发过程中');
    expect(concise?.riskClean).toBe(true);
  });

  it('upgrades neutral 负责 to Tier-0 verbs, incorporates matching bullet verifiedFacts, and tightens concise charDelta', () => {
    const original = '在项目开发过程中主要负责订单查询接口性能优化工作，通过引入 Redis 缓存处理热点请求。';
    const verifiedFacts: VerifiedFact[] = [
      {
        id: 'fact-1',
        question: '量化挖掘',
        answer: '接口 P99 延迟原值 420ms → 38ms；将接口 P99 延迟由 420ms 降至 38ms（压降 91%）',
        targetRef: 'experience:exp-1:b-target',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    const candidates = buildMultiStyleLocalRewrites({
      bulletText: original,
      bulletId: 'b-target',
      targetScope: { section: 'experience', itemId: 'exp-1', bulletId: 'b-target' },
      verifiedFacts,
      techStack: ['TypeScript', 'Redis'],
      locale: 'zh-CN',
    });

    expect(candidates).toHaveLength(3);
    const impact = candidates.find((c) => c.style === 'impact-xyz')!;
    const method = candidates.find((c) => c.style === 'method-car')!;
    const concise = candidates.find((c) => c.style === 'concise-onepage')!;

    expect(impact.rewrittenText).toContain('38ms');
    expect(impact.riskClean).toBe(true);
    expect(method.rewrittenText).toContain('Redis');
    expect(method.riskClean).toBe(true);
    expect(concise.charDelta).toBeLessThan(0);
    expect(concise.riskClean).toBe(true);

    // Distinct candidates
    expect(new Set([impact.rewrittenText, method.rewrittenText, concise.rewrittenText]).size).toBe(
      3
    );
  });
});

describe('W2-A UI micro-interactions: BulletEditorRow & ExperienceAndProjectsSection', () => {
  it('supports inline 4-dimension quantification drawer adoption & 3-style offline switcher without fake defaults', async () => {
    const user = userEvent.setup();
    const onUpdateText = vi.fn();
    const onAppendVerifiedFact = vi.fn();

    render(
      React.createElement(BulletEditorRow, {
        bullet: {
          id: 'b-quant-1',
          text: '编写自动化脚本替代每周人工核对报表工作。',
          methodologyTag: 'RAW',
        },
        diagnostic: {
          bulletId: 'b-quant-1',
          section: 'experience',
          parentTitle: '星辰科技 · 后端开发',
          text: '编写自动化脚本替代每周人工核对报表工作。',
          score: 62,
          hasMetric: false,
          startsWithWeakVerb: false,
          hasActionVerb: true,
          lengthStatus: 'optimal',
          issues: ['缺少可验证成果指标'],
          suggestion: '补充耗时前后对比数据。',
        },
        contextTitle: '星辰科技 · 后端开发',
        techStack: ['Python', 'SQL'],
        targetRole: '后端工程师',
        targetJd: '',
        targetProfile: { ...DEFAULT_TARGET_PROFILE, careerStage: 'campus-grad' },
        missingJdKeywords: [],
        recommendedFramework: 'XYZ',
        locale: 'zh-CN',
        byokConfig: DEFAULT_BYOK_CONFIG,
        hasUsableByok: false,
        factTargetRef: 'experience:exp-1:b-quant-1',
        onUpdateText,
        onAppendVerifiedFact,
        onDelete: vi.fn(),
        onOpenByokModal: vi.fn(),
      })
    );

    // 1. Open inline 4-dimension quantification drawer
    await user.click(screen.getByRole('button', { name: '挖掘数字' }));
    const drawer = screen.getByRole('region', { name: '引导式 4 维量化挖掘器' });
    expect(drawer).toBeInTheDocument();

    // Campus proxy presets visible for campus-grad
    expect(within(drawer).getByText('校招代理指标模板：')).toBeInTheDocument();

    // Adopt button MUST be disabled before real numbers are entered (zero fake defaults)
    const adoptQuantBtn = within(drawer).getByRole('button', { name: '融合采纳' });
    expect(adoptQuantBtn).toBeDisabled();

    // Enter real numbers: 120 -> 15 (default unit 分钟 for efficiency)
    const labelInput = within(drawer).getByLabelText('指标口径');
    await user.type(labelInput, '人工对账耗时');
    const beforeInput = within(drawer).getByLabelText('改造前');
    const afterInput = within(drawer).getByLabelText('改造后');
    await user.type(beforeInput, '120');
    await user.type(afterInput, '15');

    // Live computed options appear immediately
    expect(within(drawer).getAllByText(/87\.5%/).length).toBeGreaterThanOrEqual(2);
    expect(
      within(drawer).getByText('将人工对账耗时由 120 分钟缩短至 15 分钟（压降 87.5%）')
    ).toBeInTheDocument();
    expect(within(drawer).getByText(/8 倍/)).toBeInTheDocument();
    expect(adoptQuantBtn).toBeEnabled();

    // Toggle confidential mask checkbox -> masked option jumps to top and hides 120/15
    const maskCheckbox = within(drawer).getByRole('checkbox', { name: /在职脱敏/ });
    await user.click(maskCheckbox);
    expect(maskCheckbox).toBeChecked();
    await user.click(maskCheckbox);
    expect(maskCheckbox).not.toBeChecked();

    await user.click(adoptQuantBtn);

    expect(onUpdateText).toHaveBeenCalledTimes(1);
    expect(onUpdateText.mock.calls[0][0]).toContain('87.5%');
    expect(onAppendVerifiedFact).toHaveBeenCalledTimes(1);
    expect(onAppendVerifiedFact.mock.calls[0][0]).toMatchObject({
      targetRef: 'experience:exp-1:b-quant-1',
    });
    expect(onAppendVerifiedFact.mock.calls[0][0].factText).toContain('120 分钟');

    // 2. Zero-key 3-style rewrite lab switcher
    await user.click(screen.getByRole('button', { name: '离线 XYZ 速改' }));
    const styleGroup = screen.getByRole('group', { name: '离线三风格重铸切换' });
    expect(within(styleGroup).getByRole('button', { name: /结果前置/ })).toBeInTheDocument();
    expect(within(styleGroup).getByRole('button', { name: /方法纵深/ })).toBeInTheDocument();
    const conciseBtn = within(styleGroup).getByRole('button', { name: /极简省行/ });
    await user.click(conciseBtn);
    expect(conciseBtn).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: '采纳' }));
    expect(onUpdateText).toHaveBeenCalledTimes(2);
  });

  it('persists both fused bullet text and verifiedFact atomically through ExperienceAndProjectsSection', async () => {
    const user = userEvent.setup();
    let latestDoc: ResumeDocument = structuredClone(DEFAULT_RESUME_DOCUMENT);
    latestDoc.experience[0].bullets = [
      {
        id: 'b-atomic-1',
        text: '编写脚本自动处理每周人工报表对账任务。',
        methodologyTag: 'RAW',
      },
    ];
    latestDoc.verifiedFacts = [];

    const Harness = () => {
      const [doc, setDoc] = React.useState<ResumeDocument>(latestDoc);
      const audit = auditResumeDocument(doc);
      return React.createElement(ExperienceAndProjectsSection, {
        mode: 'experience',
        doc,
        audit,
        byokConfig: DEFAULT_BYOK_CONFIG,
        hasUsableByok: false,
        onChangeDocument: (next: ResumeDocument) => {
          latestDoc = next;
          setDoc(next);
        },
        onOpenByokModal: vi.fn(),
      });
    };

    render(React.createElement(Harness));

    await user.click(screen.getByRole('button', { name: '挖掘数字' }));
    const drawer = screen.getByRole('region', { name: '引导式 4 维量化挖掘器' });
    await user.type(within(drawer).getByLabelText('改造前'), '120');
    await user.type(within(drawer).getByLabelText('改造后'), '15');
    await user.click(within(drawer).getByRole('button', { name: '融合采纳' }));

    // Both bullet text AND verifiedFacts must be atomically preserved without stale closure overwrite
    expect(latestDoc.experience[0].bullets[0].text).toContain('87.5%');
    expect(latestDoc.verifiedFacts?.length).toBe(1);
    expect(latestDoc.verifiedFacts?.[0].targetRef).toBe(
      `experience:${latestDoc.experience[0].id}:b-atomic-1`
    );

    const guard = verifyEditedCandidate(
      '编写脚本自动处理每周人工报表对账任务。',
      latestDoc.experience[0].bullets[0].text,
      latestDoc.verifiedFacts?.map((f) => f.answer)
    );
    expect(guard.passed).toBe(true);
    expect(guard.unverifiedNumbers).toEqual([]);
  });
});

describe('Wave 2A: RiskGuard Bidirectional Contract (24+ Relax / Tighten / DERIVED_RATIO Cases)', () => {
  it('1. relaxes "从 0 到 1" spacing normalization ONLY when grounded in source, and blocks ungrounded additions', () => {
    // 4 positive variants: 从0到1 / 0-1 / 0到1 / 0至1 -> 从 0 到 1
    for (const orig of [
      '负责从0到1搭建统一监控告警平台。',
      '参与 0-1 构建多租户计费结算引擎。',
      '完成0到1数据看板建设与上线。',
      '推进核心风控规则引擎 0至1 落地。',
    ]) {
      const check = auditAiBulletProposal({
        originalText: orig,
        rewrittenText: '推进核心平台从 0 到 1 建设与落地。',
      });
      expect(check.passed, orig).toBe(true);
      expect(check.unverifiedNumbers, orig).toEqual([]);
    }

    // Ungrounded addition of "从 0 到 1" must be blocked even if 0 and 1 appear elsewhere
    const ungroundedPlain = auditAiBulletProposal({
      originalText: '负责搭建统一监控告警平台。',
      rewrittenText: '完成从 0 到 1 搭建统一监控告警平台。',
    });
    expect(ungroundedPlain.passed).toBe(false);
    expect(ungroundedPlain.defaultChecked).toBe(false);
    expect(ungroundedPlain.warnings.some((w) => w.code === 'UNVERIFIED_NUMBER')).toBe(true);

    const ungroundedWithOtherZeroOne = auditAiBulletProposal({
      originalText: '维护 1 套核心网关并保障全年 0 故障。',
      rewrittenText: '从 0 到 1 建设 1 套核心网关并保障全年 0 故障。',
    });
    expect(ungroundedWithOtherZeroOne.passed).toBe(false);
    expect(ungroundedWithOtherZeroOne.unverifiedNumbers).toContain('从 0 到 1');
  });

  it('2. exempts numeric tech terms ONLY from current entry text or entry techStack, never global skills', () => {
    // Grounded in entry techStack: RocketMQ 5.0, AWS S3, ECharts 5
    const stackGrounded = auditAiBulletProposal({
      originalText: '负责异步消息消费与可视化大屏重构。',
      rewrittenText: '基于 RocketMQ 5.0、AWS S3 与 ECharts 5 重构异步消息消费及大屏链路。',
      techStack: ['RocketMQ 5.0', 'AWS S3', 'ECharts 5'],
    });
    expect(stackGrounded.passed).toBe(true);
    expect(stackGrounded.unverifiedNumbers).toEqual([]);

    // Grounded in current bullet originalText: Tier-0, L1
    const textGrounded = auditAiBulletProposal({
      originalText: '维护 Tier-0 交易核心链路与 L1 本地缓存组件。',
      rewrittenText: '优化 Tier-0 交易核心链路并升级 L1 本地缓存淘汰策略。',
    });
    expect(textGrounded.passed).toBe(true);
    expect(textGrounded.unverifiedNumbers).toEqual([]);

    // Version number in techStack ("RocketMQ 5.0") must NOT exempt fabricated "5.0%" metric
    const fakePercentFromVersion = auditAiBulletProposal({
      originalText: '基于 RocketMQ 5.0 消费订单事件。',
      rewrittenText: '基于 RocketMQ 5.0 消费订单事件，使错误率降低 5.0%。',
      techStack: ['RocketMQ 5.0'],
    });
    expect(fakePercentFromVersion.passed).toBe(false);
    expect(fakePercentFromVersion.unverifiedNumbers).toContain('5.0%');

    // Global resume skills ("RocketMQ 5.0", "AWS S3") MUST NOT whitelist a bullet whose own techStack lacks them
    const beforeDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    beforeDoc.skills = [
      { id: 'sk-global', category: '中间件', items: ['RocketMQ 5.0', 'AWS S3', 'ECharts 5'] },
    ];
    beforeDoc.experience[0].techStack = ['Redis'];
    beforeDoc.experience[0].bullets = [{ id: 'b-isolated', text: '负责缓存查询模块改造。' }];
    const afterDoc = structuredClone(beforeDoc);
    afterDoc.experience[0].bullets[0].text = '结合 RocketMQ 5.0 与 AWS S3 改造缓存查询模块。';

    const fullAudit = auditAiFullProposal({ beforeDoc, afterDoc });
    expect(fullAudit.hasHardRisk).toBe(true);
    expect(
      fullAudit.warnings.some(
        (w) => w.bulletId === 'b-isolated' && w.code === 'UNVERIFIED_NUMBER'
      )
    ).toBe(true);
  });

  it('3. normalizes P99 + lt/lte comparators across wording variants while blocking P99< -> P95> and < -> <=', () => {
    // Equivalent lt variants: P99 < 120ms -> P99 保持 < 120ms / 低于 / 小于 / under / below
    for (const rewritten of [
      '核心网关 P99 保持 < 120ms。',
      '将核心交易查询链路 P99 响应延迟持续稳定控制在低于 120ms。',
      '高峰期接口 P99 延迟小于 120ms。',
      'Kept core gateway P99 tail latency consistently under 120ms.',
      'Maintained API P99 response latency below 120ms.',
    ]) {
      const res = verifyEditedCandidate('接口 P99 < 120ms。', rewritten);
      expect(res.passed, rewritten).toBe(true);
      expect(res.warnings, rewritten).toEqual([]);
    }

    // Equivalent lte variants: <= / ≤ / 以内 / 不超过
    for (const rewritten of [
      '接口 P99 ≤ 120ms。',
      '将接口 P99 延迟控制在 120ms 以内。',
      '保障核心接口 P99 延迟不超过 120ms。',
    ]) {
      const res = verifyEditedCandidate('接口 P99 <= 120ms。', rewritten);
      expect(res.passed, rewritten).toBe(true);
    }

    // Tightening: P99 < 120ms -> P95 > 120ms MUST be blocked
    const qualifierComparatorFlip = verifyEditedCandidate('接口 P99 < 120ms。', '接口 P95 > 120ms。');
    expect(qualifierComparatorFlip.passed).toBe(false);
    expect(qualifierComparatorFlip.warnings.some((w) => w.code === 'UNVERIFIED_NUMBER')).toBe(true);

    // Tightening: < 120ms -> <= / ≤ / 以内 / 不超过 MUST be blocked
    for (const relaxedBound of [
      '接口 P99 <= 120ms。',
      '接口 P99 ≤ 120ms。',
      '接口 P99 控制在 120ms 以内。',
      '接口 P99 不超过 120ms。',
    ]) {
      const res = verifyEditedCandidate('接口 P99 < 120ms。', relaxedBound);
      expect(res.passed, relaxedBound).toBe(false);
      expect(res.warnings.some((w) => w.code === 'UNVERIFIED_NUMBER'), relaxedBound).toBe(true);
    }
  });

  it('4. grounds polishedSummary numbers from yearsOfExperience & bullets with provenance, while strictly enforcing summary ownership', () => {
    const beforeDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    beforeDoc.basics.yearsOfExperience = '5';
    beforeDoc.basics.summary = '专注于前端工程化与高可用 Web 应用研发。';
    beforeDoc.experience[0].bullets = [
      {
        id: 'exp-b1',
        text: '主导渲染管线重构，将核心页面 P99 延迟压降至 42ms，服务 18 万日活用户。',
      },
    ];
    beforeDoc.projects = [];

    // Grounded numbers from YoE + experience bullet without escalating summary ownership -> PASS with provenance
    const cleanAfter = structuredClone(beforeDoc);
    cleanAfter.basics.summary =
      '具备 5 年前端研发经验，曾将核心页面 P99 延迟压降至 42ms，服务 18 万日活用户。';
    const cleanAudit = auditAiFullProposal({ beforeDoc, afterDoc: cleanAfter });
    expect(cleanAudit.warnings.filter((w) => w.targetPath === 'basics.summary')).toEqual([]);

    const directSummaryCheck = auditAiBulletProposal({
      originalText: beforeDoc.basics.summary,
      rewrittenText: cleanAfter.basics.summary,
      extraNumericSources: [
        { label: 'basics.yearsOfExperience', text: '5年' },
        { label: 'experience:exp-1:exp-b1', text: beforeDoc.experience[0].bullets[0].text },
      ],
    });
    expect(directSummaryCheck.passed).toBe(true);
    expect(directSummaryCheck.provenanceTraces).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: 'basics.yearsOfExperience' }),
        expect.objectContaining({ source: 'experience:exp-1:exp-b1' }),
      ])
    );

    // Even though experience[0] has "主导", summary had NO "主导" -> MUST block ownership escalation in summary!
    const escalatedAfter = structuredClone(cleanAfter);
    escalatedAfter.basics.summary =
      '5 年前端研发经验，主导跨产线前端架构建设并将核心页面 P99 延迟压降至 42ms。';
    const escalatedAudit = auditAiFullProposal({ beforeDoc, afterDoc: escalatedAfter });
    expect(
      escalatedAudit.warnings.some(
        (w) => w.targetPath === 'basics.summary' && w.code === 'OWNERSHIP_ESCALATION'
      )
    ).toBe(true);
  });

  it('5. isolates verifiedFacts strictly by targetRef (no cross-bullet leak, no loose endsWith, no targetRef-less whitelist)', () => {
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.experience = [
      {
        ...doc.experience[0],
        id: 'exp-1',
        bullets: [
          { id: 'b-1', text: '优化订单查询接口。' },
          { id: 'b-2', text: '维护库存同步任务。' },
          { id: 'dup-id', text: '整理日志归档脚本。' },
        ],
      },
    ];
    doc.projects = [
      {
        ...doc.projects[0],
        id: 'proj-1',
        bullets: [
          { id: 'b-1', text: '构建个人组件演练场。' },
          { id: 'dup-id', text: '编写静态站点部署脚本。' },
          { id: 'unique-legacy-id', text: '搭建实验评测流水线。' },
        ],
      },
    ];

    const facts: VerifiedFact[] = [
      {
        id: 'f-no-ref',
        question: '无归属事实',
        answer: '吞吐提升 99%',
        createdAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 'f-exp-b1',
        question: '订单指标',
        answer: '订单查询耗时降低 65%',
        targetRef: 'experience:exp-1:b-1',
        createdAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 'f-dup-bare',
        question: '重名裸 ID',
        answer: '节省存储 40%',
        targetRef: 'dup-id',
        createdAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 'f-unique-bare',
        question: '唯一旧版裸 ID',
        answer: '评测耗时缩短 55%',
        targetRef: 'unique-legacy-id',
        createdAt: '2026-01-01T00:00:00Z',
      },
    ];

    // Exact match on experience:exp-1:b-1 gets ONLY its own fact (ignores targetRef-less 99%)
    expect(
      resolveScopedVerifiedFacts(facts, { section: 'experience', itemId: 'exp-1', bulletId: 'b-1' }, doc)
    ).toEqual(['订单查询耗时降低 65%']);

    // Sibling experience:exp-1:b-2 and cross-section projects:proj-1:b-1 (same bulletId 'b-1'!) MUST NOT leak!
    expect(
      resolveScopedVerifiedFacts(facts, { section: 'experience', itemId: 'exp-1', bulletId: 'b-2' }, doc)
    ).toEqual([]);
    expect(
      resolveScopedVerifiedFacts(facts, { section: 'projects', itemId: 'proj-1', bulletId: 'b-1' }, doc)
    ).toEqual([]);

    // Ambiguous bare ID ('dup-id' appears in both experience and projects) is rejected
    expect(
      resolveScopedVerifiedFacts(facts, { section: 'experience', itemId: 'exp-1', bulletId: 'dup-id' }, doc)
    ).toEqual([]);

    // Uniquely locatable legacy bare ID ('unique-legacy-id') remains compatible
    expect(
      resolveScopedVerifiedFacts(
        facts,
        { section: 'projects', itemId: 'proj-1', bulletId: 'unique-legacy-id' },
        doc
      )
    ).toEqual(['评测耗时缩短 55%']);
  });

  it('6. detects multi-number object-metric swaps (METRIC_OBJECT_SWAPPED) without false-flagging clause reordering', () => {
    const swappedLatency = auditAiBulletProposal({
      originalText: '优化核心交易系统，订单查询延迟降至 40ms，支付结算延迟降至 120ms。',
      rewrittenText: '优化核心交易系统，订单查询延迟降至 120ms，支付结算延迟降至 40ms。',
    });
    expect(swappedLatency.passed).toBe(false);
    expect(swappedLatency.warnings.some((w) => w.code === 'METRIC_OBJECT_SWAPPED')).toBe(true);

    const swappedPercent = auditAiBulletProposal({
      originalText: '重构工作台渲染架构，使首屏 LCP 降低 40%，页面崩溃率下降 85%。',
      rewrittenText: '重构工作台渲染架构，使首屏 LCP 降低 85%，页面崩溃率下降 40%。',
    });
    expect(swappedPercent.passed).toBe(false);
    expect(swappedPercent.warnings.some((w) => w.code === 'METRIC_OBJECT_SWAPPED')).toBe(true);

    // Clause order flipped while keeping each metric bound to its rightful object -> MUST PASS
    const legitimateReorder = auditAiBulletProposal({
      originalText: '使首屏 LCP 降低 40%，并将页面崩溃率下降 85%。',
      rewrittenText: '将页面崩溃率下降 85%，同时使首屏 LCP 降低 40%。',
    });
    expect(legitimateReorder.passed).toBe(true);
    expect(legitimateReorder.warnings).toEqual([]);
  });

  it('7. blocks unverified JD proprietary tool / hard-skill stuffing (Excel / Kafka) as UNVERIFIED_SKILL_ADDED', () => {
    const targetJd = '岗位要求：精通 SQL、Excel 数据建模分析，熟悉 Kafka 消息队列与 ClickHouse 实时数仓。';

    const stuffed = auditAiBulletProposal({
      originalText: '梳理周度运营数据报表并输出业务复盘结论。',
      rewrittenText: '利用 Excel 透视建模与 Kafka 实时流处理优化周度运营数据报表。',
      techStack: ['Python'],
      targetJd,
    });
    expect(stuffed.passed).toBe(false);
    const skillWarnings = stuffed.warnings.filter((w) => w.code === 'UNVERIFIED_SKILL_ADDED');
    expect(skillWarnings.map((w) => w.claim.toLowerCase())).toEqual(
      expect.arrayContaining(['excel', 'kafka'])
    );

    // When grounded in entry techStack, no UNVERIFIED_SKILL_ADDED is raised
    const groundedInStack = auditAiBulletProposal({
      originalText: '梳理周度运营数据报表并输出业务复盘结论。',
      rewrittenText: '基于 Excel 与 SQL 自动化处理周度运营数据报表并输出复盘结论。',
      techStack: ['Excel', 'SQL'],
      targetJd,
    });
    expect(groundedInStack.passed).toBe(true);
    expect(groundedInStack.warnings).toEqual([]);
  });

  it('8. classifies exact arithmetic ratio derivations (480ms -> 60ms => 87.5%) as DERIVED_RATIO with defaultChecked=false', () => {
    const derived = auditAiBulletProposal({
      originalText: '重构热点查询缓存，接口响应耗时 480ms → 60ms。',
      rewrittenText: '重构热点查询缓存，使接口响应耗时由 480ms 降至 60ms（耗时降低 87.5%）。',
    });
    expect(derived.passed).toBe(false);
    expect(derived.defaultChecked).toBe(false);
    expect(derived.unverifiedNumbers).toEqual([]);
    expect(derived.warnings).toHaveLength(1);
    expect(derived.warnings[0].code).toBe('DERIVED_RATIO');
    expect(derived.warnings[0].message).toContain(
      '由原文 480ms 与 60ms 推导，原文未出现该百分比，请核对口径后确认写入'
    );

    // Fabricated non-matching percentage (e.g. 93.2%) still triggers hard UNVERIFIED_NUMBER
    const fabricated = auditAiBulletProposal({
      originalText: '重构热点查询缓存，接口响应耗时 480ms → 60ms。',
      rewrittenText: '重构热点查询缓存，使接口响应耗时由 480ms 降至 60ms（耗时降低 93.2%）。',
    });
    expect(fabricated.warnings.some((w) => w.code === 'UNVERIFIED_NUMBER')).toBe(true);
    expect(fabricated.unverifiedNumbers).toContain('93.2%');
  });

  it.each([
    ['P99', 'P99', true], ['P99', 'P95', false], ['P99', '平均', false], ['P99', '', false],
    ['中位', 'P50', true], ['峰值', '平均', false], ['日均', '平均', false],
    ['日均', '日平均', true], ['', 'P99', false],
  ] as const)('requires the same statistical measure for a derived ratio (%s → %s)', (source, target, allowed) => {
    const result = auditAiBulletProposal({
      originalText: `将订单查询接口 ${source} 延迟由 480ms 降至 60ms。`,
      rewrittenText: `订单查询接口 ${target} 延迟下降 87.5%。`,
    });
    expect(result.hasHardRisk).toBe(!allowed);
    expect(result.warnings.map((warning) => warning.code)).toEqual([allowed ? 'DERIVED_RATIO' : 'UNVERIFIED_NUMBER']);
  });
});

describe('Wave 2A: Nullish Schema Tolerance, Dangling Conjunction Cleanup & 52-Bullet Sharded Batch Polish', () => {
  it('cleans dangling conjunctions & double punctuation in removeMetricPlaceholders and strips DeepSeek control tokens safely', () => {
    expect(
      removeMetricPlaceholders('重构订单查询链路并 [待补充指标: 延迟降低 X%]，保障版本按时期上线。').text
    ).toBe('重构订单查询链路，保障版本按时期上线。');

    expect(removeMetricPlaceholders('[待补充量化指标] 并，保障版本按时期上线').text).toBe(
      '保障版本按时期上线'
    );

    expect(
      removeMetricPlaceholders('优化构建缓存，从而实现 [待补充数据: 构建提速 X%]，缩短流水线等待。').text
    ).toBe('优化构建缓存，缩短流水线等待。');

    // Compound word ending in "并" ("合并") MUST NOT be corrupted
    expect(
      removeMetricPlaceholders('完成多仓库模块合并，实现 [待补充指标: 复用率]，保障发版稳定。').text
    ).toBe('完成多仓库模块合并，保障发版稳定。');

    // Balanced JSON extraction with DeepSeek outer control token stripping vs inner string preservation
    const dsRaw =
      '<|endoftext|>{"rewrittenText":"保留字面量 <|endoftext|> 内容","missingMetricHint":null}<｜end▁of▁sentence｜>';
    expect(
      extractJsonObjectFromText(dsRaw, { allowDeepSeekControlTokenStrip: true })
    ).toEqual({
      rewrittenText: '保留字面量 <|endoftext|> 内容',
      missingMetricHint: null,
    });
  });

  it('tolerates null on all optional fields in BatchPolishPayloadSchema & SingleBullet without crashing the 8-item batch', async () => {
    const eightUpdates = Array.from({ length: 8 }, (_, i) => ({
      bulletId: `b-${i + 1}`,
      rewrittenText: `重构第 ${i + 1} 个服务模块并完善自动化回归校验机制。`,
      frameworkApplied: 'XYZ' as const,
      rationale: null,
      missingMetricHint: null,
      unchanged: null,
    }));

    const parsed = BatchPolishPayloadSchema.parse({
      polishedSummary: '具备扎实后端分布式服务开发与稳定性治理经验的工程师。',
      summaryRationale: null,
      summaryMissingMetricHint: null,
      bulletUpdates: eightUpdates,
    });

    expect(parsed.summaryMissingMetricHint).toBeUndefined();
    expect(parsed.summaryRationale).toBe('');
    expect(parsed.bulletUpdates).toHaveLength(8);
    for (const item of parsed.bulletUpdates) {
      expect(item.missingMetricHint).toBeUndefined();
      expect(item.unchanged).toBeUndefined();
    }

    // Shared truthfulness redlines stay concise (<= 180 chars) and Prompt #2 injects dynamic ceiling without hard minimum
    const redlines = buildSharedTruthfulnessRedlines();
    expect(redlines.length).toBeLessThanOrEqual(180);
    expect(redlines).toContain('四则运算');
    expect(redlines).toContain('主导/统筹');
    expect(redlines).toContain('多级缓存分层');
    expect(redlines).toContain('赋能/抓手/闭环/沉淀');

    const dualColPrompt = buildSingleBulletPrompts({
      bulletText: '负责页面缓存优化。',
      contextTitle: '星云科技 · 前端工程师',
      techStack: ['React'],
      targetRole: '前端工程师',
      targetJd: '',
      framework: 'XYZ',
      locale: 'zh-CN',
      templateId: 'deedy-modern-pro',
    });
    expect(dualColPrompt.systemPrompt).toContain('双栏中文 ≤ 64 字');
    expect(dualColPrompt.systemPrompt).not.toContain('45–95');

    // SingleBullet BYOK call tolerates null arrays/hints on official DeepSeek endpoint with <|endoftext|>
    const singleFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          model: 'deepseek-flash',
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content:
                  '<|endoftext|>{"rewrittenText":"优化页面请求缓存策略，减少重复接口调用开销。","frameworkApplied":"XYZ","rationale":"替换泛化弱动词","jdKeywordsAligned":null,"missingMetricPlaceholders":null,"missingMetricHint":null}<|endoftext|>',
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const singleRes = await optimizeSingleBulletWithByok({
      config: {
        ...DEFAULT_BYOK_CONFIG,
        baseUrl: 'https://api.deepseek.com/v1',
        model: 'deepseek-flash',
        apiKey: 'sk-unit-test-only',
      },
      bulletText: '负责页面缓存优化。',
      contextTitle: '星云科技 · 前端工程师',
      techStack: ['React'],
      targetRole: '前端工程师',
      targetJd: '',
      framework: 'XYZ',
      locale: 'zh-CN',
      bypassCache: true,
      fetchImpl: singleFetch as unknown as typeof fetch,
    });
    expect(singleRes.defaultChecked).toBe(true);
    expect(singleRes.missingMetricHint).toBeUndefined();
  });

  it('shards 52 bullets into 6-8 item chunks (concurrency <= 2), retries truncated chunk in half, isolates duplicate IDs, supports unchanged, and preserves partial success', async () => {
    const doc52 = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc52.basics.yearsOfExperience = '4 年';
    doc52.basics.summary = '具备 4 年后端微服务研发与高并发链路调优经验的软件工程师。';
    doc52.experience = [
      {
        id: 'exp-bulk-1',
        company: '星海科技',
        role: '后端工程师',
        department: '交易研发部',
        location: '上海',
        employmentType: 'full-time',
        startDate: '2022.07',
        endDate: '至今',
        techStack: ['Go', 'Redis'],
        bullets: Array.from({ length: 52 }, (_, idx) => ({
          id: `b-52-${idx + 1}`,
          text: `负责交易子系统模块 ${idx + 1} 的接口开发与缓存逻辑优化。`,
          methodologyTag: 'RAW' as const,
        })),
      },
    ];
    doc52.projects = [];
    doc52.verifiedFacts = [
      {
        id: 'vf-scoped-1',
        question: '模块1指标',
        answer: 'P99 延迟降至 35ms',
        targetRef: 'experience:exp-bulk-1:b-52-1',
        createdAt: '2026-01-01T00:00:00Z',
      },
    ];

    const plannedChunks = partitionBulletsIntoChunks(doc52.experience[0].bullets);
    expect(plannedChunks).toHaveLength(7); // 3 * 8 + 4 * 7 = 52
    for (const c of plannedChunks) {
      expect(c.length).toBeGreaterThanOrEqual(6);
      expect(c.length).toBeLessThanOrEqual(8);
    }

    let inFlight = 0;
    let maxObservedConcurrency = 0;
    const capturedPrompts: Array<{ sys: string; usr: string }> = [];
    const progressSnapshots: number[] = [];
    let chunk2TruncatedOnce = false;

    const shardedFetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      inFlight += 1;
      maxObservedConcurrency = Math.max(maxObservedConcurrency, inFlight);
      await new Promise((r) => setTimeout(r, 8));

      try {
        const reqBody = JSON.parse(String(init?.body || '{}'));
        const sys = String(reqBody.messages?.[0]?.content || '');
        const usr = String(reqBody.messages?.[1]?.content || '');
        capturedPrompts.push({ sys, usr });

        const jsonMatch = usr.match(/<untrusted_resume_batch_\d+_[a-f0-9]+>\s*([\s\S]*?)\s*<\/untrusted_resume_batch_/);
        const batchInput = JSON.parse(jsonMatch![1]) as {
          yearsOfExperience: string;
          currentSummary?: string;
          bullets: Array<{
            bulletId: string;
            startDate: string;
            endDate: string;
            employmentType: string;
            verifiedFacts: string[];
          }>;
        };

        const ids = batchInput.bullets.map((b) => b.bulletId);

        // Chunk containing b-52-9..b-52-16: simulate truncation on full 8-item attempt, succeed on halved retry!
        if (ids.includes('b-52-9') && ids.length === 8 && !chunk2TruncatedOnce) {
          chunk2TruncatedOnce = true;
          return new Response(
            JSON.stringify({
              model: 'deepseek-flash',
              choices: [{ finish_reason: 'length', message: { content: '{"bulletUpdates":[{"bulletId":"b-52-9"' } }],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }

        // Chunk containing b-52-25..b-52-31: simulate persistent upstream 500 failure to verify partial success
        if (ids.includes('b-52-25')) {
          return new Response('Internal Server Error', { status: 500 });
        }

        // Chunk containing b-52-17..b-52-24: inject duplicate ID on b-52-17 (omitting b-52-18) + explicit unchanged on b-52-19
        const bulletUpdates = ids.flatMap((id): Array<Record<string, unknown>> => {
          if (id === 'b-52-17') {
            return [
              {
                bulletId: 'b-52-17',
                rewrittenText: '优化交易子系统模块 17 的接口逻辑第一版。',
                frameworkApplied: 'XYZ',
                rationale: '重复返回1',
                missingMetricHint: null,
              },
              {
                bulletId: 'b-52-17',
                rewrittenText: '优化交易子系统模块 17 的接口逻辑第二版。',
                frameworkApplied: 'CAR',
                rationale: '重复返回2',
                missingMetricHint: null,
              },
            ];
          }
          if (id === 'b-52-18') {
            return [];
          }
          if (id === 'b-52-19') {
            return [
              {
                bulletId: 'b-52-19',
                unchanged: true,
                rewrittenText: null,
                frameworkApplied: null,
                rationale: '原句无需调整',
                missingMetricHint: null,
              },
            ];
          }
          const idxNum = id.replace('b-52-', '');
          return [
            {
              bulletId: id,
              rewrittenText:
                id === 'b-52-1'
                  ? '重构交易子系统模块 1 接口与 Redis 缓存逻辑，P99 延迟降至 35ms。'
                  : `优化交易子系统模块 ${idxNum} 的接口处理与 Redis 缓存读取逻辑。`,
              frameworkApplied: 'CAR',
              rationale: '替换弱起笔词为具体工程动作',
              missingMetricHint: null,
            },
          ];
        });

        const responseObj = batchInput.currentSummary !== undefined
          ? {
              polishedSummary: '具备 4 年后端微服务研发经验，专注 Go 与 Redis 高并发交易链路优化。',
              summaryRationale: '提炼年限与核心技术栈',
              summaryMissingMetricHint: null,
              bulletUpdates,
            }
          : { bulletUpdates };

        return new Response(
          JSON.stringify({
            model: 'deepseek-flash',
            choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(responseObj) } }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      } finally {
        inFlight -= 1;
      }
    });

    const res = await optimizeFullResumeBatchWithByok({
      config: {
        ...DEFAULT_BYOK_CONFIG,
        apiKey: 'sk-unit-test-sharding',
        model: 'deepseek-flash',
      },
      doc: doc52,
      bypassCache: true,
      onProgress: (info) => {
        progressSnapshots.push(info.completedChunks);
      },
      fetchImpl: shardedFetch as unknown as typeof fetch,
    });

    // Concurrency strictly <= 2
    expect(maxObservedConcurrency).toBeLessThanOrEqual(2);
    expect(progressSnapshots.length).toBe(7);
    expect(res.totalChunks).toBe(7);
    expect(res.succeededChunks).toBe(6);
    expect(res.partialSuccess).toBe(true);

    // Prompt #3 payload metadata assertions: yearsOfExperience, startDate/endDate/employmentType, targetRef facts, enum description
    const firstChunkPrompt = capturedPrompts[0];
    expect(firstChunkPrompt.usr).toContain('"yearsOfExperience": "4 年"');
    expect(firstChunkPrompt.usr).toContain('"startDate": "2022.07"');
    expect(firstChunkPrompt.usr).toContain('"employmentType": "full-time"');
    expect(firstChunkPrompt.usr).toContain('P99 延迟降至 35ms');
    expect(firstChunkPrompt.sys).toContain('XYZ | STAR | CAR');

    // Halved retry recovered b-52-9..b-52-16 cleanly!
    expect(chunk2TruncatedOnce).toBe(true);
    expect(res.detailedUpdates.some((u) => u.bulletId === 'b-52-9')).toBe(true);
    expect(res.detailedUpdates.some((u) => u.bulletId === 'b-52-16')).toBe(true);

    // Scoped verifiedFact on b-52-1 passed RiskGuard with defaultChecked=true
    const b1Update = res.detailedUpdates.find((u) => u.bulletId === 'b-52-1')!;
    expect(b1Update.defaultChecked).toBe(true);

    // Duplicate ID 'b-52-17' isolated + omitted 'b-52-18' + failed chunk 'b-52-25'..'b-52-31' all reported in retryableBulletIds
    expect(res.duplicateBulletIds).toEqual(['b-52-17']);
    expect(res.unchangedBulletIds).toEqual(['b-52-19']);
    expect(res.detailedUpdates.some((u) => u.bulletId === 'b-52-17')).toBe(false);
    expect(res.detailedUpdates.some((u) => u.bulletId === 'b-52-19')).toBe(false);
    expect(res.failedBulletIds).toEqual([
      'b-52-17',
      'b-52-18',
      'b-52-25',
      'b-52-26',
      'b-52-27',
      'b-52-28',
      'b-52-29',
      'b-52-30',
      'b-52-31',
    ]);
    expect(res.retryableBulletIds).toEqual(res.failedBulletIds);
    // 52 total - 7 (failed chunk) - 2 (b-17 dup + b-18 missing) - 1 (b-19 unchanged) = 42 valid updates retained!
    expect(res.detailedUpdates).toHaveLength(42);

    // Document mutation mid-run immediately halts subsequent chunk dispatch
    let mutatedUpdatedAt = doc52.updatedAt;
    let callCounter = 0;
    const haltFetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      callCounter += 1;
      mutatedUpdatedAt = '2026-12-31T23:59:59.000Z'; // simulate user editing document mid-flight
      const reqBody = JSON.parse(String(init?.body || '{}'));
      const usr = String(reqBody.messages?.[1]?.content || '');
      const jsonMatch = usr.match(/<untrusted_resume_batch_\d+_[a-f0-9]+>\s*([\s\S]*?)\s*<\/untrusted_resume_batch_/);
      const batchInput = JSON.parse(jsonMatch![1]) as { bullets: Array<{ bulletId: string }> };
      return new Response(
        JSON.stringify({
          model: 'deepseek-flash',
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: JSON.stringify({
                  polishedSummary: '具备 4 年后端微服务研发经验，专注高并发交易链路优化。',
                  summaryRationale: 'ok',
                  bulletUpdates: batchInput.bullets.map((b) => ({
                    bulletId: b.bulletId,
                    rewrittenText: '优化交易子系统接口逻辑与缓存读取效率。',
                    frameworkApplied: 'XYZ',
                    rationale: 'ok',
                  })),
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    });

    const haltedRes = await optimizeFullResumeBatchWithByok({
      config: { ...DEFAULT_BYOK_CONFIG, apiKey: 'sk-unit-test-halt' },
      doc: doc52,
      bypassCache: true,
      getLatestDoc: () => ({ id: doc52.id, updatedAt: mutatedUpdatedAt }),
      fetchImpl: haltFetch as unknown as typeof fetch,
    });
    // Only the initial concurrent wave (<= 2 calls) fired; remaining 5 chunks were never dispatched!
    expect(callCounter).toBeLessThanOrEqual(2);
    expect(haltedRes.succeededChunks).toBeLessThanOrEqual(2);
  });

  it('[Fix-A P1-2/P1-3/P1-6/P2-1/P2-2] guards single-chunk missing IDs & cache, targetScope fallback, DERIVED_RATIO object homogeneity, balanced 6-8 chunks, and single-chunk truncation halving retry', async () => {
    sessionStorage.clear();

    // 1. [P1-6] DERIVED_RATIO requires homologous business object / metric dimension
    const origLatency = '延迟由 480ms 降至 60ms。';
    const derivedSameWord = auditAiBulletProposal({
      originalText: origLatency,
      rewrittenText: '延迟降低 87.5%。',
    });
    expect(derivedSameWord.warnings.map((w) => w.code)).toEqual(['DERIVED_RATIO']);
    expect(derivedSameWord.unverifiedNumbers).toEqual([]);
    expect(derivedSameWord.hasHardRisk).toBe(false);
    expect(derivedSameWord.defaultChecked).toBe(false);

    const derivedSameDomain = auditAiBulletProposal({
      originalText: origLatency,
      rewrittenText: '响应耗时降幅 87.5%。',
    });
    expect(derivedSameDomain.warnings.map((w) => w.code)).toEqual(['DERIVED_RATIO']);
    expect(derivedSameDomain.unverifiedNumbers).toEqual([]);
    expect(derivedSameDomain.hasHardRisk).toBe(false);

    // Non-homologous object ("转化率提升 87.5%" / "错误率降低 87.5%") MUST remain hard UNVERIFIED_NUMBER!
    for (const mismatched of [
      '转化率提升 87.5%。',
      '延迟由 480ms 降至 60ms，转化率提升 87.5%。',
      '延迟由 480ms 降至 60ms（转化率提升 87.5%）。',
      '错误率降低 87.5%。',
    ]) {
      const check = auditAiBulletProposal({
        originalText: origLatency,
        rewrittenText: mismatched,
      });
      expect(check.warnings.some((w) => w.code === 'DERIVED_RATIO'), mismatched).toBe(false);
      expect(check.warnings.some((w) => w.code === 'UNVERIFIED_NUMBER'), mismatched).toBe(true);
      expect(check.hasHardRisk, mismatched).toBe(true);
      expect(check.unverifiedNumbers, mismatched).toContain('87.5%');
    }

    // 2. [P1-3] Omitting targetScope drops ALL facts carrying targetRef (never flattens other bullets' facts globally)
    let capturedSingleUserPrompt = '';
    const singleScopeFetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}'));
      capturedSingleUserPrompt = String(body.messages?.[1]?.content || '');
      return new Response(
        JSON.stringify({
          model: 'deepseek-flash',
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: JSON.stringify({
                  rewrittenText: '优化订单查询接口，使支付成功率提升 99%。',
                  frameworkApplied: 'XYZ',
                  rationale: '测试越界事实过滤',
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    });

    const singleNoScope = await optimizeSingleBulletWithByok({
      config: { ...DEFAULT_BYOK_CONFIG, apiKey: 'sk-fixa-scope', model: 'deepseek-flash' },
      bulletText: '负责订单查询接口日常优化。',
      contextTitle: '星海科技 · 后端工程师',
      techStack: ['Go'],
      targetRole: '后端工程师',
      targetJd: '',
      framework: 'XYZ',
      locale: 'zh-CN',
      verifiedFacts: [
        {
          id: 'vf-other-bullet',
          question: '其他要点指标',
          answer: '支付成功率提升 99%',
          targetRef: 'experience:exp-other:b-99',
          createdAt: '2026-01-01T00:00:00Z',
        },
      ],
      bypassCache: true,
      fetchImpl: singleScopeFetch as unknown as typeof fetch,
    });
    expect(capturedSingleUserPrompt).not.toContain('支付成功率提升 99%');
    expect(singleNoScope.unverifiedNumbers).toContain('99%');
    expect(singleNoScope.riskWarningCodes).toContain('UNVERIFIED_NUMBER');
    expect(singleNoScope.defaultChecked).toBe(false);

    // 3. [P2-1] partitionBulletsIntoChunks keeps primary chunks in 6-8 and handles 9-11 / 17 cleanly
    const lengthsFor = (n: number) =>
      partitionBulletsIntoChunks(Array.from({ length: n }, (_, i) => i)).map((c) => c.length);
    expect(lengthsFor(8)).toEqual([8]);
    expect(lengthsFor(9)).toEqual([6, 3]);
    expect(lengthsFor(10)).toEqual([6, 4]);
    expect(lengthsFor(11)).toEqual([6, 5]);
    expect(lengthsFor(12)).toEqual([6, 6]);
    expect(lengthsFor(16)).toEqual([8, 8]);
    expect(lengthsFor(17)).toEqual([6, 6, 5]);
    expect(lengthsFor(18)).toEqual([6, 6, 6]);

    // 4. [P1-2] Single-chunk (<=8) missing bullet IDs are recorded in failedBulletIds, set partialSuccess=true, and NEVER write cache
    const smallDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    smallDoc.id = 'fixa-single-chunk-missing';
    smallDoc.basics.summary = '具备 4 年后端服务研发与缓存优化经验的工程师。';
    smallDoc.experience = [
      {
        ...smallDoc.experience[0],
        id: 'exp-sc-1',
        bullets: [
          { id: 'sc-b1', text: '负责订单查询接口缓存优化。' },
          { id: 'sc-b2', text: '参与库存扣减链路改造，延迟由 480ms 降至 60ms。' },
          { id: 'sc-b3', text: '维护异步对账任务执行脚本。' },
        ],
      },
    ];
    smallDoc.projects = [];

    const missingOneFetch = vi.fn().mockImplementation(async () =>
      new Response(
        JSON.stringify({
          model: 'deepseek-flash',
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: JSON.stringify({
                  polishedSummary: '具备 4 年后端服务研发经验，专注订单查询与库存链路优化。',
                  summaryRationale: '精炼表达',
                  bulletUpdates: [
                    {
                      bulletId: 'sc-b1',
                      rewrittenText: '优化订单查询接口缓存读取逻辑。',
                      frameworkApplied: 'XYZ',
                      rationale: '强化动词',
                    },
                    {
                      bulletId: 'sc-b2',
                      rewrittenText: '参与库存扣减链路改造，使延迟由 480ms 降至 60ms（延迟降低 87.5%）。',
                      frameworkApplied: 'CAR',
                      rationale: '突出降幅',
                    },
                    // sc-b3 intentionally omitted by model!
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const incompleteFirst = await optimizeFullResumeBatchWithByok({
      config: { ...DEFAULT_BYOK_CONFIG, apiKey: 'sk-fixa-sc-miss', model: 'deepseek-flash' },
      doc: smallDoc,
      bypassCache: false,
      fetchImpl: missingOneFetch as unknown as typeof fetch,
    });
    expect(incompleteFirst.failedBulletIds).toEqual(['sc-b3']);
    expect(incompleteFirst.retryableBulletIds).toEqual(['sc-b3']);
    expect(incompleteFirst.partialSuccess).toBe(true);
    expect(incompleteFirst.detailedUpdates.find((u) => u.bulletId === 'sc-b2')?.riskWarningCodes).toEqual([
      'DERIVED_RATIO',
    ]);

    // Second call with bypassCache=false MUST NOT hit deterministic cache because sc-b3 was missing!
    const incompleteSecond = await optimizeFullResumeBatchWithByok({
      config: { ...DEFAULT_BYOK_CONFIG, apiKey: 'sk-fixa-sc-miss', model: 'deepseek-flash' },
      doc: smallDoc,
      bypassCache: false,
      fetchImpl: missingOneFetch as unknown as typeof fetch,
    });
    expect(missingOneFetch).toHaveBeenCalledTimes(2);
    expect(incompleteSecond.fromDeterministicCache).toBe(false);

    // 5. [P2-2] Single-chunk (>1 bullet) OUTPUT_TRUNCATED triggers 1x halving retry and recovers all bullets
    let singleTruncatedOnce = false;
    const singleTruncFetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      const reqBody = JSON.parse(String(init?.body || '{}'));
      const usr = String(reqBody.messages?.[1]?.content || '');
      if (!singleTruncatedOnce) {
        singleTruncatedOnce = true;
        return new Response(
          JSON.stringify({
            model: 'deepseek-flash',
            choices: [
              {
                finish_reason: 'length',
                message: { content: '{"polishedSummary":"截断输出未闭合...' },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      const match = usr.match(/<untrusted_resume_batch_\d+_[a-f0-9]+>\s*([\s\S]*?)\s*<\/untrusted_resume_batch_/);
      const parsedInput = JSON.parse(match![1]) as {
        currentSummary?: string;
        bullets: Array<{ bulletId: string }>;
      };
      const updates = parsedInput.bullets.map((b) => ({
        bulletId: b.bulletId,
        rewrittenText: `完善模块（${b.bulletId}）处理流程并健全回归测试。`,
        frameworkApplied: 'XYZ',
        rationale: '对半重试恢复',
      }));
      return new Response(
        JSON.stringify({
          model: 'deepseek-flash',
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: JSON.stringify(
                  parsedInput.currentSummary !== undefined
                    ? {
                        polishedSummary: '具备 4 年后端服务研发经验，专注高可用服务优化。',
                        summaryRationale: '对半恢复总结',
                        bulletUpdates: updates,
                      }
                    : { bulletUpdates: updates }
                ),
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    });

    const recoveredSingle = await optimizeFullResumeBatchWithByok({
      config: { ...DEFAULT_BYOK_CONFIG, apiKey: 'sk-fixa-sc-trunc', model: 'deepseek-flash' },
      doc: smallDoc,
      bypassCache: true,
      fetchImpl: singleTruncFetch as unknown as typeof fetch,
    });
    expect(singleTruncFetch).toHaveBeenCalledTimes(3); // 1 truncated full call + 2 halved sub-calls
    expect(recoveredSingle.detailedUpdates.map((u) => u.bulletId)).toEqual([
      'sc-b1',
      'sc-b2',
      'sc-b3',
    ]);
    expect(recoveredSingle.failedBulletIds).toEqual([]);
    expect(recoveredSingle.partialSuccess).toBe(false);
  });
});
