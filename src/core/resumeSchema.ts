import { z } from 'zod';

// Why strict normalized schema: guarantees identical structural rendering and deterministic
// serialization across templates, imports, and BYOK optimization rounds.

export const CareerStageSchema = z.enum([
  'campus-intern',
  'campus-grad',
  'employed-passive',
  'employed-active',
  'unemployed-immediate',
  'career-gap',
  'career-switch',
  'management-upgrade',
]);

export const RoleCategorySchema = z.enum([
  'backend',
  'frontend',
  'ai-algorithm',
  'product',
  'design',
  'operations',
  'management',
  'general-function',
  'general-business',
]);

export const RoleLevelSchema = z.enum([
  'intern',
  'junior',
  'mid',
  'senior',
  'staff-lead',
  'director-exec',
]);

export const StrategyFocusSchema = z.enum([
  'quantify-impact',
  'architecture-depth',
  'transferable-skills',
  'leadership-scope',
  'campus-potential',
  'gap-mitigation',
  'confidential-mask',
]);

export const PreferredPageLimitSchema = z.enum(['auto', '1-page', '2-page', 'unlimited-cv']);
export type PreferredPageLimit = z.infer<typeof PreferredPageLimitSchema>;

export const TargetProfileSchema = z.object({
  careerStage: CareerStageSchema.default('employed-active'),
  roleCategory: RoleCategorySchema.default('frontend'),
  roleSubcategory: z.string().optional().default(''),
  roleLevel: RoleLevelSchema.default('senior'),
  targetIndustry: z.string().optional().default(''),
  availabilityStatus: z.string().optional().default(''),
  strategyFocus: z.array(StrategyFocusSchema).default([]),
  preferredMethodology: z.enum(['auto', 'XYZ', 'STAR', 'CAR']).default('auto'),
  preferredPageLimit: PreferredPageLimitSchema.default('auto'),
});

export const ImportMetaSchema = z.object({
  sourceFileName: z.string().default(''),
  sourceFormat: z.enum(['pdf', 'docx', 'text', 'json']).default('json'),
  importedAt: z.string().default(''),
  parserEngine: z.enum(['rule', 'byok-text', 'byok-vision', 'ocr', 'json']).default('json'),
  rawText: z.string().default(''),
  rawCharCount: z.number().default(0),
  mappedCoverageRate: z.number().default(100),
  warnings: z.array(z.string()).default([]),
});

export const CustomSectionSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  items: z.array(z.string()).default([]),
});

export const BulletItemSchema = z.object({
  id: z.string().min(1),
  text: z.string(),
  methodologyTag: z.enum(['XYZ', 'STAR', 'CAR', 'RAW']).optional(),
});

export const ExperienceItemSchema = z.object({
  id: z.string().min(1),
  company: z.string(),
  role: z.string(),
  department: z.string().optional().default(''),
  location: z.string().optional().default(''),
  employmentType: z.enum(['full-time', 'internship', 'part-time', 'freelance']).optional().default('full-time'),
  startDate: z.string(),
  endDate: z.string(),
  techStack: z.array(z.string()).default([]),
  bullets: z.array(BulletItemSchema).default([]),
});

export const ProjectItemSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  role: z.string(),
  projectType: z.enum(['work', 'open-source', 'academic', 'personal']).optional().default('work'),
  link: z.string().optional().default(''),
  startDate: z.string(),
  endDate: z.string(),
  summary: z.string().optional().default(''),
  techStack: z.array(z.string()).default([]),
  bullets: z.array(BulletItemSchema).default([]),
});

export const EducationItemSchema = z.object({
  id: z.string().min(1),
  school: z.string(),
  degree: z.string(),
  major: z.string(),
  location: z.string().optional().default(''),
  startDate: z.string(),
  endDate: z.string(),
  gpa: z.string().optional().default(''),
  honors: z.string().optional().default(''),
});

export const SkillGroupSchema = z.object({
  id: z.string().min(1),
  category: z.string(),
  items: z.array(z.string()).default([]),
});

export const BasicsSchema = z.object({
  fullName: z.string(),
  headline: z.string(),
  email: z.string(),
  phone: z.string(),
  location: z.string(),
  website: z.string().optional().default(''),
  github: z.string().optional().default(''),
  yearsOfExperience: z.string().optional().default(''),
  summary: z.string(),
  // 真实头像二进制/DataURL 存 IndexedDB，Schema 仅记录布尔存在标记，不污染 localStorage 与 LLM Prompt
  hasAvatar: z.boolean().optional().default(false),
});

export const AvatarShapeSchema = z.enum(['rounded', 'circle', 'square']);
export type AvatarShape = z.infer<typeof AvatarShapeSchema>;

export const SubmissionTrackSchema = z.enum([
  'cn-ats-resume', 'cn-platform-card', 'cn-institutional', 'academic-clinical-cv', 'international-en',
]);
export type SubmissionTrackId = z.infer<typeof SubmissionTrackSchema>;

export const DomainFamilySchema = z.enum([
  'general', 'software-ai', 'product-growth', 'finance-legal-consulting', 'hardware-manufacturing-eng',
  'healthcare-pharma', 'academic-research', 'public-sector-education', 'sales-service-retail',
  'design-creative-media', 'skilled-trades-frontline',
]);
export type DomainFamilyId = z.infer<typeof DomainFamilySchema>;

export const CareerStateFlagSchema = z.enum([
  'student', 'employed', 'job-seeking', 'self-employed', 'on-break', 'returning', 'switching',
  'leading', 'confidential', 'immediate',
]);
export type CareerStateFlag = z.infer<typeof CareerStateFlagSchema>;

