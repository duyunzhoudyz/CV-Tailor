import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  analyzeJdGapWithMaster,
  buildHighlightedSegments,
  containsBoundaryAwareKeyword,
  extractJobMetadataFromJd,
} from '../methodology/jdGapAnalyzer';
import { diffResumeDocuments } from '../core/versionDiff';
import { parseResumeRawText, type ParsedResumeImportPreview } from '../core/documentParser';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import type { ResumeDocument } from '../core/resumeSchema';
import { ResumeImportModal } from '../components/ResumeImportModal';
import { DEFAULT_BYOK_CONFIG, type ByokConfig } from '../byok/byokClient';

function cloneDoc(doc: ResumeDocument): ResumeDocument {
  return JSON.parse(JSON.stringify(doc)) as ResumeDocument;
}

const OFFLINE_BYOK: ByokConfig = {
  ...DEFAULT_BYOK_CONFIG,
  apiKey: '',
};

describe('P1-B1a: JD Metadata, CJK Boundary Match & Master Gap Analyzer', () => {
  it('extracts Chinese and English job metadata via explicit labels and first-line heuristics', () => {
    const zhLabeled = extractJobMetadataFromJd(
      `招聘岗位：高级后端架构师（35-55K·16薪）
所属公司：星云互动科技
职位编号：XY-2026-089
岗位职责：
1. 负责核心交易系统高并发架构设计`
    );
    expect(zhLabeled).toEqual({
      role: '高级后端架构师',
      company: '星云互动科技',
      jobId: 'XY-2026-089',
    });

    const enLabeled = extractJobMetadataFromJd(
      `Title: Staff Frontend Engineer (Remote)
Company: Linear Labs
Job ID: REQ-4091
Responsibilities:
- Build collaborative canvas with TypeScript and React`
    );
    expect(enLabeled).toEqual({
      role: 'Staff Frontend Engineer',
      company: 'Linear Labs',
      jobId: 'REQ-4091',
    });

    const inlinePipe = extractJobMetadataFromJd(
      `公司：字节跳动 | 岗位：AI 应用工程负责人 | 编号：BD-9981`
    );
    expect(inlinePipe).toEqual({
      role: 'AI 应用工程负责人',
      company: '字节跳动',
      jobId: 'BD-9981',
    });

    const bracketHeuristic = extractJobMetadataFromJd(
      `【腾讯云】云原生存储研发工程师
任职要求：精通 Go、Kubernetes、分布式存储`
    );
    expect(bracketHeuristic.company).toBe('腾讯云');
    expect(bracketHeuristic.role).toBe('云原生存储研发工程师');

    const atHeuristic = extractJobMetadataFromJd(
      `Senior Platform Engineer @ Stripe
Requirements: Distributed Systems, Rust, Kafka`
    );
    expect(atHeuristic.role).toBe('Senior Platform Engineer');
    expect(atHeuristic.company).toBe('Stripe');
  });

  it('performs CJK-compatible and ASCII boundary-aware matching without false positives', () => {
    // 防止 java 误中 javascript、C 误中 C++/C#、go 误中 mongodb
    expect(containsBoundaryAwareKeyword('Proficient in JavaScript and TypeScript', 'Java')).toBe(
      false
    );
    expect(containsBoundaryAwareKeyword('Built microservices in Java 21 & Spring Boot', 'Java')).toBe(
      true
    );
    expect(containsBoundaryAwareKeyword('Using MongoDB for document storage', 'Go')).toBe(false);
    expect(containsBoundaryAwareKeyword('熟练使用C++和Rust开发高性能引擎', 'C')).toBe(false);
    expect(containsBoundaryAwareKeyword('熟练使用C++和Rust开发高性能引擎', 'C++')).toBe(true);

    // 中英紧贴场景（如 "熟练使用React开发"）必须命中
    expect(containsBoundaryAwareKeyword('熟练使用React开发企业级中后台工作台', 'React')).toBe(true);
    expect(containsBoundaryAwareKeyword('基于Node.js构建高并发网关服务', 'Node.js')).toBe(true);
    expect(containsBoundaryAwareKeyword('负责前端性能优化与工程化体系建设', '性能优化')).toBe(true);
  });

  it('builds non-overlapping highlighted segments sorted by keyword length descending with forced precedence', () => {
    const text = '熟练使用TypeScript与React 19构建高并发前端架构，熟悉JavaScript底层原理。';
    const segments = buildHighlightedSegments(
      text,
      ['React', 'React 19', 'TypeScript', 'Java'],
      ['React 19']
    );

    // 拼回后必须与原文严格一致
    expect(segments.map((s) => s.text).join('')).toBe(text);

    // "React 19" 应作为一个 forced 段整体命中，而不是被更短的 "React" 拆碎
    expect(segments.some((s) => s.text === 'React 19' && s.kind === 'forced')).toBe(true);
    expect(segments.some((s) => s.text === 'TypeScript' && s.kind === 'matched')).toBe(true);
    // "Java" 不应误中 "JavaScript"
    expect(segments.some((s) => s.text.toLowerCase() === 'java' && s.kind !== 'plain')).toBe(false);
  });

  it('distinguishes proven, buried (skills-only), injectableFromMaster, and trueMissingKeywords', () => {
    const masterDoc = cloneDoc(DEFAULT_RESUME_DOCUMENT);
    masterDoc.targetProfile.roleCategory = 'backend';
    masterDoc.basics.summary = '资深后端架构师，长期深耕高并发交易系统';
    masterDoc.experience = [
      {
        id: 'exp-m1',
        company: '星云科技',
        role: '高级后端工程师',
        department: '交易中台',
        location: '北京',
        employmentType: 'full-time',
        startDate: '2022.01',
        endDate: '至今',
        techStack: ['Java', 'Kafka', 'Kubernetes'],
        bullets: [
          {
            id: 'b-m1',
            text: '主导基于 Java 与 Kafka 的订单削峰链路，支撑大促 5 万 QPS 零丢失。',
          },
          {
            id: 'b-m2',
            text: '完成核心服务容器化迁入 Kubernetes 集群，弹性扩缩容耗时下降 65%。',
          },
        ],
      },
    ];
    masterDoc.projects = [];
    masterDoc.skills = [
      {
        id: 'sk-m1',
        category: '核心技术',
        items: ['Java', 'Redis', 'Kafka', 'Kubernetes'],
      },
    ];

    // 定向版删掉了 Kafka（母版有，应判为 injectableFromMaster），Redis 只留在技能栏（应判为 buriedKeywords），
    // Java 在经历正文里（应判为 provenKeywords），Rust 两版都没有（应判为 trueMissingKeywords）
    const currentDoc = cloneDoc(masterDoc);
    currentDoc.id = 'tailored-v1';
    currentDoc.experience[0].techStack = ['Java'];
    currentDoc.experience[0].bullets = [
      {
        id: 'b-c1',
        text: '主导基于 Java 的核心交易接口治理，P99 延迟从 320ms 降至 45ms。',
      },
    ];
    currentDoc.skills = [
      {
        id: 'sk-c1',
        category: '核心技术',
        items: ['Java', 'Redis'],
      },
    ];

    const targetJd = `岗位：高级后端研发工程师
公司：星河支付
任职要求：
- 精通 Java、Redis、Kafka、Rust`;

    const report = analyzeJdGapWithMaster({ currentDoc, masterDoc, targetJd });

    expect(report.hasTargetJd).toBe(true);
    expect(report.inferredMeta.role).toBe('高级后端研发工程师');
    expect(report.inferredMeta.company).toBe('星河支付');
    expect(report.provenKeywords).toContain('Java');
    expect(report.buriedKeywords).toContain('Redis');
    expect(report.matchedKeywords).toEqual(expect.arrayContaining(['Java', 'Redis']));
    expect(report.injectableFromMaster).toContain('Kafka');
    expect(report.trueMissingKeywords).toContain('Rust');
    expect(report.potentialMatchRate).toBeGreaterThan(report.matchRate);
  });
});

