import {
  METRIC_PLACEHOLDER_REGEX,
  buildSummaryExtraNumericSources,
  resolveScopedVerifiedFacts,
  verifyEditedCandidate,
} from '../methodology/aiRiskGuard';
import { buildLocalInterviewPrepPack } from '../methodology/interviewPrepEngine';
import { analyzeJdGapWithMaster, isExperienceEvidence, type JdGapAnalysisReport, type MasterEvidenceMatch } from '../methodology/jdGapAnalyzer';
import { resolveLocalizedResumeView } from '../methodology/localizedView';
import { resolvePolicySync } from '../methodology/policy/policyResolver';
import { buildChannelDraftCard } from '../methodology/policy/resumeViewProjector';
import type { ResumeAuditResult } from '../methodology/resumeOptimizer';
import { getTemplateById } from '../templates/templateCatalog';
import {
  buildSafeExportBasename,
  createResumePrivacyRedactor,
  createResumePrivacyRedactorWithOptions,
  exportToDocxBlob,
  maskDocumentForPrivacy,
  projectResumeForOutput,
  resolveResumeOutputPolicy,
} from './importExport';
import { channelDossierFields, sanitizeResumeForVisibility, type ResumeDocument, type VerifiedFact } from './resumeSchema';
import { diffResumeDocuments } from './versionDiff';

interface JobDeliveryPackParams {
  currentDoc: ResumeDocument;
  baselineDoc?: ResumeDocument | null;
  masterDoc?: ResumeDocument | null;
  activeTemplateId: string;
  activeTemplateName: string;
  audit: ResumeAuditResult;
  jdGap: JdGapAnalysisReport;
  redacted?: boolean;
  allowOptInIds?: readonly string[];
}

export interface JobDeliveryPackPreview {
  readonly targetLabel: string;
  readonly activeTemplateId: string;
  readonly activeTemplateName: string;
  readonly redacted: boolean;
  readonly changeReceiptMarkdown: string;
  readonly changeSummary: Readonly<{
    hasComparison: boolean;
    totalChanges: number;
    changedBulletCount: number;
    matchedKeywordCount: number;
    recoveredEvidenceCount: number;
  }>;
  readonly coverLetterMarkdown: string;
  readonly interviewPrepMarkdown: string;
  readonly channelDraftMarkdown?: string;
  readonly readinessWarnings: readonly string[];
  readonly includedFiles: ReadonlyArray<Readonly<{ filename: string; description: string; format: 'docx' | 'md' }>>;
  readonly pdfExportNote: string;
}

const PDF_EXPORT_NOTE = 'ZIP 仅含 1 份 DOCX 和 3 份 Markdown，不含 PDF；矢量 PDF 请走打印通道单独导出。';
const PDF_EXPORT_NOTE_EN = 'This ZIP contains one DOCX and three Markdown files. Export a vector PDF separately using Print.';
const CHANNEL_DRAFT_FILENAME = '04-channel-draft.md';
const APPLICATION_MOTIVATION = '[待填：目标公司与岗位动机]';
const previewSourceParamsMap = new WeakMap<JobDeliveryPackPreview, JobDeliveryPackParams>();

function buildEmployerAliasReplacer(rawDoc: ResumeDocument, maskedDoc: ResumeDocument): (text: string) => string {
  const pairs: Array<[string, string]> = [];
  rawDoc.experience.forEach((exp, idx) => {
    const rawCompany = exp.company.trim();
    const maskedCompany = maskedDoc.experience[idx]?.company.trim();
    if (rawCompany && maskedCompany && rawCompany !== maskedCompany) {
      pairs.push([rawCompany, maskedCompany]);
    }
    const rawEnCompany = rawDoc.enTranslation?.experience?.[exp.id]?.company?.trim();
    const maskedEnCompany = maskedDoc.enTranslation?.experience?.[exp.id]?.company?.trim();
    if (rawEnCompany && maskedEnCompany && rawEnCompany !== maskedEnCompany) {
      pairs.push([rawEnCompany, maskedEnCompany]);
    }
  });
  if (pairs.length === 0) return (text) => text;
  pairs.sort((a, b) => b[0].length - a[0].length);
  return (text: string) => {
    let output = text;
    for (const [rawCompany, maskedCompany] of pairs) {
      output = output.split(rawCompany).join(maskedCompany);
    }
    return output;
  };
}

function deliveryFiles(basename: string, isEn = false) {
  return [
    { filename: `${basename}.docx`, description: isEn ? 'Editable Word résumé' : '可编辑 Word 简历', format: 'docx' },
    { filename: '01-change-receipt.md', description: isEn ? 'Tailored résumé change receipt' : '岗位定向变更回执', format: 'md' },
    { filename: '02-cover-letter.md', description: isEn ? 'Evidence-based cover letter draft' : '基于简历实证的求职信草稿', format: 'md' },
    { filename: '03-interview-prep.md', description: isEn ? 'Role-specific interview preparation' : '岗位与变更点面试追问提纲', format: 'md' },
  ] as const;
}

function sourceKey(source: MasterEvidenceMatch): string {
  return JSON.stringify([source.sourceType, source.sourceId, source.snippet.replace(/\s+/g, ' ').trim()]);
}