export const AudienceProfileSchema = z.object({
  domainFamily: DomainFamilySchema,
  secondaryDomainFamily: DomainFamilySchema.optional(),
  submissionTrack: SubmissionTrackSchema,
  states: z.array(CareerStateFlagSchema),
  userConfirmed: z.boolean().optional(),
});
export type AudienceProfile = z.infer<typeof AudienceProfileSchema>;

export const EvidenceVisibilitySchema = z.enum(['private', 'review-before-share', 'shareable']);
export type EvidenceVisibility = z.infer<typeof EvidenceVisibilitySchema>;
export const EvidenceSourceStateSchema = z.enum(['imported', 'user-confirmed', 'document-checked', 'unresolved']);
export type EvidenceSourceState = z.infer<typeof EvidenceSourceStateSchema>;

export const ExtensionBlockKindSchema = z.enum([
  'publications', 'credentials', 'clinical-practice', 'portfolio', 'leadership-scope', 'channel-dossier',
]);
export type ExtensionBlockKind = z.infer<typeof ExtensionBlockKindSchema>;

const EvidenceScalarSchema = z.union([z.string(), z.number(), z.boolean()]);
export const ExtensionBlockEntrySchema = z.object({
  id: z.string().min(1),
  fields: z.record(z.string(), z.union([EvidenceScalarSchema, z.array(z.string())]).optional()),
  visibility: EvidenceVisibilitySchema.optional(),
  evidenceIds: z.array(z.string()).optional(),
});
export type ExtensionBlockEntry = z.infer<typeof ExtensionBlockEntrySchema>;

export const ExtensionBlockSchema = z.object({
  id: z.string().min(1),
  kind: ExtensionBlockKindSchema,
  kindVersion: z.number().int().positive(),
  title: z.string(),
  visibility: EvidenceVisibilitySchema.optional(),
  entries: z.array(ExtensionBlockEntrySchema),
}).transform((block) => block.kind === 'channel-dossier' && block.visibility !== 'private'
  ? { ...block, visibility: 'review-before-share' as const }
  : block);
export type ExtensionBlock = z.infer<typeof ExtensionBlockSchema>;

export const EvidenceRecordSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['quantity', 'credential', 'outcome', 'text']),
  label: z.string(),
  value: z.record(z.string(), EvidenceScalarSchema.optional()),
  sourceRef: z.object({
    section: z.string(),
    itemId: z.string().optional(),
    fieldPath: z.string().optional(),
    excerpt: z.string().optional(),
  }).optional(),
  state: EvidenceSourceStateSchema,
  visibility: EvidenceVisibilitySchema,
});
export type EvidenceRecord = z.infer<typeof EvidenceRecordSchema>;

export const SectionSlotSchema = z.object({ ref: z.string().min(1), visible: z.boolean() });
export type SectionSlot = z.infer<typeof SectionSlotSchema>;

export const LayoutPreferencesSchema = z.object({
  templateId: z.string().default('ats-standard'),
  density: z.enum(['compact', 'standard', 'comfortable']).default('standard'),
  accentColor: z.string().default('#1E40AF'),
  fontScale: z.enum(['sm', 'md', 'lg']).default('md'),
  sectionOrder: z
    .array(z.enum(['summary', 'experience', 'projects', 'skills', 'education', 'certifications']))
    .default(['summary', 'experience', 'projects', 'skills', 'education', 'certifications']),
  showMethodologyBadgesInPreview: z.boolean().default(false),
  sectionSlots: z.array(SectionSlotSchema).optional(),
  preferredPageLimit: PreferredPageLimitSchema.default('auto'),
  headingFont: z.string().default('auto'),
  bodyFont: z.string().default('auto'),
  compactLevel: z.number().min(0).max(100).default(0),
  autoBalanceOnePage: z.boolean().default(true),
  showAvatar: z.boolean().default(true),
  avatarShape: AvatarShapeSchema.default('rounded'),
});

export const DEFAULT_TARGET_PROFILE = {
  careerStage: 'employed-active' as const,
  roleCategory: 'frontend' as const,
  roleSubcategory: '',
  roleLevel: 'senior' as const,
  targetIndustry: '',
  availabilityStatus: '',
  strategyFocus: [] as Array<z.infer<typeof StrategyFocusSchema>>,
  preferredMethodology: 'auto' as const,
  preferredPageLimit: 'auto' as const,
};

export const ResumeLocaleSchema = z.enum(['zh-CN', 'en-US', 'bilingual']);
export type ResumeLocale = z.infer<typeof ResumeLocaleSchema>;

export const EnglishTranslationBlockMetaSchema = z.object({
  sourceHash: z.string(),
  editedByUser: z.boolean().optional(),
  updatedAt: z.string().optional(),
});

export type EnglishTranslationBlockMeta = z.infer<typeof EnglishTranslationBlockMetaSchema>;

export const VerifiedFactSchema = z.object({
  id: z.string().min(1),
  question: z.string(),
  answer: z.string(),
  targetRef: z.preprocess((v) => (v === null ? undefined : v), z.string().optional()),
  createdAt: z.string(),
});

export type VerifiedFact = z.infer<typeof VerifiedFactSchema>;

export const InterviewStarFrameworkSchema = z.object({
  situationTask: z.string(),
  action: z.string(),
  result: z.string(),
});

export type InterviewStarFramework = z.infer<typeof InterviewStarFrameworkSchema>;

export const InterviewKeywordDefenseNoteSchema = z.object({
  keyword: z.string(),
  riskLevel: z.enum(['high', 'medium']).optional(),
  talkingPoint: z.string(),
});