describe('P1-B1a: Cross-Version Resume Diff Engine', () => {
  it('computes structured diffs across basics, experience bullets, projects, skills, and education', () => {
    const baseDoc = cloneDoc(DEFAULT_RESUME_DOCUMENT);
    const identicalReport = diffResumeDocuments(baseDoc, cloneDoc(baseDoc));
    expect(identicalReport.hasChanges).toBe(false);
    expect(identicalReport.summary.totalChanges).toBe(0);

    const targetDoc = cloneDoc(baseDoc);
    targetDoc.id = 'tailored-b';
    targetDoc.title = 'AI 工程定向版';
    targetDoc.targetRole = 'AI 应用架构师';
    targetDoc.basics.summary = `${targetDoc.basics.summary} 擅长多 Agent 编排。`;

    // 修改第一段经历的第一条 bullet，并新增一条 bullet
    const firstExp = targetDoc.experience[0];
    firstExp.bullets[0].text = `${firstExp.bullets[0].text}（新增 SLA 99.99% 保障）`;
    firstExp.bullets.push({
      id: 'exp-new-bullet',
      text: '落地 LLM 评测回归基线，将线上幻觉率压降至 1.2%。',
    });

    // 新增一段工作经历
    targetDoc.experience.push({
      id: 'exp-added',
      company: '未来智能研究院',
      role: '特邀技术顾问',
      department: '',
      location: '上海',
      employmentType: 'part-time',
      startDate: '2025.06',
      endDate: '至今',
      techStack: ['TypeScript', 'Agent'],
      bullets: [{ id: 'exp-added-b1', text: '主导工作流编排协议评审。' }],
    });

    // 修改技能组（增删技能词）
    if (targetDoc.skills[0]) {
      targetDoc.skills[0].items = [...targetDoc.skills[0].items.slice(1), 'WebAssembly'];
    }

    // 修改教育背景荣誉
    if (targetDoc.education[0]) {
      targetDoc.education[0].honors = '国家奖学金、优秀毕业生';
    }

    const diff = diffResumeDocuments(baseDoc, targetDoc);
    expect(diff.hasChanges).toBe(true);
    expect(diff.basicsChanges.some((c) => c.field === 'targetRole')).toBe(true);
    expect(diff.basicsChanges.some((c) => c.field === 'summary')).toBe(true);
    expect(diff.summary.experienceAdded).toBe(1);
    expect(diff.summary.experienceModified).toBe(1);

    const modifiedExp = diff.experienceDiffs.find((e) => e.status === 'modified');
    expect(modifiedExp).toBeDefined();
    const modifiedBullet = modifiedExp?.bulletDiffs.find((b) => b.status === 'modified');
    expect(modifiedBullet?.diffTokens.some((t) => t.type === 'added')).toBe(true);
    expect(modifiedExp?.bulletDiffs.some((b) => b.status === 'added')).toBe(true);

    const modifiedSkill = diff.skillDiffs.find((s) => s.status === 'modified');
    expect(modifiedSkill?.addedItems).toContain('WebAssembly');
    expect(modifiedSkill?.removedItems.length).toBeGreaterThan(0);

    expect(diff.summary.educationModified).toBe(1);
  });
});

