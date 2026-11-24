import { z } from 'zod';
import {
  ByokConfig,
  MultimodalImagePart,
  invokeByokModel,
} from '../../byok/byokClient';
import {
  buildUntrustedDataGuard,
  sanitizeUntrustedText,
  wrapUntrustedData,
} from '../../byok/promptSecurity';
import {
  DEFAULT_TARGET_PROFILE,
  ResumeDocument,
  createStableId,
  normalizeResumeDocument,
} from '../resumeSchema';
import { extractJsonObjectFromText } from '../../methodology/resumeOptimizer';
import {
  getCareerStageProfile,
  inferTargetProfileFromContent,
} from '../../methodology/careerProfiles';
import { RuleMappingResult } from './ruleResumeMapper';

const AiExtractedResumeSchema = z.object({
  basics: z.object({
    fullName: z.string().default(''),
    headline: z.string().default(''),
    email: z.string().default(''),
    phone: z.string().default(''),
    location: z.string().default(''),
    website: z.string().default(''),
    github: z.string().default(''),
    yearsOfExperience: z.string().default(''),
    summary: z.string().default(''),
  }),
  experience: z
    .array(
      z.object({
        company: z.string().default(''),
        role: z.string().default(''),
        department: z.string().optional().default(''),
        location: z.string().optional().default(''),
        employmentType: z.enum(['full-time', 'internship', 'part-time', 'freelance']).optional().default('full-time'),
        startDate: z.string().default(''),
        endDate: z.string().default(''),
        techStack: z.array(z.string()).optional().default([]),
        bullets: z.array(z.string()).default([]),
      })
    )
    .default([]),
  projects: z
    .array(
      z.object({
        name: z.string().default(''),
        role: z.string().default(''),
        projectType: z.enum(['work', 'open-source', 'academic', 'personal']).optional().default('work'),
        link: z.string().optional().default(''),
        startDate: z.string().optional().default(''),
        endDate: z.string().optional().default(''),
        summary: z.string().optional().default(''),
        techStack: z.array(z.string()).optional().default([]),
        bullets: z.array(z.string()).default([]),
      })
    )
    .default([]),
  skills: z
    .array(
      z.object({
        category: z.string().default('专业技能'),
        items: z.array(z.string()).default([]),
      })
    )
    .default([]),
  education: z
    .array(
      z.object({
        school: z.string().default(''),
        degree: z.string().default(''),
        major: z.string().default(''),
        location: z.string().optional().default(''),
        startDate: z.string().optional().default(''),
        endDate: z.string().optional().default(''),
        gpa: z.string().optional().default(''),
        honors: z.string().optional().default(''),
      })
    )
    .default([]),
  certifications: z.array(z.string()).default([]),
  customSections: z
    .array(
      z.object({
        title: z.string().default('其他经历'),
        items: z.array(z.string()).default([]),
      })
    )
    .optional()
    .default([]),
  unmappedNotes: z.string().optional().default(''),
});

/**
 * High-fidelity BYOK semantic resume parser (supports both text and vision multimodal PDF pages).
 * Strictly forbids polishing or altering original wording so subsequent diagnosis reflects true old-resume quality.
 */