export type InterviewKeywordDefenseNote = z.infer<typeof InterviewKeywordDefenseNoteSchema>;

export const InterviewPrepQuestionSchema = z.object({
  id: z.string().min(1),
  category: z.string(),
  question: z.string(),
  intent: z.string(),
  starAnswer: z.string(),
  starAnswerFramework: InterviewStarFrameworkSchema.optional(),
  followUps: z.array(z.string()).default([]),
  redFlagsToAvoid: z.array(z.string()).optional(),
  relatedKeyword: z.string().optional(),
  linkedSource: z.string().optional(),
  riskLevel: z.enum(['high', 'medium', 'low']).optional(),
});

export type InterviewPrepQuestion = z.infer<typeof InterviewPrepQuestionSchema>;

export const InterviewPrepPackSchema = z.object({
  generatedAt: z.string(),
  targetRole: z.string(),
  intro1Min: z.string(),
  intro3Min: z.string(),
  questions: z.array(InterviewPrepQuestionSchema).default([]),
  forcedKeywordNotes: z.array(z.string()).default([]),
  keywordDefenseNotes: z.array(InterviewKeywordDefenseNoteSchema).optional(),
  riskLevel: z.enum(['high', 'medium', 'low']).optional(),
  generatedBy: z.enum(['byok', 'local-fallback']).optional(),
  source: z.enum(['online-byok', 'offline-rule']).optional(),
});

export type InterviewPrepPack = z.infer<typeof InterviewPrepPackSchema>;

export const EnglishTranslationOverlaySchema = z.object({
  basics: z
    .object({
      fullName: z.string().optional(),
      headline: z.string().optional(),
      location: z.string().optional(),
      yearsOfExperience: z.string().optional(),
      summary: z.string().optional(),
    })
    .optional(),
    experience: z
    .record(
      z.string(),
      z.object({
        company: z.string().optional(),
        role: z.string().optional(),
        department: z.string().optional(),
        location: z.string().optional(),
        techStack: z.array(z.string()).optional(),
        bullets: z.record(z.string(), z.string()).optional(),
      })
    )
    .optional(),
  projects: z
    .record(
      z.string(),
      z.object({
        name: z.string().optional(),
        role: z.string().optional(),
        summary: z.string().optional(),
        techStack: z.array(z.string()).optional(),
        bullets: z.record(z.string(), z.string()).optional(),
      })
    )
    .optional(),
  skills: z
    .record(
      z.string(),
      z.object({
        category: z.string().optional(),
        items: z.array(z.string()).optional(),
      })
    )
    .optional(),
  education: z
    .record(
      z.string(),
      z.object({
        school: z.string().optional(),
        degree: z.string().optional(),
        major: z.string().optional(),
        location: z.string().optional(),
        gpa: z.string().optional(),
        honors: z.string().optional(),
      })
    )
    .optional(),
  certifications: z.array(z.string()).optional(),
  customSections: z
    .record(
      z.string(),
      z.object({
        title: z.string().optional(),
        items: z.array(z.string()).optional(),
      })
    )
    .optional(),
  translatedAt: z.string().optional(),
  sourceFingerprint: z.string().optional(),
  blockMeta: z.record(z.string(), EnglishTranslationBlockMetaSchema).optional(),
  glossary: z.record(z.string(), z.string()).optional(),
});

export type EnglishTranslationOverlay = z.infer<typeof EnglishTranslationOverlaySchema>;

export const CURRENT_SCHEMA_VERSION = '1.1';

export const ResumeDocumentSchema = z.object({
  schemaVersion: z.enum(['1.0', '1.1', '2.0']).default(CURRENT_SCHEMA_VERSION),
  id: z.string().min(1),
  title: z.string(),
  locale: ResumeLocaleSchema.default('zh-CN'),
  targetRole: z.string().default(''),
  targetJd: z.string().default(''),
  targetProfile: TargetProfileSchema.optional().default(DEFAULT_TARGET_PROFILE),
  importMeta: ImportMetaSchema.optional(),
  customSections: z.array(CustomSectionSchema).optional().default([]),
  unmappedNotes: z.string().optional().default(''),
  enTranslation: EnglishTranslationOverlaySchema.optional(),
  verifiedFacts: z.array(VerifiedFactSchema).optional().default([]),
  interviewPrep: InterviewPrepPackSchema.optional(),
  audienceProfile: AudienceProfileSchema.optional(),
  extensionBlocks: z.array(ExtensionBlockSchema).optional().default([]),
  evidenceRecords: z.array(EvidenceRecordSchema).optional().default([]),
  preservedUnknownFields: z.record(z.string(), z.unknown()).optional(),
  updatedAt: z.string(),
  basics: BasicsSchema,
  experience: z.array(ExperienceItemSchema).default([]),
  projects: z.array(ProjectItemSchema).default([]),
  skills: z.array(SkillGroupSchema).default([]),
  education: z.array(EducationItemSchema).default([]),
  certifications: z.array(z.string()).default([]),
  layout: LayoutPreferencesSchema,
});

