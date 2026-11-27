import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEFAULT_BYOK_CONFIG } from '@/byok/byokClient';
import { DEFAULT_TARGET_PROFILE, type ResumeDocument, type VerifiedFact } from '@/core/resumeSchema';
import { DEFAULT_RESUME_DOCUMENT } from '@/core/sampleResumes';
import { verifyEditedCandidate } from '@/methodology/aiRiskGuard';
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