describe('P1-B1a: Joint Old Resume + Target JD Import Diagnosis', () => {
  it('writes targetJd, auto-fills empty targetRole via 0-LLM, and attaches jdGapReport in parseResumeRawText', async () => {
    const rawResume = `陈思远
后端研发工程师 | 北京
138-0000-1111 | siyuan.chen@example.com

技能清单
核心技能：Java / Redis / Docker

工作经历
2022.03 - 2025.09 | 云帆科技 | 后端研发工程师
- 负责基于 Java 的订单核心服务开发与接口治理，支撑日均百万级请求。`;

    const jd = `岗位：高并发后端专家
公司：极光电商
任职要求：
- 精通 Java、Redis、Kubernetes、Kafka`;

    const preview = await parseResumeRawText({
      rawText: rawResume,
      targetJd: jd,
      useAiRefinement: false,
    });

    expect(preview.document.targetJd).toBe(jd);
    expect(preview.document.targetRole).toBe('高并发后端专家');
    expect(preview.initialAudit.jdMatch.hasTargetJd).toBe(true);
    expect(preview.jdGapReport.hasTargetJd).toBe(true);
    expect(preview.jdGapReport.provenKeywords).toContain('Java');
    expect(preview.jdGapReport.buriedKeywords).toContain('Redis');
    expect(preview.jdGapReport.trueMissingKeywords).toEqual(
      expect.arrayContaining(['Kubernetes', 'Kafka'])
    );

    // 显式传入 targetRole 时应优先于 JD 推断岗位
    const explicitPreview = await parseResumeRawText({
      rawText: rawResume,
      targetJd: jd,
      targetRole: '自定义首席架构师',
      useAiRefinement: false,
    });
    expect(explicitPreview.document.targetRole).toBe('自定义首席架构师');
  });

  it('renders live JD metadata chips and dual diagnosis cards in ResumeImportModal', async () => {
    const user = userEvent.setup();
    const onConfirmImport = vi.fn<(preview: ParsedResumeImportPreview) => void>();

    render(
      React.createElement(ResumeImportModal, {
        isOpen: true,
        fallbackDoc: DEFAULT_RESUME_DOCUMENT,
        byokConfig: OFFLINE_BYOK,
        onConfirmImport,
        onClose: () => {},
      })
    );

    // 展开目标岗位 JD 折叠区并粘贴 JD，验证 0-LLM 实时识别岗位/公司 Chip
    await user.click(screen.getByRole('button', { name: /目标岗位 JD（强烈推荐，可跳过）/ }));
    const jdInput = screen.getByLabelText('粘贴目标岗位 JD');
    await user.click(jdInput);
    await user.paste(
      '岗位：高级后端工程师\n公司：星河支付\n任职要求：精通 Java、Redis、Kubernetes'
    );

    expect(screen.getByText('岗位：高级后端工程师')).toBeInTheDocument();
    expect(screen.getByText('公司：星河支付')).toBeInTheDocument();

    // 切到粘贴文本页签，粘贴含 Java（经历实证）与 Redis（仅技能栏）的老简历
    await user.click(screen.getByRole('tab', { name: /粘贴文本/ }));
    const resumeInput = screen.getByLabelText('粘贴老简历原始文本');
    await user.click(resumeInput);
    await user.paste(
      '林海\n后端工程师 | 上海\n139-0000-2222 | hai.lin@example.com\n\n专业技能\n后端：Java / Redis\n\n工作经历\n2022.01 - 2025.05 | 启明星科技 | Java 后端工程师\n- 负责基于 Java 的核心账务接口研发，支撑高并发对账。'
    );

    await user.click(screen.getByRole('button', { name: /解析并生成诊断报告/ }));

    // 双卡同时呈现：通用硬伤诊断 + 面向目标 JD 定向差距
    expect(await screen.findByText('通用硬伤诊断')).toBeInTheDocument();
    expect(screen.getByText('面向目标 JD 定向差距')).toBeInTheDocument();
    expect(screen.getByText(/已命中（经历实证/)).toBeInTheDocument();
    expect(screen.getByText(/仅技能栏未实证/)).toBeInTheDocument();
    expect(screen.getByText(/真实缺失词/)).toBeInTheDocument();
    expect(screen.getByText('Kubernetes')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /确认导入并体检/ }));
    expect(onConfirmImport).toHaveBeenCalledTimes(1);
    const payload = onConfirmImport.mock.calls[0][0];
    expect(payload.document.targetJd).toContain('Kubernetes');
    expect(payload.document.targetRole).toBe('高级后端工程师');
    expect(payload.jdGapReport.provenKeywords).toContain('Java');
    expect(payload.jdGapReport.buriedKeywords).toContain('Redis');
    expect(payload.jdGapReport.trueMissingKeywords).toContain('Kubernetes');
  });
});