export type CareerStage = z.infer<typeof CareerStageSchema>;
export type RoleCategory = z.infer<typeof RoleCategorySchema>;
export type RoleLevel = z.infer<typeof RoleLevelSchema>;
export type StrategyFocus = z.infer<typeof StrategyFocusSchema>;
export type TargetProfile = z.infer<typeof TargetProfileSchema>;
export type ImportMeta = z.infer<typeof ImportMetaSchema>;
export type CustomSection = z.infer<typeof CustomSectionSchema>;
export type BulletItem = z.infer<typeof BulletItemSchema>;
export type ExperienceItem = z.infer<typeof ExperienceItemSchema>;
export type ProjectItem = z.infer<typeof ProjectItemSchema>;
export type EducationItem = z.infer<typeof EducationItemSchema>;
export type SkillGroup = z.infer<typeof SkillGroupSchema>;
// 新增视觉字段在静态类型上保持可选以 100% 兼容既有样本与映射器，运行时由 Schema 默认值强制填补
export type Basics = Omit<z.infer<typeof BasicsSchema>, 'hasAvatar'> & {
  hasAvatar?: boolean;
};
export type LayoutPreferences = Omit<
  z.infer<typeof LayoutPreferencesSchema>,
  'headingFont' | 'bodyFont' | 'compactLevel' | 'autoBalanceOnePage' | 'showAvatar' | 'avatarShape' | 'preferredPageLimit'
> & {
  headingFont?: string;
  bodyFont?: string;
  compactLevel?: number;
  autoBalanceOnePage?: boolean;
  showAvatar?: boolean;
  avatarShape?: AvatarShape;
  preferredPageLimit?: PreferredPageLimit;
};
export type ResumeSectionKey = LayoutPreferences['sectionOrder'][number];
export type ResumeDocument = Omit<
  z.infer<typeof ResumeDocumentSchema>,
  'basics' | 'layout' | 'verifiedFacts' | 'extensionBlocks' | 'evidenceRecords'
> & {
  basics: Basics;
  layout: LayoutPreferences;
  verifiedFacts?: VerifiedFact[];
  extensionBlocks?: ExtensionBlock[];
  evidenceRecords?: EvidenceRecord[];
};

let localIdSeq = 0;

/**
 * Generates collision-free local IDs even when batch-importing many items in the same millisecond.
 */