function escapeInlineMarkdown(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[\\`*_\[\]]/g, '\\$&');
}

const EN_FIELD_LABELS: Record<string, string> = {
  targetRole: 'Target role', targetJd: 'Job description', fullName: 'Name', headline: 'Headline', email: 'Email',
  phone: 'Phone', location: 'Location', website: 'Website', github: 'GitHub', yearsOfExperience: 'Years of experience',
  summary: 'Summary', experience: 'Experience order', projects: 'Project order', skills: 'Skill group order',
  education: 'Education order', customSections: 'Additional sections', enTranslation: 'English translation',
};

const EXTRA_PLACEHOLDER_SOURCE =
  '(?:[\\[［【]\\s*(?:请补充|待补充|请填写|待填写|请确认|待确认)[^\\]］】]*[\\]］】]|[(（]\\s*(?:请补充|待补充|请填写|待填写|请确认|待确认)[^)）]*[)）])';

const COMBINED_PLACEHOLDER_SOURCE = `(?:${METRIC_PLACEHOLDER_REGEX.source}|${EXTRA_PLACEHOLDER_SOURCE})`;
const STATELESS_PLACEHOLDER_REGEX = new RegExp(COMBINED_PLACEHOLDER_SOURCE);

function hasUnfilledPlaceholder(text: string | undefined): boolean {
  if (!text) return false;
  return STATELESS_PLACEHOLDER_REGEX.test(text);
}

function countUnfilledPlaceholdersInText(text: string | undefined): number {
  if (!text) return 0;
  return (text.match(new RegExp(COMBINED_PLACEHOLDER_SOURCE, 'g')) ?? []).length;
}

const KNOWN_CAPSULE_PROMPT_PREFIXES = [
  '用户与业务规模：',
  '业务与流量规模：',
  '覆盖系统范围：',
  '场景核心约束：',
  '业务推进机制：',
  '核心技术方案：',
  '关键工程机制：',
  '个人核心动作：',
  '核心业务结果：',
  '性能耗时变化：',
  '质量稳定结果：',
  '效率或成本收益：',
  'Business & user scale:',
  'System & traffic scale:',
  'Coverage scope:',
  'Core constraint:',
  'Workflow mechanism:',
  'Technical approach:',
  'Engineering mechanism:',
  'Personal contribution:',
  'Business outcome:',
  'Latency or cycle change:',
  'Quality & stability outcome:',
  'Efficiency or cost impact:',
] as const;

function stripCapsulePromptPrefixes(raw: string): string {
  if (!raw) return '';
  const segments = raw.split(/[；;]+/);
  const meaningful: string[] = [];
  for (const seg of segments) {
    let rest = seg.trim();
    if (!rest) continue;
    let strippedAny = true;
    while (strippedAny && rest) {
      strippedAny = false;
      for (const prefix of KNOWN_CAPSULE_PROMPT_PREFIXES) {
        const cleanPrefix = prefix.trim();
        if (rest.toLowerCase().startsWith(cleanPrefix.toLowerCase())) {
          rest = rest.slice(cleanPrefix.length).replace(/^[，,\s]+/, '').trim();
          strippedAny = true;
        }
      }
    }
    if (rest && !/^[^：:\r\n]{1,28}[：:]\s*$/.test(rest)) {
      meaningful.push(rest);
    }
  }
  return meaningful.join('；').trim();
}

function isFactTargetValidInDoc(targetRef: string | undefined, doc: ResumeDocument): boolean {
  const rawRef = (targetRef || '').trim();
  if (!rawRef) return false;
  const parts = rawRef
    .split(':')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return false;

  if (parts.length >= 3) {
    const [sec, itemId, bulletId] = parts;
    if (sec === 'experience') {
      const exp = doc.experience.find((e) => e.id === itemId);
      return Boolean(exp && exp.bullets.some((b) => b.id === bulletId));
    }
    if (sec === 'projects' || sec === 'project') {
      const proj = doc.projects.find((p) => p.id === itemId);
      return Boolean(proj && (bulletId === 'summary' || proj.bullets.some((b) => b.id === bulletId)));
    }
    return false;
  }

  if (parts.length === 2) {
    const [sec, targetId] = parts;
    if (sec === 'basics') return targetId === 'summary';
    if (sec === 'experience') {
      return doc.experience.some(
        (e) => e.id === targetId || e.bullets.some((b) => b.id === targetId),
      );
    }
    if (sec === 'projects' || sec === 'project') {
      return doc.projects.some(
        (p) => p.id === targetId || p.bullets.some((b) => b.id === targetId),
      );
    }
    if (sec === 'education') return doc.education.some((ed) => ed.id === targetId);
    if (sec === 'skills') return doc.skills.some((sk) => sk.id === targetId);
    return false;
  }

  const single = parts[0];
  if (single === 'target' || single === 'basics') return true;
  if (single === 'experience') return doc.experience.length > 0;
  if (single === 'projects') return doc.projects.length > 0;
  if (single === 'skills') return doc.skills.length > 0;
  if (single === 'education') return doc.education.length > 0;
  if (single === 'layout') return false;

  // Bare ID: valid only if it uniquely matches one existing item or bullet in the document
  let matches = 0;
  for (const exp of doc.experience) {
    if (exp.id === single) matches += 1;
    for (const b of exp.bullets) {
      if (b.id === single) matches += 1;
    }
  }
  for (const proj of doc.projects) {
    if (proj.id === single) matches += 1;
    for (const b of proj.bullets) {
      if (b.id === single) matches += 1;
    }
  }
  return matches === 1;
}

function filterValidVerifiedFacts(
  facts: VerifiedFact[] | undefined,
  doc: ResumeDocument,
): VerifiedFact[] {
  if (!facts || facts.length === 0) return [];
  return facts.filter((fact) => {
    const rawAnswer = (fact.answer || '').trim();
    if (!rawAnswer) return false;
    if (hasUnfilledPlaceholder(rawAnswer)) return false;
    const stripped = stripCapsulePromptPrefixes(rawAnswer);
    if (!stripped || !/[\p{L}\p{N}]/u.test(stripped) || hasUnfilledPlaceholder(stripped)) {
      return false;
    }
    return isFactTargetValidInDoc(fact.targetRef, doc);
  });
}

function countDocumentPlaceholders(doc: ResumeDocument, viewDoc: ResumeDocument): number {
  const fragments: string[] = [
    viewDoc.basics.headline,
    viewDoc.basics.summary,
    ...viewDoc.experience.flatMap((e) => [e.company, e.role, ...e.bullets.map((b) => b.text)]),
    ...viewDoc.projects.flatMap((p) => [
      p.name,
      p.role,
      p.summary || '',
      ...p.bullets.map((b) => b.text),
    ]),
    ...viewDoc.skills.flatMap((s) => [s.category, ...s.items]),
    ...viewDoc.education.flatMap((ed) => [ed.school, ed.degree, ed.major, ed.honors || '']),
    ...viewDoc.certifications,
    ...(viewDoc.customSections || []).flatMap((cs) => [cs.title, ...cs.items]),
  ];

  if (doc.locale === 'bilingual' && doc.enTranslation) {
    const en = doc.enTranslation;
    fragments.push(en.basics?.headline || '', en.basics?.summary || '');
    for (const exp of Object.values(en.experience ?? {})) {
      fragments.push(exp.company || '', exp.role || '', ...Object.values(exp.bullets ?? {}));
    }
    for (const proj of Object.values(en.projects ?? {})) {
      fragments.push(
        proj.name || '',
        proj.role || '',
        proj.summary || '',
        ...Object.values(proj.bullets ?? {}),
      );
    }
    for (const sk of Object.values(en.skills ?? {})) {
      fragments.push(sk.category || '', ...(sk.items ?? []));
    }
    fragments.push(...(en.certifications ?? []));
    for (const cs of Object.values(en.customSections ?? {})) {
      fragments.push(cs.title || '', ...(cs.items ?? []));
    }
  }

  let count = 0;
  for (const frag of fragments) {
    count += countUnfilledPlaceholdersInText(frag);
  }
  return count;
}

function countUnverifiedAddedNumbersAgainstBaseline(params: {
  currentDoc: ResumeDocument;
  currentView: ResumeDocument;
  baselineDoc: ResumeDocument;
  validFacts: VerifiedFact[];
  isEn: boolean;
}): number {
  const { currentDoc, currentView, baselineDoc, validFacts, isEn } = params;
  const baselineView = isEn
    ? resolveLocalizedResumeView({ ...baselineDoc, locale: 'en-US' })
    : baselineDoc;
  const auditCurrent = isEn ? currentView : currentDoc;

  let unverifiedCount = 0;

  if (auditCurrent.basics.summary.trim()) {
    const summaryFacts = resolveScopedVerifiedFacts(
      validFacts,
      { section: 'basics' },
      currentDoc,
    );
    const summaryAudit = verifyEditedCandidate(
      baselineView.basics.summary,
      auditCurrent.basics.summary,
      summaryFacts,
      {
        extraNumericSources: buildSummaryExtraNumericSources(baselineView),
      },
    );
    unverifiedCount += summaryAudit.unverifiedNumbers.length;
  }

  const baseExpById = new Map(baselineView.experience.map((e) => [e.id, e]));
  for (const exp of auditCurrent.experience) {
    const baseExp = baseExpById.get(exp.id);
    const baseBulletMap = new Map((baseExp?.bullets ?? []).map((b) => [b.id, b.text]));
    for (const bullet of exp.bullets) {
      if (!bullet.text.trim()) continue;
      const origText = baseBulletMap.get(bullet.id) ?? '';
      const scopedFacts = resolveScopedVerifiedFacts(
        validFacts,
        { section: 'experience', itemId: exp.id, bulletId: bullet.id },
        currentDoc,
      );
      const res = verifyEditedCandidate(origText, bullet.text, scopedFacts, {
        techStack: baseExp?.techStack ?? [],
      });
      unverifiedCount += res.unverifiedNumbers.length;
    }
  }

  const baseProjById = new Map(baselineView.projects.map((p) => [p.id, p]));
  for (const proj of auditCurrent.projects) {
    const baseProj = baseProjById.get(proj.id);
    if ((proj.summary || '').trim()) {
      const projSummaryFacts = resolveScopedVerifiedFacts(
        validFacts,
        { section: 'projects', itemId: proj.id },
        currentDoc,
      );
      const summaryRes = verifyEditedCandidate(
        baseProj?.summary ?? '',
        proj.summary ?? '',
        projSummaryFacts,
        { techStack: baseProj?.techStack ?? [] },
      );
      unverifiedCount += summaryRes.unverifiedNumbers.length;
    }
    const baseBulletMap = new Map((baseProj?.bullets ?? []).map((b) => [b.id, b.text]));
    for (const bullet of proj.bullets) {
      if (!bullet.text.trim()) continue;
      const origText = baseBulletMap.get(bullet.id) ?? '';
      const scopedFacts = resolveScopedVerifiedFacts(
        validFacts,
        { section: 'projects', itemId: proj.id, bulletId: bullet.id },
        currentDoc,
      );
      const res = verifyEditedCandidate(origText, bullet.text, scopedFacts, {
        techStack: baseProj?.techStack ?? [],
      });
      unverifiedCount += res.unverifiedNumbers.length;
    }
  }

  return unverifiedCount;
}

const CHANNEL_FIELD_LABELS: Record<string, string> = {
  fullName: '姓名', targetRole: '投递岗位', education: '教育背景', degree: '学历／学位', major: '专业',
  fullTimeExperience: '全职经历', statedExperience: '自述工作年限', professionalTitles: '专业技术职称',
  practiceQualifications: '执业资格', politicalStatus: '政治面貌', nativePlace: '籍贯／生源地',
  ethnicity: '民族', birthDate: '出生年月', gender: '性别', maritalStatus: '婚育状况',
  photoSpecNote: '证件照规格', expectedSalary: '期望薪资', earliestStartDate: '最快到岗时间',
  linkedinUrl: 'LinkedIn 主页', workAuthorization: '工作许可／签证状态',
  email: '电子邮箱', location: '所在地', summary: '个人简介', licenseNo: '证照编号', accessPassword: '访问密码',
};

const CHANNEL_FIELD_LABELS_EN: Record<string, string> = {
  fullName: 'Name', targetRole: 'Target role', education: 'Education', degree: 'Degree', major: 'Major',
  fullTimeExperience: 'Full-time experience', statedExperience: 'Reported work experience', professionalTitles: 'Professional titles',
  practiceQualifications: 'Practice qualifications', politicalStatus: 'Political affiliation', nativePlace: 'Place of origin',
  ethnicity: 'Ethnicity', birthDate: 'Date of birth', gender: 'Gender', maritalStatus: 'Marital and parental status',
  photoSpecNote: 'Photo requirements', expectedSalary: 'Expected salary', earliestStartDate: 'Earliest start date',
  linkedinUrl: 'LinkedIn profile', workAuthorization: 'Work authorization',
  email: 'Email', location: 'Location', summary: 'Summary', licenseNo: 'Credential number', accessPassword: 'Access password',
};

const EN_CHANNEL_DETAILS = {
  'cn-institutional': { title: 'Institutional application draft', hint: 'Verify formal names, requirements and timeline dates against the posting. Keep anonymous application materials separate.' },
  'cn-platform-card': { title: 'BOSS / Liepin online application draft', hint: 'Verify your target role, availability and platform fields before submitting.' },
  'international-en': { title: 'English application draft', hint: 'Verify your LinkedIn profile and work authorization. Omit the photo and EEO-sensitive fields.' },
} as const;
type ChannelTrack = keyof typeof EN_CHANNEL_DETAILS;
const channelTracks: readonly ChannelTrack[] = ['cn-institutional', 'cn-platform-card', 'international-en'];

function buildChannelDeliveryDetails({ currentDoc: doc, allowOptInIds }: JobDeliveryPackParams, scrubChannel?: (text: string) => string) {
  if (!doc.audienceProfile && !doc.extensionBlocks?.length) return { receiptLines: [] };
  const policy = resolveResumeOutputPolicy(doc) ?? resolvePolicySync({ careerStage: doc.targetProfile?.careerStage });
  const dossierEntries = doc.extensionBlocks?.filter(({ kind }) => kind === 'channel-dossier').flatMap(({ entries }) => entries) ?? [];
  const hasValue = (value: unknown) => value !== undefined && (Array.isArray(value)
    ? value.some((item) => String(item).trim()) : Boolean(String(value).trim()));
  const channelTrack = channelTracks.find((track) => track === policy.track.id)
    ?? channelTracks.find((track) => dossierEntries.some(({ fields }) => channelDossierFields[track].some((key) => hasValue(fields[key]))));
  const channelPolicy = channelTrack && (channelTrack === policy.track.id ? policy : resolvePolicySync({ ...policy, submissionTrack: channelTrack }));
  const card = channelPolicy ? buildChannelDraftCard(doc, channelPolicy, { allowOptInIds }) : undefined;
  const en = doc.locale === 'en-US';
  const labels = en ? CHANNEL_FIELD_LABELS_EN : CHANNEL_FIELD_LABELS;
  const colon = en ? ': ' : '：';
  const han = /\p{Script=Han}/u;
  const channelText = (text: string) => escapeInlineMarkdown(scrubChannel ? scrubChannel(text) : text);
  const fieldText = (text: string) => {
    const localized = en ? text.replace(/^(\d+) 个月全职经历$/, '$1 months full-time').replace(/^(?:至今|目前)$/, 'Present') : text;
    const safe = channelText(localized);
    return en && han.test(safe) ? '[Enter English translation]' : safe;
  };
  const projected = projectResumeForOutput(doc, policy, 'public-export');
  const channelBlocks = channelTrack && allowOptInIds?.length
    ? sanitizeResumeForVisibility(doc, { purpose: 'channel-draft', track: channelTrack, allowOptInIds }).extensionBlocks
    : undefined;
  const counts = new Map<string, number>();
  const authorized = new Set<string>();
  for (const block of doc.extensionBlocks ?? []) {
    const publicBlock = projected.extensionBlocks?.find(({ id }) => id === block.id);
    const channelBlock = block.kind === 'channel-dossier' ? channelBlocks?.find(({ id }) => id === block.id) : undefined;
    for (const { id, fields } of block.entries) {
      const publicFields = publicBlock?.entries.find((entry) => entry.id === id)?.fields;
      const channelFields = channelBlock?.entries.find((entry) => entry.id === id)?.fields;
      for (const [key, value] of Object.entries(fields)) {
        if (!hasValue(value) || hasValue(publicFields?.[key])) continue;
        const labelKey = /^licenseNo$/i.test(key) ? 'licenseNo' : /^accessPassword$/i.test(key) ? 'accessPassword' : key;
        const label = Object.hasOwn(labels, labelKey) ? labels[labelKey] : en ? 'Other protected field' : '其他受保护字段';
        if (channelFields?.[key] !== undefined && card?.fields[key] === String(value).trim() &&
            fieldText(card.fields[key]) !== '[Enter English translation]' && !authorized.has(label)) {
          authorized.add(label);
        } else {
          counts.set(label, (counts.get(label) ?? 0) + 1);
        }
      }
    }
  }
  const count = [...counts.values()].reduce((sum, n) => sum + n, 0);
  const receiptLines = en ? [
    '', '## Submission Track and Privacy Isolation', '',
    `- Submission track: ${policy.track.id}`,
    `- Structured fields withheld from DOCX and the channel draft: ${count}.`,
  ] : [
    '', '## 当前投递轨道与隐私隔离清单', '',
    `- 当前投递轨道：${policy.track.label}（${policy.track.id}）`,
    `- 已阻止写入 DOCX 的结构化私密或隐藏字段：${count} 项（不含本次获授权的渠道字段）`,
  ];
  receiptLines.push(...[...counts].map(([label, total]) => `  - ${label}${colon}${total}${en ? '' : ' 项'}`));
  if (!card || !channelTrack) return { receiptLines };
  receiptLines.push(en ? `- Separate channel draft: ${channelTrack}.` : `- 渠道草稿：${channelPolicy?.track.label}。`);
  if (authorized.size) receiptLines.push(en
    ? `- Authorized fields written only to the channel draft and excluded from DOCX: ${[...authorized].join(', ')}.`
    : `- 已获本次授权，仅写入独立渠道草稿，DOCX 不含：${[...authorized].join('、')}。`);

  const tags = (en ? card.tags.filter((tag) => !han.test(tag)) : card.tags).map(channelText);
  const englishDetails = EN_CHANNEL_DETAILS[channelTrack];
  const summary = en ? card.summary : undefined;
  const greeting = en ? 'Hello. I am interested in this role and would welcome the opportunity to discuss my experience.' : card.greeting;
  const statement = en ? (summary && !han.test(summary) ? summary : 'Thank you for considering my application. Please see the attached résumé for my qualifications.') : card.summary;
  const hints = en ? [englishDetails.hint, ...card.hints.filter((hint) => !han.test(hint) && hint !== englishDetails.hint)] : card.hints;
  return {
    receiptLines,
    channelDraftMarkdown: [
      `# ${channelText(en ? englishDetails.title : card.title)}`, '',
      ...Object.entries(card.fields).map(([key, value]) => `- ${labels[key] ?? key}${colon}${fieldText(value)}`),
      ...(tags.length ? [`- ${en ? 'Evidence tags' : '实证标签'}${colon}${tags.join(en ? ', ' : '、')}`] : []),
      ...(card.greeting && greeting ? ['', en ? '## Greeting' : '## 招呼语', '', channelText(greeting)] : []),
      ...(card.summary && statement ? ['', en ? '## Application statement' : '## 报名陈述', '', channelText(statement)] : []),
      ...(card.timeline?.length ? ['', en ? '## Education and work timeline' : '## 学习与工作时间轴', '', ...card.timeline.map(({ label, startDate, endDate }) =>
        `- ${fieldText(label)}${colon}${[startDate, endDate].map(fieldText).join(' — ')}`)] : []),
      '', en ? '## Before submitting' : '## 投递前核对', '', ...hints.map((hint) => `- ${channelText(hint)}`), '',
    ].join('\n'),
  };
}