export async function refineResumeWithByokParser(params: {
  config: ByokConfig;
  rawText: string;
  fileName: string;
  sourceFormat: 'pdf' | 'docx' | 'text';
  ruleBaseline: RuleMappingResult;
  pageImages?: MultimodalImagePart[];
  fetchImpl?: typeof fetch;
}): Promise<ResumeDocument> {
  const useVision = Boolean(params.pageImages && params.pageImages.length > 0);

  const wrappedRaw = wrapUntrustedData('old_resume', params.rawText, {
    maxChars: useVision ? 6000 : 16000,
  });
  const safeEmailAnchor = sanitizeUntrustedText(params.ruleBaseline.extractedAnchors.email || '', 120) || '无';
  const safePhoneAnchor = sanitizeUntrustedText(params.ruleBaseline.extractedAnchors.phone || '', 60) || '无';

  const systemPrompt = `你是高精度简历结构化提取引擎。
你的唯一任务是将用户上传的老简历原文（或扫描页图像）无损拆分为标准 JSON 结构。

绝对铁律：
1. 【严禁润色与篡改】：必须原汁原味保留老简历中的原始措辞、弱动词和原始数字！不要优化、扩写、合并、翻译或删减任何要点，确保后续诊断系统能准确识别老简历的真实问题。
2. 【零内容丢失】：凡是不属于 basics/experience/projects/skills/education/certifications 的原文段落（如发表论文、专利、开源、校园职务、获奖），必须完整放入 customSections 或 unmappedNotes。
3. 识别实习经历并标记 employmentType 为 "internship"，其余默认 "full-time"。
4. 仅输出纯 JSON 对象，结构必须严格包含以下顶层键：
{
  "basics": { "fullName": "", "headline": "", "email": "", "phone": "", "location": "", "website": "", "github": "", "yearsOfExperience": "", "summary": "" },
  "experience": [{ "company": "", "role": "", "department": "", "location": "", "employmentType": "full-time", "startDate": "", "endDate": "", "techStack": [], "bullets": ["原句1", "原句2"] }],
  "projects": [{ "name": "", "role": "", "projectType": "work", "link": "", "startDate": "", "endDate": "", "summary": "", "techStack": [], "bullets": [] }],
  "skills": [{ "category": "", "items": [] }],
  "education": [{ "school": "", "degree": "", "major": "", "location": "", "startDate": "", "endDate": "", "gpa": "", "honors": "" }],
  "certifications": [],
  "customSections": [{ "title": "", "items": [] }],
  "unmappedNotes": ""
}

${buildUntrustedDataGuard([wrappedRaw.tagName])}`;

  const userPrompt = useVision
    ? `请完整转录并结构化提取附带图片中的老简历全部内容（共 ${params.pageImages!.length} 页）。以下为辅助抽取文本参考：\n${wrappedRaw.wrapped}`
    : `请结构化提取以下老简历原文，保留全部锚点（邮箱：${safeEmailAnchor}，电话：${safePhoneAnchor}）：\n\n${wrappedRaw.wrapped}`;

  const llmRes = await invokeByokModel(
    params.config,
    {
      systemPrompt,
      userPrompt,
      deterministicSeedInput: `parse-v1:${params.fileName}:${params.rawText.slice(0, 400)}`,
      maxTokens: 6144,
      jsonMode: true,
      timeoutMs: 90000,
      images: useVision ? params.pageImages : undefined,
    },
    params.fetchImpl
  );

  const parsed = AiExtractedResumeSchema.parse(extractJsonObjectFromText(llmRes.rawText));
  const anchors = params.ruleBaseline.extractedAnchors;

  // Backfill strong regex anchors if AI missed them
  const mergedBasics = {
    ...parsed.basics,
    email: parsed.basics.email || anchors.email,
    phone: parsed.basics.phone || anchors.phone,
    github: parsed.basics.github || anchors.github,
    website: parsed.basics.website || anchors.website,
  };

  const experience = parsed.experience.map((e) => ({
    id: createStableId('exp'),
    company: e.company,
    role: e.role,
    department: e.department || '',
    location: e.location || '',
    employmentType: e.employmentType || 'full-time',
    startDate: e.startDate,
    endDate: e.endDate,
    techStack: e.techStack || [],
    bullets: e.bullets.map((text) => ({
      id: createStableId('b'),
      text,
      methodologyTag: 'RAW' as const,
    })),
  }));

  const projects = parsed.projects.map((p) => ({
    id: createStableId('proj'),
    name: p.name,
    role: p.role,
    projectType: p.projectType || 'work',
    link: p.link || '',
    startDate: p.startDate || '',
    endDate: p.endDate || '',
    summary: p.summary || '',
    techStack: p.techStack || [],
    bullets: p.bullets.map((text) => ({
      id: createStableId('pb'),
      text,
      methodologyTag: 'RAW' as const,
    })),
  }));

  const skills = parsed.skills.map((s) => ({
    id: createStableId('sk'),
    category: s.category,
    items: s.items,
  }));

  const education = parsed.education.map((ed) => ({
    id: createStableId('edu'),
    school: ed.school,
    degree: ed.degree,
    major: ed.major,
    location: ed.location || '',
    startDate: ed.startDate || '',
    endDate: ed.endDate || '',
    gpa: ed.gpa || '',
    honors: ed.honors || '',
  }));

  const customSections = (parsed.customSections || [])
    .map((cs) => ({
      id: createStableId('cs'),
      title: cs.title,
      items: cs.items,
    }))
    .filter((cs) => cs.items.length > 0);

  const mappedChars =
    mergedBasics.fullName.length +
    mergedBasics.headline.length +
    mergedBasics.summary.length +
    experience.reduce((s, e) => s + e.company.length + e.role.length + e.bullets.reduce((bs, b) => bs + b.text.length, 0), 0) +
    projects.reduce((s, p) => s + p.name.length + p.bullets.reduce((bs, b) => bs + b.text.length, 0), 0) +
    skills.reduce((s, sk) => s + sk.items.join('').length, 0) +
    education.reduce((s, ed) => s + ed.school.length + ed.major.length, 0) +
    customSections.reduce((s, cs) => s + cs.items.join('').length, 0);

  const rawCharCount = Math.max(1, params.rawText.replace(/\s+/g, '').length);
  const mappedCoverageRate = useVision
    ? 95
    : Math.min(100, Math.round((mappedChars / rawCharCount) * 100));

  const warnings = [...params.ruleBaseline.warnings];
  if (!useVision && mappedCoverageRate < 80) {
    warnings.push(
      `语义解析映射覆盖率约 ${mappedCoverageRate}%，请对照左侧原文核查是否有遗漏段落。`
    );
  }

  // Programmatic anti-tamper fidelity guard: verify extracted numbers were not hallucinated by LLM
  if (!useVision && params.rawText.trim().length > 40) {
    const rawNumSet = new Set(params.rawText.match(/\d+(?:\.\d+)?%/g) || []);
    const outText = [
      mergedBasics.summary,
      ...experience.flatMap((e) => e.bullets.map((b) => b.text)),
      ...projects.flatMap((p) => p.bullets.map((b) => b.text)),
    ].join(' ');
    const outPercents = outText.match(/\d+(?:\.\d+)?%/g) || [];
    const inventedPercents = outPercents.filter((p) => !rawNumSet.has(p));
    if (inventedPercents.length > 0) {
      warnings.push(
        `保真校验提示：语义解析输出中出现原文未包含的百分比（${inventedPercents.slice(0, 3).join('、')}），请核对是否被模型改写。`
      );
    }
  }

  const cjkCount = (params.rawText.match(/[\u4e00-\u9fa5]/g) || []).length;
  const latinCount = (params.rawText.match(/[A-Za-z]/g) || []).length;
  const detectedLocale: 'zh-CN' | 'en-US' =
    !useVision && latinCount > cjkCount * 3 && cjkCount < 25 ? 'en-US' : 'zh-CN';

  const latestEduYearMatch = education[0]?.endDate?.match(/(20\d{2})/);
  const inferred = inferTargetProfileFromContent({
    headline: mergedBasics.headline,
    summary: mergedBasics.summary,
    yearsOfExperience: mergedBasics.yearsOfExperience,
    experienceDates: experience.map((e) => ({
      startDate: e.startDate,
      endDate: e.endDate,
      role: e.role,
    })),
    educationEndYear: latestEduYearMatch ? Number(latestEduYearMatch[1]) : null,
  });
  const stageProfile = getCareerStageProfile(inferred.careerStage);

  return normalizeResumeDocument({
    schemaVersion: '1.1',
    id: createStableId('imported'),
    title: `${mergedBasics.fullName || '导入候选人'} 的导入简历`,
    locale: detectedLocale,
    targetRole: mergedBasics.headline,
    targetJd: '',
    targetProfile: {
      ...DEFAULT_TARGET_PROFILE,
      careerStage: inferred.careerStage,
      roleCategory: inferred.roleCategory,
      roleSubcategory: inferred.roleSubcategory,
      strategyFocus: stageProfile.defaultFocuses,
    },
    importMeta: {
      sourceFileName: params.fileName,
      sourceFormat: params.sourceFormat,
      importedAt: new Date().toISOString(),
      parserEngine: useVision ? 'byok-vision' : 'byok-text',
      rawText: params.rawText.slice(0, 20000),
      rawCharCount,
      mappedCoverageRate,
      warnings,
    },
    customSections,
    unmappedNotes: parsed.unmappedNotes || '',
    updatedAt: new Date().toISOString(),
    basics: mergedBasics,
    experience,
    projects,
    skills,
    education,
    certifications: parsed.certifications,
    layout: {
      templateId: stageProfile.recommendedTemplateFallback,
      density: 'standard',
      accentColor: '#1E40AF',
      fontScale: 'md',
      sectionOrder: stageProfile.recommendedSectionOrder,
      showMethodologyBadgesInPreview: false,
    },
  });
}