export function createStableId(prefix: string): string {
  localIdSeq += 1;
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${localIdSeq}`;
}

const EN_MONTH_MAP: Record<string, string> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

export const PRESENT_END_DATE_REGEX =
  /^(?:至今|至\s*今|迄今|目前|现在|目前在职|仍在职|在职|截至目前|present|current|currently|ongoing|to\s+date|up\s+to\s+now|now)$/i;

/**
 * Normalizes dates, whitespace, and punctuation so identical semantic content always
 * yields a reproducible layout and identical content hash.
 */
export function normalizeDateToken(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (PRESENT_END_DATE_REGEX.test(trimmed)) {
    return '至今';
  }
  // YYYY.MM.DD / YYYY-MM-DD / YYYY/MM/DD / YYYY年MM月DD日
  const ymdMatch = trimmed.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/);
  if (ymdMatch) {
    const monthNum = Number(ymdMatch[2]);
    const dayNum = Number(ymdMatch[3]);
    if (monthNum >= 1 && monthNum <= 12 && dayNum >= 1 && dayNum <= 31) {
      return `${ymdMatch[1]}.${String(monthNum).padStart(2, '0')}`;
    }
    return trimmed.replace(/\s+/g, ' ');
  }
  // MM/DD/YYYY or MM-DD-YYYY (US full date)
  const mdyMatch = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (mdyMatch) {
    const monthNum = Number(mdyMatch[1]);
    const dayNum = Number(mdyMatch[2]);
    if (monthNum >= 1 && monthNum <= 12 && dayNum >= 1 && dayNum <= 31) {
      return `${mdyMatch[3]}.${String(monthNum).padStart(2, '0')}`;
    }
  }
  // YYYY.MM / YYYY-MM / YYYY/MM / YYYY年M月
  const ymMatch = trimmed.match(/^(\d{4})[-/.年](\d{1,2})(?:月)?$/);
  if (ymMatch) {
    const monthNum = Number(ymMatch[2]);
    if (monthNum >= 1 && monthNum <= 12) {
      return `${ymMatch[1]}.${String(monthNum).padStart(2, '0')}`;
    }
    return trimmed.replace(/\s+/g, ' ');
  }
  // MM/YYYY / MM-YYYY / MM.YYYY (e.g. "03/2024" -> "2024.03")
  const myMatch = trimmed.match(/^(\d{1,2})[-/.](\d{4})$/);
  if (myMatch) {
    const monthNum = Number(myMatch[1]);
    if (monthNum >= 1 && monthNum <= 12) {
      return `${myMatch[2]}.${String(monthNum).padStart(2, '0')}`;
    }
    return trimmed.replace(/\s+/g, ' ');
  }
  // Two-part short token: disambiguate YY.MM ("23.04") vs US MM/YY ("03/24") with strict 1 <= m <= 12
  const shortPairMatch = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})$/);
  if (shortPairMatch) {
    const firstRaw = shortPairMatch[1];
    const secondRaw = shortPairMatch[2];
    const firstNum = Number(firstRaw);
    const secondNum = Number(secondRaw);
    const toFullYear = (yy: number) => (yy >= 50 ? 1900 + yy : 2000 + yy);

    if (firstNum >= 1 && firstNum <= 12 && secondNum > 12 && secondRaw.length === 2) {
      // e.g. "03/24" or "3/24" -> second > 12 cannot be month, so MM/YY -> "2024.03"
      return `${toFullYear(secondNum)}.${String(firstNum).padStart(2, '0')}`;
    }
    if (firstRaw.length === 1 && firstNum >= 1 && firstNum <= 12 && secondRaw.length === 2) {
      // Single-digit first + 2-digit second (e.g. "3/12") -> M/YY
      return `${toFullYear(secondNum)}.${String(firstNum).padStart(2, '0')}`;
    }
    if (firstRaw.length === 2 && secondNum >= 1 && secondNum <= 12) {
      // YY.MM / YY-MM / YY/MM (e.g. "23.04", "24.07")
      return `${toFullYear(firstNum)}.${String(secondNum).padStart(2, '0')}`;
    }
    return trimmed.replace(/\s+/g, ' ');
  }
  // English month e.g. Jan 2023, Sept. 2022, May, 2021
  const enMatch = trimmed.match(/^([A-Za-z]+)\.?,?\s+(\d{4})$/);
  if (enMatch) {
    const month = EN_MONTH_MAP[enMatch[1].toLowerCase()];
    if (month) {
      return `${enMatch[2]}.${month}`;
    }
  }
  const yMatch = trimmed.match(/^(\d{4})年?$/);
  if (yMatch) {
    return yMatch[1];
  }
  return trimmed.replace(/\s+/g, ' ');
}

/**
 * Converts a normalized date string to total month index (year * 12 + month) for timeline auditing.
 * Returns null if unparseable or month is out of range [1, 12].
 */
export function parseDateToMonthIndex(raw: string): number | null {
  const norm = normalizeDateToken(raw);
  if (!norm) return null;
  if (norm === '至今') {
    const now = new Date();
    return now.getFullYear() * 12 + (now.getMonth() + 1);
  }
  const ym = norm.match(/^(\d{4})\.(\d{2})$/);
  if (ym) {
    const monthNum = Number(ym[2]);
    if (monthNum < 1 || monthNum > 12) return null;
    return Number(ym[1]) * 12 + monthNum;
  }
  const y = norm.match(/^(\d{4})$/);
  if (y) {
    return Number(y[1]) * 12 + 6;
  }
  return null;
}

export function normalizeBulletText(raw: string): string {
  return raw
    .replace(/^[\s•·\-*●▪■◆▸➢➤▶–—]+/, '')
    .replace(/^(?:\d{1,2}[.)、]|\(\d{1,2}\)|[①②③④⑤⑥⑦⑧⑨⑩])\s*/, '')
    .replace(/\s+/g, ' ')
    .replace(/([0-9]+)\s*%/g, '$1%')
    .trim();
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function parsePreservingUnknown(raw: unknown): z.infer<typeof ResumeDocumentSchema> {
  const doc = ResumeDocumentSchema.parse(raw);
  let preserved: Map<string, unknown> | undefined;
  const visit = (source: unknown, parsed: unknown, parent: string): void => {
    if (Array.isArray(source) && Array.isArray(parsed)) {
      source.forEach((item, index) => visit(item, parsed[index], `${parent}/${index}`));
      return;
    }
    const original = asRecord(source);
    const known = asRecord(parsed);
    if (!original || !known) return;
    for (const [key, value] of Object.entries(original)) {
      if (!parent && key === 'preservedUnknownFields') continue;
      const segment = key.replace(/~/g, '~0').replace(/\//g, '~1');
      const path = `${parent}/${segment}`;
      if (Object.hasOwn(known, key)) {
        visit(value, known[key], path);
      } else {
        preserved ??= new Map(Object.entries(doc.preservedUnknownFields ?? {}));
        // Keep legacy root names intact; nested keys use escaped JSON Pointers.
        const name = parent || key.startsWith('/') ? path : key;
        let slot = name;
        for (let i = 2; preserved.has(slot); i++) {
          if (JSON.stringify(preserved.get(slot)) === JSON.stringify(value)) break;
          slot = `${name}#${i}`;
        }
        preserved.set(slot, value);
      }
    }
  };
  visit(raw, doc, '');
  if (preserved) doc.preservedUnknownFields = Object.fromEntries(preserved);
  return doc;
}

/** Dual-read while 1.1 writers remain in use; never downgrade an explicit 2.0. */
export function migrateResumeDocument(raw: unknown): ResumeDocument {
  const obj = asRecord(raw) ?? {};
  const rawBasics = asRecord(obj.basics) ?? {};
  const rawLayout = asRecord(obj.layout) ?? {};
  const rawCompact = Number(rawLayout.compactLevel);
  const clampedCompact = Number.isFinite(rawCompact)
    ? Math.max(0, Math.min(100, Math.round(rawCompact)))
    : 0;

  const withDefaults = {
    ...obj,
    schemaVersion: obj.schemaVersion === '1.0' ? CURRENT_SCHEMA_VERSION : obj.schemaVersion,
    targetProfile: {
      ...DEFAULT_TARGET_PROFILE,
      ...asRecord(obj.targetProfile),
    },
    basics: {
      hasAvatar: false,
      ...rawBasics,
    },
    layout: {
      headingFont: 'auto',
      bodyFont: 'auto',
      autoBalanceOnePage: true,
      showAvatar: true,
      avatarShape: 'rounded',
      ...rawLayout,
      compactLevel: clampedCompact,
    },
  };
  return parsePreservingUnknown(withDefaults);
}

/** Upgrade explicitly, adding schema defaults without editing the user's text, dates or order. */
export function migrateAndNormalizeResume(raw: unknown): ResumeDocument {
  return { ...migrateResumeDocument(raw), schemaVersion: '2.0' };
}

export function normalizeResumeDocument(doc: ResumeDocument): ResumeDocument {
  return normalizeParsedResumeDocument(parsePreservingUnknown(doc));
}