export function buildJobDeliveryPackPreview(params: JobDeliveryPackParams): JobDeliveryPackPreview {
  const { currentDoc, baselineDoc, masterDoc, activeTemplateId, audit, jdGap, redacted = false } = params;
  const isEn = currentDoc.locale === 'en-US';
  const currentView = resolveLocalizedResumeView(currentDoc);
  const masterView = isEn && masterDoc ? resolveLocalizedResumeView({ ...masterDoc, locale: 'en-US' }) : masterDoc;
  const comparison = baselineDoc ?? masterDoc;
  const diff = comparison ? diffResumeDocuments(comparison, currentDoc) : null;
  const viewComparison = isEn && comparison ? resolveLocalizedResumeView({ ...comparison, locale: 'en-US' }) : comparison;
  const detailDiff = isEn && viewComparison ? diffResumeDocuments(viewComparison, currentView) : diff;
  const allDocs = [currentDoc, ...(baselineDoc ? [baselineDoc] : []), ...(masterDoc ? [masterDoc] : [])];
  const maskedCurrentDoc = redacted ? maskDocumentForPrivacy(currentDoc) : currentDoc;
  const replaceEmployers = redacted ? buildEmployerAliasReplacer(currentDoc, maskedCurrentDoc) : (text: string) => text;
  const scrub = redacted
    ? createResumePrivacyRedactor(...allDocs)
    : createResumePrivacyRedactorWithOptions(allDocs, { includeEmployers: false, includeLocations: false });
  // Markdown notes omit personal contact details in both modes; redacted mode enforces full employer/location/body privacy parity with DOCX.
  const inline = (text: string) => scrub(replaceEmployers(text)).replace(/\s+/g, ' ').trim();
  const md = (text: string) => escapeInlineMarkdown(inline(text));

  const sourceRole = currentDoc.targetRole.trim() || jdGap.inferredMeta.role;
  const role = isEn && (!sourceRole || sourceRole === currentDoc.basics.headline.trim() || /\p{Script=Han}/u.test(sourceRole))
    ? currentView.basics.headline.trim() || sourceRole : sourceRole;
  const suffix = ` · ${sourceRole}`;
  // Queue derivation keeps the raw JD intact and persists the company in the conventional document title.
  const company = jdGap.inferredMeta.company ||
    (sourceRole && currentDoc.title.endsWith(suffix) ? currentDoc.title.slice(0, -suffix.length) : '');
  const targetLabel = inline([company, role].filter(Boolean).join(' · ') || (isEn ? 'General application' : '通用定向投递'));
  const activeTemplateName = inline(params.activeTemplateName || activeTemplateId);

  const aligned = analyzeJdGapWithMaster({ currentDoc: currentView, masterDoc: masterView, targetJd: jdGap.targetJd || currentDoc.targetJd });
  const previousEvidence = comparison && masterDoc
    ? new Set(analyzeJdGapWithMaster({
        currentDoc: { ...(viewComparison ?? comparison), targetProfile: currentDoc.targetProfile }, targetJd: aligned.targetJd,
      }).provenKeywords)
    : null;
  const recovered = previousEvidence ? aligned.details.filter((detail) => {
    if (previousEvidence.has(detail.keyword) || !detail.masterHasExperienceEvidence) return false;
    const masterKeys = new Set(detail.masterSources?.filter(isExperienceEvidence).map(sourceKey));
    return detail.provenSources?.some((source) => masterKeys.has(sourceKey(source)));
  }) : [];

  const bulletChanges = [...(detailDiff?.experienceDiffs ?? []), ...(detailDiff?.projectDiffs ?? [])].flatMap((entry) =>
    entry.bulletDiffs.map((bullet) => ({ ...bullet, title: entry.title })),
  );
  const changeSummary = Object.freeze({
    hasComparison: Boolean(diff),
    totalChanges: diff?.summary.totalChanges ?? 0,
    changedBulletCount: bulletChanges.length,
    matchedKeywordCount: aligned.matchedKeywords.length,
    recoveredEvidenceCount: recovered.length,
  });
  const validVerifiedFacts = filterValidVerifiedFacts(currentDoc.verifiedFacts, currentDoc);
  const verifiedFactCount = validVerifiedFacts.length;
  const placeholderCount = countDocumentPlaceholders(currentDoc, currentView);
  const unverifiedAddedNumberCount = baselineDoc
    ? countUnverifiedAddedNumbersAgainstBaseline({
        currentDoc,
        currentView,
        baselineDoc,
        validFacts: validVerifiedFacts,
        isEn,
      })
    : null;

  const rawAdoptedBullets = [
    ...currentView.experience.flatMap((exp, expIdx) =>
      exp.bullets.flatMap((bullet, bIdx) => {
        const tag = bullet.methodologyTag ?? currentDoc.experience[expIdx]?.bullets[bIdx]?.methodologyTag;
        const text = (bullet.text || '').trim();
        if (!tag || tag === 'RAW' || !text || hasUnfilledPlaceholder(text)) return [];
        return [{ tag, entryTitle: exp.company || exp.role || (isEn ? 'Experience' : '工作经历'), text }];
      }),
    ),
    ...currentView.projects.flatMap((proj, projIdx) =>
      proj.bullets.flatMap((bullet, bIdx) => {
        const tag = bullet.methodologyTag ?? currentDoc.projects[projIdx]?.bullets[bIdx]?.methodologyTag;
        const text = (bullet.text || '').trim();
        if (!tag || tag === 'RAW' || !text || hasUnfilledPlaceholder(text)) return [];
        return [{ tag, entryTitle: proj.name || proj.role || (isEn ? 'Project' : '项目经历'), text }];
      }),
    ),
  ];
  const adoptedBulletsForReceipt = isEn
    ? rawAdoptedBullets.filter(
        (item) => !/\p{Script=Han}/u.test(item.text) && !/\p{Script=Han}/u.test(item.entryTitle),
      )
    : rawAdoptedBullets;

  const scrubChannel = redacted
    ? createResumePrivacyRedactorWithOptions(allDocs, { includeLocations: false, includeLinks: false })
    : undefined;
  const { receiptLines, channelDraftMarkdown } = buildChannelDeliveryDetails(params, scrubChannel);
  const pdfExportNote = channelDraftMarkdown
    ? (isEn ? 'This ZIP contains one DOCX and four Markdown files. Export a vector PDF separately using Print.'
      : 'ZIP 含 1 份 DOCX 和 4 份 Markdown。矢量 PDF 请走打印通道单独导出。')
    : (isEn ? PDF_EXPORT_NOTE_EN : PDF_EXPORT_NOTE);
  const changeReceiptMarkdown = (isEn ? [
    '# Tailored Résumé Change Receipt', '',
    `- Application target: ${md(targetLabel)}`,
    `- Template: ${md(activeTemplateName)}`,
    `- Résumé review score: ${audit.overallScore} (not a hiring probability)`,
    `- Changes: ${changeSummary.totalChanges}; experience and project bullet changes: ${changeSummary.changedBulletCount}`,
    `- Job description keywords matched: ${changeSummary.matchedKeywordCount} (${aligned.provenKeywords.length} supported by experience)`,
    `- Evidence restored from the master résumé: ${changeSummary.recoveredEvidenceCount}${recovered.length ? ` (${recovered.map(({ keyword }) => md(keyword)).join(', ')})` : ''}`,
    '', '## Change Details', '',
    ...(!diff ? ['No baseline or master résumé was provided for comparison.']
      : !diff.hasChanges ? ['No differences in the résumé content compared.']
        : [
            ...diff.basicsChanges.map((field) => `- Changed: ${EN_FIELD_LABELS[field.field.split('.')[0]] ?? 'Other résumé content'}`),
            ...[...(detailDiff?.experienceDiffs ?? []), ...(detailDiff?.projectDiffs ?? []), ...(detailDiff?.educationDiffs ?? [])].map((entry) =>
              `- ${entry.status === 'added' ? 'Added' : entry.status === 'removed' ? 'Removed' : 'Changed'}: ${md(entry.title)}`),
            ...(detailDiff?.skillDiffs ?? []).map((entry) => `- Skill group changed: ${md(entry.category)}`),
            ...(diff.summary.certificationsChanged ? [`- Certification changes: ${diff.summary.certificationsChanged}`] : []),
            ...bulletChanges.map((bullet) => `- ${md(bullet.title)}: ${[bullet.before, bullet.after].filter(Boolean).map(md).join(' → ')}`),
          ]),
    '', '## Evidence-Lock Receipt', '',
    `- Verified facts locked: ${verifiedFactCount}`,
    `- Unfilled placeholders: ${placeholderCount}`,
    `- Adopted methodology bullets: ${adoptedBulletsForReceipt.length}`,
    ...(adoptedBulletsForReceipt.length > 0
      ? adoptedBulletsForReceipt.slice(0, 8).map(
          (item) => `  - [${item.tag}] ${md(item.entryTitle)}: ${md(item.text)}`,
        )
      : ['  - None recorded yet.']),
    unverifiedAddedNumberCount !== null
      ? `- Integrity & privacy audit: ${unverifiedAddedNumberCount} unverified added number${unverifiedAddedNumberCount === 1 ? '' : 's'} vs. baseline, ${placeholderCount} unfilled placeholder${placeholderCount === 1 ? '' : 's'} · Local-first privacy architecture.`
      : `- Integrity & privacy audit: No baseline provided — summarized verified facts & placeholder scan (${placeholderCount} unfilled placeholder${placeholderCount === 1 ? '' : 's'}) · Local-first privacy architecture.`,
    ...receiptLines,
    '', pdfExportNote, '',
  ] : [
    '# 岗位定向变更回执', '',
    `- 投递目标：${md(targetLabel)}`,
    `- 当前版式：${md(activeTemplateName)}`,
    `- 简历诊断分：${audit.overallScore}（不代表录用概率）`,
    `- 变更条目：${changeSummary.totalChanges}；其中经历/项目要点变更 ${changeSummary.changedBulletCount} 条`,
    `- 命中 JD 关键词：${changeSummary.matchedKeywordCount}（正文实证 ${aligned.provenKeywords.length} 个）`,
    `- 已召回的母版正文关键词：${changeSummary.recoveredEvidenceCount}${recovered.length ? `（${recovered.map(({ keyword }) => md(keyword)).join('、')}）` : ''}`,
    '', '## 变更明细', '',
    ...(!diff ? ['未提供基线或母版，无法核对版本差异。']
      : !diff.hasChanges ? ['与对比版本在已比较的简历内容中无差异。']
        : [
            ...diff.basicsChanges.map((field) => `- 修改：${field.label}`),
            ...[...diff.experienceDiffs, ...diff.projectDiffs, ...diff.educationDiffs].map((entry) =>
              `- ${entry.status === 'added' ? '新增' : entry.status === 'removed' ? '移除' : '修改'}：${md(entry.title)}`),
            ...diff.skillDiffs.map((entry) => `- 技能分组变更：${md(entry.category)}`),
            ...(diff.summary.certificationsChanged ? [`- 证书变更：${diff.summary.certificationsChanged} 条`] : []),
            ...bulletChanges.map((bullet) => `- ${md(bullet.title)}：${[bullet.before, bullet.after].filter(Boolean).map(md).join(' → ')}`),
          ]),
    '', '## 零幻觉证据锁收据（Evidence-Lock Receipt）', '',
    `- 已核实事实数量：${verifiedFactCount} 条`,
    `- 待补充占位符数量：${placeholderCount} 处`,
    `- 已采纳方法论要点：${adoptedBulletsForReceipt.length} 条`,
    ...(adoptedBulletsForReceipt.length > 0
      ? adoptedBulletsForReceipt.slice(0, 8).map(
          (item) => `  - [${item.tag}] ${md(item.entryTitle)}：${md(item.text)}`,
        )
      : ['  - 暂无已标记采纳的方法论改写要点。']),
    unverifiedAddedNumberCount !== null
      ? `- 可信与隐私核查：较基线新增未核实数字 ${unverifiedAddedNumberCount} 处，待补充占位符 ${placeholderCount} 处 · 本地隐私优先（零静默上传）。`
      : `- 可信与隐私核查：未提供基线，已按当前已核实事实汇总（待补充占位符 ${placeholderCount} 处） · 本地隐私优先（零静默上传）。`,
    ...receiptLines,
    '', pdfExportNote, '',
  ]).join('\n');

  const matchedEvidence = new Map<string, MasterEvidenceMatch>();
  for (const detail of aligned.details) {
    for (const source of detail.provenSources ?? []) {
      if (!hasUnfilledPlaceholder(source.snippet)) matchedEvidence.set(sourceKey(source), source);
    }
  }
  const selectedEvidence = [...matchedEvidence.values()].slice(0, 3);
  const englishEvidence = !isEn || selectedEvidence.length > 0 ? selectedEvidence : [
    ...currentView.experience.flatMap((entry) => entry.bullets.map((bullet) => ({ entryTitle: entry.company, snippet: bullet.text }))),
    ...currentView.projects.flatMap((entry) => entry.bullets.map((bullet) => ({ entryTitle: entry.name, snippet: bullet.text }))),
    { entryTitle: 'Professional summary', snippet: currentView.basics.summary },
  ].filter(({ snippet }) => snippet.trim() && !hasUnfilledPlaceholder(snippet)).slice(0, 3);
  const coverLetterMarkdown = (isEn ? [
    '# Cover Letter Draft', '',
    `${company ? `Dear ${md(company)} Hiring Team` : 'Dear Hiring Team'},`, '',
    role ? `I am writing to apply for the ${md(role)} role.` : 'I am writing to express interest in joining your team.',
    '', '[Add why this company and role interest you.]', '',
    ...(englishEvidence.length ? [
      'Here are a few examples from my experience:', '',
      ...englishEvidence.map(({ entryTitle, snippet }) => `- ${md(entryTitle)}: ${md(snippet)}`),
    ] : ['[Add a specific example that demonstrates a requirement of the role.]']),
    '', 'Thank you for considering my application. I would welcome the opportunity to discuss how I could contribute.', '',
  ] : [
    '# 求职信草稿', '',
    `${company ? `${md(company)}招聘团队` : '招聘团队'}，您好：`, '',
    role ? `我希望申请「${md(role)}」岗位。` : '我希望申请贵团队的开放岗位。',
    '', APPLICATION_MOTIVATION, '',
    ...(selectedEvidence.length ? [
      '以下是我简历中与岗位要求相关的经历：', '',
      ...selectedEvidence.map((source) => `- ${md(source.entryTitle)}：${md(source.snippet)}`),
    ] : ['尚未找到与当前 JD 对应的经历或项目正文实证，请从真实经历中补写。']),
    '', '感谢您审阅我的申请，期待进一步交流。', '',
  ]).join('\n');

  const interviewPrepMarkdown = isEn ? [
    '# Interview Preparation', '', `Application target: ${md(targetLabel)}`, '',
    'Use verifiable facts and distinguish your contribution from the team’s work.', '',
    ...(englishEvidence.length ? ['## Evidence to Discuss', '', ...englishEvidence.map(({ entryTitle, snippet }) =>
      `- ${md(entryTitle)}: “${md(snippet)}” What did you own, and how did you verify the outcome?`), '',
    ] : []),
    ...(bulletChanges.some((bullet) => bullet.after) ? [
      '## Follow-up on Changes', '', ...bulletChanges.filter((bullet) => bullet.after).slice(0, 5).map((bullet) =>
        `- ${md(bullet.title)}: “${md(bullet.after)}” What evidence supports this version of the claim?`), '',
    ] : []),
    '## STAR Practice', '',
    '- Situation and task: What problem were you solving, and what constraints mattered?',
    '- Action: What did you do personally, and why did you choose that approach?',
    '- Result: What changed, how was it measured, and what would you do differently?', '',
  ].join('\n') : [
    '# 面试追问提纲', '', `岗位：${md(targetLabel)}`, '',
    '以下为练习题；请区分个人贡献与团队成果，用可核实的事实作答。', '',
    ...(selectedEvidence.length ? [
      '## 岗位实证追问', '',
      ...selectedEvidence.map((source) => `- ${md(source.entryTitle)}：「${md(source.snippet)}」中，你具体承担了什么？如何核实结果？`),
      '',
    ] : []),
    ...(bulletChanges.some((bullet) => bullet.after) ? [
      '## 变更点追问', '',
      ...bulletChanges.filter((bullet) => bullet.after).slice(0, 5).map((bullet) =>
        `- ${md(bullet.title)}：「${md(bullet.after)}」和旧版相比更强调了什么事实？能用哪些记录核实？`),
      '',
    ] : []),
    '## STAR 复盘', '',
    ...buildLocalInterviewPrepPack({ ...maskedCurrentDoc, targetRole: role }, audit).pressureQuestions.flatMap((question) => [
      `### ${md(question.question)}`,
      `- 背景与任务：${md(question.starAnswerFramework.situationTask)}`,
      `- 个人行动：${md(question.starAnswerFramework.action)}`,
      `- 真实结果：${md(question.starAnswerFramework.result)}`,
      ...question.followUpProbes.map((probe) => `- 追问：${md(probe)}`), '',
    ]),
  ].join('\n');

  const { basics, experience, projects, skills, education, certifications, customSections, enTranslation } = currentDoc;
  const hasPlaceholder =
    placeholderCount > 0 ||
    hasUnfilledPlaceholder(
      JSON.stringify({ basics, experience, projects, skills, education, certifications, customSections, enTranslation }),
    );
  const readinessWarnings = isEn ? [
    'Personalize the cover letter with your reasons for applying.',
    ...(aligned.hasTargetJd ? [] : ['Add a job description to check keyword and evidence alignment.']),
    ...(selectedEvidence.length || !aligned.hasTargetJd ? [] : ['No experience or project evidence matched the job description.']),
    ...(hasPlaceholder ? ['Remove or replace placeholders with verified information before applying.'] : []),
    ...(audit.pageFitStatus === 'overflow-risk' ? ['Check pagination before printing a separate PDF.'] : []),
    redacted ? 'Redaction is on. Employer names are replaced; review free text for other sensitive information before sharing.' : 'Redaction is off. The DOCX retains the résumé’s identity and contact details.',
  ] : [
    '求职信草稿仍需填写目标公司与岗位动机。',
    ...(aligned.hasTargetJd ? [] : ['未填写目标 JD，无法核对岗位关键词与正文实证。']),
    ...(selectedEvidence.length || !aligned.hasTargetJd ? [] : ['当前 JD 未找到符合条件的经历或项目实证。']),
    ...(hasPlaceholder ? ['简历中仍有待填写占位，投递前请删除或补充真实信息。'] : []),
    ...(audit.pageFitStatus === 'overflow-risk' ? ['预计可能超页，建议在单独打印 PDF 前检查分页。'] : []),
    redacted ? '已开启脱敏并替换雇主名称；请在外发前复核自由文本中的其他敏感信息。' : '未开启脱敏；DOCX 会保留简历身份和联系方式。',
  ];

  const preview = Object.freeze({
    targetLabel, activeTemplateId, activeTemplateName, redacted, changeReceiptMarkdown, changeSummary,
    coverLetterMarkdown, interviewPrepMarkdown, channelDraftMarkdown, readinessWarnings: Object.freeze(readinessWarnings),
    includedFiles: Object.freeze([
      ...deliveryFiles(buildSafeExportBasename(currentDoc, redacted), isEn),
      ...(channelDraftMarkdown ? [{ filename: CHANNEL_DRAFT_FILENAME, description: isEn ? 'Channel application draft' : '渠道专属投递草稿', format: 'md' as const }] : []),
    ].map((file) => Object.freeze(file))),
    pdfExportNote,
  });
  previewSourceParamsMap.set(preview, params);
  return preview;
}

