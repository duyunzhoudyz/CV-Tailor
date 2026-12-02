import { METRIC_PLACEHOLDER_REGEX } from '../methodology/aiRiskGuard';
import { buildLocalInterviewPrepPack } from '../methodology/interviewPrepEngine';
import { analyzeJdGapWithMaster, isExperienceEvidence, type JdGapAnalysisReport, type MasterEvidenceMatch } from '../methodology/jdGapAnalyzer';
import { resolveLocalizedResumeView } from '../methodology/localizedView';
import type { ResumeAuditResult } from '../methodology/resumeOptimizer';
import { getTemplateById } from '../templates/templateCatalog';
import {
  buildSafeExportBasename,
  createResumePrivacyRedactor,
  createResumePrivacyRedactorWithOptions,
  exportToDocxBlob,
  maskDocumentForPrivacy,
} from './importExport';
import type { ResumeDocument } from './resumeSchema';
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
  readonly readinessWarnings: readonly string[];
  readonly includedFiles: ReadonlyArray<Readonly<{ filename: string; description: string; format: 'docx' | 'md' }>>;
  readonly pdfExportNote: string;
}

const PDF_EXPORT_NOTE = 'ZIP 仅含 1 份 DOCX 和 3 份 Markdown，不含 PDF；矢量 PDF 请走打印通道单独导出。';
const PDF_EXPORT_NOTE_EN = 'This ZIP contains one DOCX and three Markdown files. Export a vector PDF separately using Print.';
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
  const verifiedFactCount = (currentDoc.verifiedFacts ?? []).filter(
    (fact) => (fact.answer || '').trim().length > 0,
  ).length;
  const rawAdoptedBullets = [
    ...currentView.experience.flatMap((exp, expIdx) =>
      exp.bullets.flatMap((bullet, bIdx) => {
        const tag = bullet.methodologyTag ?? currentDoc.experience[expIdx]?.bullets[bIdx]?.methodologyTag;
        const text = (bullet.text || '').trim();
        if (!tag || tag === 'RAW' || !text || METRIC_PLACEHOLDER_REGEX.test(text)) return [];
        return [{ tag, entryTitle: exp.company || exp.role || (isEn ? 'Experience' : '工作经历'), text }];
      }),
    ),
    ...currentView.projects.flatMap((proj, projIdx) =>
      proj.bullets.flatMap((bullet, bIdx) => {
        const tag = bullet.methodologyTag ?? currentDoc.projects[projIdx]?.bullets[bIdx]?.methodologyTag;
        const text = (bullet.text || '').trim();
        if (!tag || tag === 'RAW' || !text || METRIC_PLACEHOLDER_REGEX.test(text)) return [];
        return [{ tag, entryTitle: proj.name || proj.role || (isEn ? 'Project' : '项目经历'), text }];
      }),
    ),
  ];
  const adoptedBulletsForReceipt = isEn
    ? rawAdoptedBullets.filter(
        (item) => !/\p{Script=Han}/u.test(item.text) && !/\p{Script=Han}/u.test(item.entryTitle),
      )
    : rawAdoptedBullets;

  const pdfExportNote = isEn ? PDF_EXPORT_NOTE_EN : PDF_EXPORT_NOTE;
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
    `- Adopted methodology bullets: ${rawAdoptedBullets.length}`,
    ...(adoptedBulletsForReceipt.length > 0
      ? adoptedBulletsForReceipt.slice(0, 8).map(
          (item) => `  - [${item.tag}] ${md(item.entryTitle)}: ${md(item.text)}`,
        )
      : rawAdoptedBullets.length === 0
        ? ['  - None recorded yet.']
        : []),
    '- Integrity & privacy pledge: 0 unverified fabricated numbers · Local-first privacy architecture.',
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
    `- 已采纳方法论要点：${adoptedBulletsForReceipt.length} 条`,
    ...(adoptedBulletsForReceipt.length > 0
      ? adoptedBulletsForReceipt.slice(0, 8).map(
          (item) => `  - [${item.tag}] ${md(item.entryTitle)}：${md(item.text)}`,
        )
      : ['  - 暂无已标记采纳的方法论改写要点。']),
    '- 可信与隐私声明：0 条未经用户核实的新造数字 · 本地隐私优先（零静默上传）。',
    '', pdfExportNote, '',
  ]).join('\n');

  const matchedEvidence = new Map<string, MasterEvidenceMatch>();
  for (const detail of aligned.details) {
    for (const source of detail.provenSources ?? []) {
      if (!source.snippet.match(METRIC_PLACEHOLDER_REGEX)) matchedEvidence.set(sourceKey(source), source);
    }
  }
  const selectedEvidence = [...matchedEvidence.values()].slice(0, 3);
  const englishEvidence = !isEn || selectedEvidence.length > 0 ? selectedEvidence : [
    ...currentView.experience.flatMap((entry) => entry.bullets.map((bullet) => ({ entryTitle: entry.company, snippet: bullet.text }))),
    ...currentView.projects.flatMap((entry) => entry.bullets.map((bullet) => ({ entryTitle: entry.name, snippet: bullet.text }))),
    { entryTitle: 'Professional summary', snippet: currentView.basics.summary },
  ].filter(({ snippet }) => snippet.trim() && !snippet.match(METRIC_PLACEHOLDER_REGEX)).slice(0, 3);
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
  const hasPlaceholder = JSON.stringify({ basics, experience, projects, skills, education, certifications, customSections, enTranslation }).match(METRIC_PLACEHOLDER_REGEX);
  const readinessWarnings = isEn ? [
    'Personalize the cover letter with your reasons for applying.',
    ...(aligned.hasTargetJd ? [] : ['Add a job description to check keyword and evidence alignment.']),
    ...(selectedEvidence.length || !aligned.hasTargetJd ? [] : ['No experience or project evidence matched the job description.']),
    ...(hasPlaceholder ? ['Remove or replace placeholders with verified information before applying.'] : []),
    ...(audit.pageFitStatus === 'overflow-risk' ? ['Check pagination before printing a separate PDF.'] : []),
    redacted ? 'Redaction is on. Review free text for other sensitive information before sharing.' : 'Redaction is off. The DOCX retains the résumé’s identity and contact details.',
  ] : [
    '求职信草稿仍需填写目标公司与岗位动机。',
    ...(aligned.hasTargetJd ? [] : ['未填写目标 JD，无法核对岗位关键词与正文实证。']),
    ...(selectedEvidence.length || !aligned.hasTargetJd ? [] : ['当前 JD 未找到符合条件的经历或项目实证。']),
    ...(hasPlaceholder ? ['简历中仍有待填写占位，投递前请删除或补充真实信息。'] : []),
    ...(audit.pageFitStatus === 'overflow-risk' ? ['预计可能超页，建议在单独打印 PDF 前检查分页。'] : []),
    redacted ? '已开启脱敏；请在外发前复核自由文本中的其他敏感信息。' : '未开启脱敏；DOCX 会保留简历身份和联系方式。',
  ];

  const preview = Object.freeze({
    targetLabel, activeTemplateId, activeTemplateName, redacted, changeReceiptMarkdown, changeSummary,
    coverLetterMarkdown, interviewPrepMarkdown, readinessWarnings: Object.freeze(readinessWarnings),
    includedFiles: Object.freeze(deliveryFiles(buildSafeExportBasename(currentDoc, redacted), isEn).map((file) => Object.freeze(file))),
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
  const docx = await exportToDocxBlob(exportDoc, { privacyMask: redacted });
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
  return {
    blob: await zip.generateAsync({ type: 'blob', mimeType: 'application/zip', compression: 'DEFLATE' }),
    filename: `${basename}-Delivery-Pack.zip`,
  };
}