function normalizeParsedResumeDocument(parsed: z.infer<typeof ResumeDocumentSchema>): ResumeDocument {
  return {
    ...parsed,
    title: parsed.title.trim() || '未命名简历',
    targetRole: parsed.targetRole.trim(),
    targetProfile: {
      ...DEFAULT_TARGET_PROFILE,
      ...parsed.targetProfile,
      roleSubcategory: (parsed.targetProfile?.roleSubcategory || '').trim(),
      targetIndustry: (parsed.targetProfile?.targetIndustry || '').trim(),
      availabilityStatus: (parsed.targetProfile?.availabilityStatus || '').trim(),
    },
    ...(parsed.audienceProfile && { audienceProfile: {
      ...parsed.audienceProfile,
      states: [...new Set(parsed.audienceProfile.states)].sort(),
    } }),
    customSections: (parsed.customSections || []).map((cs) => ({
      ...cs,
      title: cs.title.trim(),
      items: cs.items.map((item) => item.trim()).filter(Boolean),
    })),
    unmappedNotes: (parsed.unmappedNotes || '').trim(),
    basics: {
      ...parsed.basics,
      fullName: parsed.basics.fullName.trim(),
      headline: parsed.basics.headline.trim(),
      email: parsed.basics.email.trim(),
      phone: parsed.basics.phone.trim(),
      location: parsed.basics.location.trim(),
      website: parsed.basics.website.trim(),
      github: parsed.basics.github.trim(),
      yearsOfExperience: parsed.basics.yearsOfExperience.trim(),
      summary: parsed.basics.summary.replace(/\s+/g, ' ').trim(),
      hasAvatar: Boolean(parsed.basics.hasAvatar),
    },
    layout: {
      ...parsed.layout,
      headingFont: parsed.layout.headingFont || 'auto',
      bodyFont: parsed.layout.bodyFont || 'auto',
      compactLevel: Math.max(0, Math.min(100, Math.round(parsed.layout.compactLevel ?? 0))),
      autoBalanceOnePage: parsed.layout.autoBalanceOnePage ?? true,
      showAvatar: parsed.layout.showAvatar ?? true,
      avatarShape: parsed.layout.avatarShape || 'rounded',
    },
    experience: parsed.experience.map((exp) => ({
      ...exp,
      company: exp.company.trim(),
      role: exp.role.trim(),
      department: exp.department.trim(),
      location: exp.location.trim(),
      employmentType: exp.employmentType || 'full-time',
      startDate: normalizeDateToken(exp.startDate),
      endDate: normalizeDateToken(exp.endDate),
      techStack: Array.from(new Set(exp.techStack.map((t) => t.trim()).filter(Boolean))),
      bullets: exp.bullets
        .map((b) => ({
          ...b,
          text: normalizeBulletText(b.text),
        }))
        .filter((b) => b.text.length > 0),
    })),
    projects: parsed.projects.map((proj) => ({
      ...proj,
      name: proj.name.trim(),
      role: proj.role.trim(),
      projectType: proj.projectType || 'work',
      link: proj.link.trim(),
      startDate: normalizeDateToken(proj.startDate),
      endDate: normalizeDateToken(proj.endDate),
      summary: proj.summary.replace(/\s+/g, ' ').trim(),
      techStack: Array.from(new Set(proj.techStack.map((t) => t.trim()).filter(Boolean))),
      bullets: proj.bullets
        .map((b) => ({
          ...b,
          text: normalizeBulletText(b.text),
        }))
        .filter((b) => b.text.length > 0),
    })),
    skills: parsed.skills.map((group) => ({
      ...group,
      category: group.category.trim(),
      items: Array.from(new Set(group.items.map((item) => item.trim()).filter(Boolean))),
    })),
    education: parsed.education.map((edu) => ({
      ...edu,
      school: edu.school.trim(),
      degree: edu.degree.trim(),
      major: edu.major.trim(),
      location: edu.location.trim(),
      startDate: normalizeDateToken(edu.startDate),
      endDate: normalizeDateToken(edu.endDate),
      gpa: edu.gpa.trim(),
      honors: edu.honors.trim(),
    })),
    certifications: Array.from(new Set(parsed.certifications.map((c) => c.trim()).filter(Boolean))),
  };
}

export const channelDossierFields = {
  'cn-institutional': ['politicalStatus', 'nativePlace', 'ethnicity', 'birthDate', 'gender', 'maritalStatus', 'photoSpecNote'],
  'cn-platform-card': ['expectedSalary', 'earliestStartDate'],
  'international-en': ['linkedinUrl', 'workAuthorization'],
} as const satisfies Partial<Record<SubmissionTrackId, readonly string[]>>;
export type DossierField = (typeof channelDossierFields)[keyof typeof channelDossierFields][number];