export async function exportJobDeliveryPackZip(
  pack: JobDeliveryPackPreview,
  doc: ResumeDocument,
  options?: { redacted?: boolean; templateId?: string },
): Promise<{ blob: Blob; filename: string }> {
  const redacted = pack.redacted || options?.redacted === true;
  const basename = buildSafeExportBasename(doc, redacted);
  const [resumeFile, receiptFile, letterFile, interviewFile] = deliveryFiles(basename);
  const template = getTemplateById(options?.templateId || pack.activeTemplateId || doc.layout.templateId);
  const exportDoc = { ...doc, layout: { ...doc.layout, templateId: template.id } };
  const policy = resolveResumeOutputPolicy(exportDoc) ?? resolvePolicySync({ userOverrides: { showAvatar: exportDoc.layout.showAvatar } });
  const docx = await exportToDocxBlob(exportDoc, { privacyMask: redacted, showAvatar: policy.showAvatar });
  const docxBytes = typeof docx.arrayBuffer === 'function' ? await docx.arrayBuffer() : await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(docx);
  });

  const sourceParams = previewSourceParamsMap.get(pack);
  const effectivePack =
    redacted && !pack.redacted && sourceParams
      ? buildJobDeliveryPackPreview({
          ...sourceParams,
          currentDoc: doc,
          activeTemplateId: template.id,
          activeTemplateName: template.name,
          redacted: true,
        })
      : pack;
  const extraDocs = sourceParams
    ? [
        ...(sourceParams.baselineDoc ? [sourceParams.baselineDoc] : []),
        ...(sourceParams.masterDoc ? [sourceParams.masterDoc] : []),
      ]
    : [];
  const scrub = redacted ? createResumePrivacyRedactor(doc, ...extraDocs) : (value: string) => value;
  const receipt = template.id === effectivePack.activeTemplateId ? effectivePack.changeReceiptMarkdown
    : effectivePack.changeReceiptMarkdown.replace(/^- (?:当前版式：|Template: ).*$/m, (line) =>
      `${line.startsWith('- Template: ') ? '- Template: ' : '- 当前版式：'}${escapeInlineMarkdown(template.name)}`);
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const fileOptions = { date: new Date('2000-01-01T00:00:00Z') };
  zip.file(resumeFile.filename, docxBytes, fileOptions);
  zip.file(receiptFile.filename, scrub(receipt), fileOptions);
  zip.file(letterFile.filename, scrub(effectivePack.coverLetterMarkdown), fileOptions);
  zip.file(interviewFile.filename, scrub(effectivePack.interviewPrepMarkdown), fileOptions);
  if (effectivePack.channelDraftMarkdown) {
    const channelDraft = redacted && !effectivePack.redacted
      ? createResumePrivacyRedactorWithOptions([doc, ...extraDocs], { includeLocations: false, includeLinks: false })(effectivePack.channelDraftMarkdown)
      : effectivePack.channelDraftMarkdown;
    zip.file(CHANNEL_DRAFT_FILENAME, channelDraft, fileOptions);
  }
  return {
    blob: await zip.generateAsync({ type: 'blob', mimeType: 'application/zip', compression: 'DEFLATE' }),
    filename: `${basename}-Delivery-Pack.zip`,
  };
}