const PRIVATE_FIELD_NAMES = new Set([
  ...Object.values(channelDossierFields).flat().map((key) => key.toLowerCase()),
  'currentsalary', 'desiredsalary', 'licenseno', 'accesspassword', 'idnumber', 'certificatenumber',
]);
const PRIVATE_FIELD_IN_TEXT = new RegExp('\\b(?:' + [...PRIVATE_FIELD_NAMES].join('|') + ')\\b', 'i');
const SENSITIVE_NUMBER_KEY = /^(?:licen[cs]e|id|identity|certificate|passport|document|credential)(?:no|number)$/i;
export const HIGH_ENTROPY_IDENTIFIER = /^(?=.{6,}$)(?:(?=.*[a-z])(?=.*\d)[a-z\d_./#-]+|\d{8,})$/i;

export function createPortfolioPasswordScrubber(doc: ResumeDocument): ((text: string) => string) | undefined {
  const passwords = new Set<string>();
  for (const block of doc.extensionBlocks ?? []) {
    for (const { fields } of block.entries) for (const [key, value] of Object.entries(fields)) {
      if (!/^accessPassword$/i.test(key)) continue;
      for (const scalar of Array.isArray(value) ? value : [value]) {
        if ((typeof scalar === 'string' || typeof scalar === 'number') && String(scalar).trim()) passwords.add(String(scalar).trim());
      }
    }
  }
  if (!passwords.size) return;
  const pattern = new RegExp([...passwords].sort((a, b) => b.length - a.length).map((value) => {
    const literal = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return value.length < 4 && /^[a-z\d]+$/i.test(value) ? `(?<![a-z\\d])${literal}(?![a-z\\d])` : literal;
  }).join('|'), 'gi');
  return (text) => text.replace(pattern, '[Redacted]');
}

export interface ResumeVisibilityOptions {
  purpose: 'a4-pdf' | 'public-export' | 'byok' | 'channel-draft';
  track?: SubmissionTrackId;
  allowOptInIds?: readonly string[];
}

/** The sharing view never carries the raw import, opaque backup data or private evidence excerpts. */
export function sanitizeResumeForVisibility(doc: ResumeDocument, options: ResumeVisibilityOptions): ResumeDocument {
  const {
    preservedUnknownFields: _unknown, importMeta: _import, unmappedNotes: _notes,
    extensionBlocks, evidenceRecords, ...view
  } = ResumeDocumentSchema.parse(doc);
  const optIns = new Set(options.allowOptInIds);
  const { track, purpose } = options;
  const dossierKeys: readonly string[] = purpose === 'channel-draft' && track && Object.hasOwn(channelDossierFields, track)
    ? channelDossierFields[track as keyof typeof channelDossierFields] : [];
  const scrubPassword = createPortfolioPasswordScrubber(doc);
  const hidden = new Set(view.layout.sectionSlots?.filter((slot) => !slot.visible).map(({ ref }) => ref));
  const blockedEvidenceIds = new Set<string>();
  const blockedSourceIds = new Set<string>();
  const ambiguousSources = new Set<string>();
  const numbers = new Set<string>();
  const blocks = extensionBlocks.flatMap((block): ExtensionBlock[] => {
    const dossier = block.kind === 'channel-dossier';
    const blockAllowed = !hidden.has('block:' + block.id) && block.visibility !== 'private' && (!dossier || dossierKeys.length > 0);
    const entries = block.entries.flatMap((entry): ExtensionBlockEntry[] => {
      const optedIn = optIns.has(block.id) || optIns.has(entry.id);
      const allowed = blockAllowed && entry.visibility !== 'private' &&
        (optedIn || (block.visibility !== 'review-before-share' && entry.visibility !== 'review-before-share'));
      const fields = Object.fromEntries(Object.entries(entry.fields).filter(([key, value]) => {
        if (value === undefined) return false;
        const safeKey = dossier ? dossierKeys.includes(key) : !PRIVATE_FIELD_NAMES.has(key.toLowerCase());
        if ((block.kind === 'credentials' && /^licenseNo$/i.test(key)) ||
            (dossier && (!allowed || !safeKey) && SENSITIVE_NUMBER_KEY.test(key))) {
          for (const raw of Array.isArray(value) ? value : [value]) {
            if (typeof raw === 'boolean') continue;
            const text = String(raw).trim();
            if (text && (block.kind === 'credentials' || HIGH_ENTROPY_IDENTIFIER.test(text))) {
              numbers.add(text);
              // Oversized decimal identifiers may already have been rounded by JSON number parsing.
              if (/^\d+$/.test(text) && Number.isFinite(Number(text))) numbers.add(String(Number(text)));
            }
          }
        }
        return safeKey;
      }));
      if (!allowed || !Object.keys(fields).length) {
        blockedSourceIds.add(entry.id);
        ambiguousSources.add(block.id);
        ambiguousSources.add(block.kind);
        for (const id of entry.evidenceIds ?? []) blockedEvidenceIds.add(id);
        return [];
      }
      return [{ ...entry, fields }];
    });
    if (!entries.length) {
      blockedSourceIds.add(block.id);
      ambiguousSources.add(block.kind);
      return [];
    }
    const title = !dossier ? block.title : track === 'cn-institutional' ? '报名表信息'
      : track === 'cn-platform-card' ? '平台卡片信息' : 'Application details';
    return [{ ...block, title, entries }];
  });

  const numberPattern = numbers.size ? new RegExp([...numbers].map((number) => {
    const literal = number.replace(/[.*+?^${}()|[\]\\]/g, (character) => '\\' + character);
    return HIGH_ENTROPY_IDENTIFIER.test(number) ? literal : '(?<![a-z0-9])' + literal + '(?![a-z0-9])';
  }).join('|'), 'i') : undefined;
  const sensitive = (text: string) => PRIVATE_FIELD_IN_TEXT.test(text) || numberPattern?.test(text) ||
    (scrubPassword && scrubPassword(text) !== text);
  const records = evidenceRecords.flatMap((record): EvidenceRecord[] => {
    if (blockedEvidenceIds.has(record.id) || record.visibility === 'private' ||
        (record.visibility === 'review-before-share' && !optIns.has(record.id))) return [];
    const source = record.sourceRef;
    if (source) {
      const sourceId = source.section.replace(/^block:/, '');
      if (blockedSourceIds.has(sourceId) || hidden.has('core:' + source.section) || hidden.has(source.section) ||
          hidden.has('custom:' + source.section) || (!source.itemId && ambiguousSources.has(sourceId)) ||
          (source.itemId && (blockedSourceIds.has(source.itemId) || hidden.has('custom:' + source.itemId))) ||
          (source.fieldPath && sensitive(source.fieldPath))) return [];
    }
    const value = Object.fromEntries(Object.entries(record.value).filter(([, field]) => field !== undefined));
    if (!Object.keys(value).length || sensitive(record.label) || Object.entries(value).some(([key, field]) =>
      sensitive(key) || sensitive(String(field)))) return [];
    if (!source) return [{ ...record, value }];
    const { excerpt: _excerpt, ...sourceRef } = source;
    return [{ ...record, value, sourceRef }];
  });
  const evidenceIds = new Set(records.map(({ id }) => id));
  for (const block of blocks) {
    for (const entry of block.entries) {
      if (entry.evidenceIds) entry.evidenceIds = entry.evidenceIds.filter((id) => evidenceIds.has(id));
    }
  }
  const blockRefs = new Set(blocks.map(({ id }) => `block:${id}`));
  const customSections = view.customSections.filter(({ id }) => !hidden.has(`custom:${id}`));
  const en = view.enTranslation;
  const projected = normalizeParsedResumeDocument({
    ...view,
    unmappedNotes: '',
    basics: hidden.has('core:summary') ? { ...view.basics, summary: '' } : view.basics,
    experience: hidden.has('core:experience') ? [] : view.experience,
    projects: hidden.has('core:projects') ? [] : view.projects,
    skills: hidden.has('core:skills') ? [] : view.skills,
    education: hidden.has('core:education') ? [] : view.education,
    certifications: hidden.has('core:certifications') ? [] : view.certifications,
    customSections,
    enTranslation: en && hidden.size ? {
      ...en,
      basics: en.basics && hidden.has('core:summary') ? { ...en.basics, summary: undefined } : en.basics,
      experience: hidden.has('core:experience') ? undefined : en.experience,
      projects: hidden.has('core:projects') ? undefined : en.projects,
      skills: hidden.has('core:skills') ? undefined : en.skills,
      education: hidden.has('core:education') ? undefined : en.education,
      certifications: hidden.has('core:certifications') ? undefined : en.certifications,
      customSections: en.customSections && Object.fromEntries(Object.entries(en.customSections)
        .filter(([id]) => !hidden.has(`custom:${id}`))),
    } : en,
    layout: {
      ...view.layout,
      sectionSlots: view.layout.sectionSlots?.filter(({ ref }) =>
        ref.startsWith('core:') || ref.startsWith('custom:') || blockRefs.has(ref)),
    },
    extensionBlocks: blocks,
    evidenceRecords: records,
  });
  if (scrubPassword) {
    // The schema parse copied these fields. Preserve IDs and enums for references and rendering.
    const scrubFields = (value: object) => {
      const fields = value as Record<string, unknown>;
      for (const key of Object.keys(fields)) {
        const field = fields[key];
        if (typeof field === 'string' && !/^(?:id|kind|projectType|employmentType|methodologyTag|visibility)$/i.test(key)) fields[key] = scrubPassword(field);
        else if (field && typeof field === 'object') scrubFields(field);
      }
    };
    for (const fields of [projected.basics, projected.experience, projected.projects, projected.skills, projected.education,
      projected.certifications, projected.customSections, projected.enTranslation, projected.extensionBlocks]) {
      if (fields) scrubFields(fields);
    }
  }
  return projected;
}

export function resolvePreferredPageLimit(doc: ResumeDocument): PreferredPageLimit {
  const target = doc.targetProfile?.preferredPageLimit;
  return target && target !== 'auto' ? target : doc.layout?.preferredPageLimit ?? 'auto';
}

/**
 * Deterministic 32-bit FNV-1a hash for snapshot fingerprinting and reproducible LLM seeds.
 */
export function computeDeterministicHash(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function computeResumeContentFingerprint(doc: ResumeDocument): string {
  const normalized = normalizeResumeDocument(doc);
  const canonicalPayload = JSON.stringify({
    locale: normalized.locale,
    targetRole: normalized.targetRole,
    targetJd: normalized.targetJd.trim(),
    // Keep both preferences in the fingerprint, even when one overrides the other at render time.
    targetProfile: normalized.targetProfile,
    basics: normalized.basics,
    experience: normalized.experience,
    projects: normalized.projects,
    skills: normalized.skills,
    education: normalized.education,
    certifications: normalized.certifications,
    customSections: normalized.customSections,
    audienceProfile: normalized.audienceProfile,
    extensionBlocks: normalized.extensionBlocks?.length ? normalized.extensionBlocks.map((block) => ({
      ...block,
      entries: block.entries.map((entry) => ({
        ...entry, fields: Object.fromEntries(Object.entries(entry.fields).sort(([a], [b]) => a < b ? -1 : a === b ? 0 : 1)),
      })),
    })) : undefined,
    evidenceRecords: normalized.evidenceRecords?.length ? normalized.evidenceRecords.map((record) => ({
      ...record, value: Object.fromEntries(Object.entries(record.value).sort(([a], [b]) => a < b ? -1 : a === b ? 0 : 1)),
    })) : undefined,
    sectionSlots: normalized.layout.sectionSlots,
    preferredPageLimit: normalized.layout.preferredPageLimit === 'auto' ? undefined : normalized.layout.preferredPageLimit,
  });
  return `rmp-${computeDeterministicHash(canonicalPayload).toString(16).padStart(8, '0')}`;
}

export const getResumeContentFingerprint = computeResumeContentFingerprint;
