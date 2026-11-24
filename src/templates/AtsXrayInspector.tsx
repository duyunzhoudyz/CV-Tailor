import React, { useMemo, useState } from 'react';
import { ResumeDocument } from '../core/resumeSchema';
import { ResumeAuditReport } from '../methodology/resumeAuditEngine';
import {
  getTemplateManifest,
  type TemplateRenderManifest,
} from './renderer/templateManifest';
import {
  RiAlertLine,
  RiCheckboxCircleLine,
  RiCloseCircleLine,
  RiFileCopy2Line,
  RiFileSearchLine,
  RiShieldCheckLine,
  RiUploadCloud2Line,
} from '@remixicon/react';
import { Chip, type ChipColor } from '@/components/base/badges/chip';
import { Button } from '@/components/base/buttons/button';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import { cx } from '@/utils/cx';

export type AtsCheckStatus = 'pass' | 'warn' | 'fail';

export interface AtsStructuralCheckItem {
  id:
    | 'layout-columns'
    | 'contact-completeness'
    | 'date-consistency'
    | 'core-sections'
    | 'text-purity';
  label: string;
  status: AtsCheckStatus;
  badge: string;
  detail: string;
}

export interface AtsStructuralReadabilityReport {
  score: number;
  atsDimensionScore: number;
  isMultiColumn: boolean;
  templateId: string;
  shell: TemplateRenderManifest['shell'];
  layoutVariant: TemplateRenderManifest['layoutVariant'];
  checks: AtsStructuralCheckItem[];
}

const STANDARD_DATE_TOKEN_REGEX = /^\d{4}\.(0[1-9]|1[0-2])$/;
const HIDDEN_OR_CONTROL_CHAR_REGEX =
  /[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uE000-\uF8FF]/;
const EXCESSIVE_WHITESPACE_REGEX = /\n{3,}|[ \t]{5,}/;

function isStandardAtsDate(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return (
    STANDARD_DATE_TOKEN_REGEX.test(trimmed) ||
    trimmed === '至今' ||
    /^present$/i.test(trimmed)
  );
}

/**
 * Pure deterministic ATS structural readability evaluator shared by the UI and regression tests.
 */
export function evaluateAtsStructuralReadability(
  doc: ResumeDocument,
  audit: ResumeAuditReport
): AtsStructuralReadabilityReport {
  const manifest = getTemplateManifest(doc.layout.templateId);
  const isMultiColumn =
    manifest.shell === 'sidebar' ||
    manifest.shell === 'split' ||
    manifest.layoutVariant === 'deedy-modern';

  let score = 100;
  const checks: AtsStructuralCheckItem[] = [];

  // 1. Single-column vs multi-column layout risk
  if (isMultiColumn) {
    score -= 14;
    checks.push({
      id: 'layout-columns',
      label: '版式流向与单双栏解析',
      status: 'warn',
      badge: '双栏风险',
      detail: `当前模板（${manifest.id}）为双栏/侧栏版式，部分老旧 ATS 线性抽取时存在跨栏串行风险；网申机筛建议优先切换单栏模板。`,
    });
  } else {
    checks.push({
      id: 'layout-columns',
      label: '版式流向与单双栏解析',
      status: 'pass',
      badge: '零串栏',
      detail: `当前模板（${manifest.id}）为单栏线性流排版，北森、Moka、Greenhouse 自上而下抽取零串栏风险。`,
    });
  }

  // 2. Contact completeness (email + phone)
  const email = (doc.basics.email || '').trim();
  const phone = (doc.basics.phone || '').trim();
  const hasEmail = Boolean(email);
  const hasValidEmail = hasEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const hasPhone = Boolean(phone);

  if (!hasEmail || !hasPhone) {
    const missing: string[] = [];
    if (!hasEmail) missing.push('电子邮箱');
    if (!hasPhone) missing.push('联系电话');
    score -= missing.length === 2 ? 32 : 24;
    checks.push({
      id: 'contact-completeness',
      label: '联系方式字段完整度',
      status: 'fail',
      badge: '缺失高风险',
      detail: `缺少${missing.join('与')}，招聘系统无法建立唯一候选人主档案或触发面试通知。`,
    });
  } else if (!hasValidEmail) {
    score -= 10;
    checks.push({
      id: 'contact-completeness',
      label: '联系方式字段完整度',
      status: 'warn',
      badge: '邮箱格式异常',
      detail: `已检测到手机与邮箱，但邮箱「${email}」格式不规范，可能导致自动去重与回信失败。`,
    });
  } else {
    checks.push({
      id: 'contact-completeness',
      label: '联系方式字段完整度',
      status: 'pass',
      badge: '完整可索引',
      detail: '电子邮箱与联系电话齐全且格式规范，可稳定完成 ATS 主索引建档。',
    });
  }

  // 3. Date format consistency (YYYY.MM / 至今 ratio)
  const dateTokens = [
    ...doc.experience.flatMap((e) => [e.startDate, e.endDate]),
    ...doc.projects.flatMap((p) => [p.startDate, p.endDate]),
    ...doc.education.flatMap((ed) => [ed.startDate, ed.endDate]),
  ]
    .map((t) => (t || '').trim())
    .filter(Boolean);

  if (dateTokens.length === 0) {
    score -= 10;
    checks.push({
      id: 'date-consistency',
      label: '时间轴日期格式一致性',
      status: 'warn',
      badge: '待补充日期',
      detail: '尚未检测到起止年月字段，ATS 将无法自动计算工作年限与时间连续性。',
    });
  } else {
    const validCount = dateTokens.filter(isStandardAtsDate).length;
    const ratio = validCount / dateTokens.length;
    const pct = Math.round(ratio * 100);
    if (ratio === 1) {
      checks.push({
        id: 'date-consistency',
        label: '时间轴日期格式一致性',
        status: 'pass',
        badge: '100% 规范',
        detail: `共 ${dateTokens.length} 个时间标记，全部符合 YYYY.MM / 至今 标准，机筛工龄计算精准。`,
      });
    } else if (ratio >= 0.75) {
      score -= 8;
      checks.push({
        id: 'date-consistency',
        label: '时间轴日期格式一致性',
        status: 'warn',
        badge: `${pct}% 规范`,
        detail: `${validCount}/${dateTokens.length} 个时间符合 YYYY.MM / 至今，建议统一其余日期格式避免年限误判。`,
      });
    } else {
      score -= 16;
      checks.push({
        id: 'date-consistency',
        label: '时间轴日期格式一致性',
        status: 'fail',
        badge: `${pct}% 规范`,
        detail: `仅 ${validCount}/${dateTokens.length} 个时间符合 YYYY.MM / 至今，非标准日期易导致 ATS 时间轴解析错乱。`,
      });
    }
  }

  // 4. Required core sections & standard heading recognition
  const hasName = Boolean((doc.basics.fullName || '').trim());
  const hasExpOrProj = doc.experience.length > 0 || doc.projects.length > 0;
  const hasEdu = doc.education.length > 0;
  const hasSkills = doc.skills.some((s) => s.items.some((item) => item.trim().length > 0));
  const coreSectionFlags = [
    { label: '姓名', ok: hasName },
    { label: '工作/项目经历', ok: hasExpOrProj },
    { label: '教育背景', ok: hasEdu },
    { label: '专业技能', ok: hasSkills },
  ];
  const presentCoreCount = coreSectionFlags.filter((item) => item.ok).length;
  const missingCoreLabels = coreSectionFlags
    .filter((item) => !item.ok)
    .map((item) => item.label);

  if (presentCoreCount === 4) {
    checks.push({
      id: 'core-sections',
      label: '核心章节与标题识别',
      status: 'pass',
      badge: '4/4 完整',
      detail: '姓名、经历/项目、教育背景、专业技能四大核心区块齐全，均采用标准 ATS 章节标题。',
    });
  } else if (!hasName || !hasExpOrProj || missingCoreLabels.length >= 2) {
    score -= 24;
    checks.push({
      id: 'core-sections',
      label: '核心章节与标题识别',
      status: 'fail',
      badge: `${presentCoreCount}/4 缺项`,
      detail: `缺少关键区块：${missingCoreLabels.join('、')}，招聘系统将无法完成基础结构化归档。`,
    });
  } else {
    score -= 10;
    checks.push({
      id: 'core-sections',
      label: '核心章节与标题识别',
      status: 'warn',
      badge: `${presentCoreCount}/4 完整`,
      detail: `缺少「${missingCoreLabels.join('、')}」区块，建议补全以提升标准章节标题识别率。`,
    });
  }

  // 5. Text purity (zero-width/hidden chars & excessive blank lines)
  const allTextFragments: string[] = [
    doc.basics.fullName,
    doc.basics.headline,
    doc.basics.email,
    doc.basics.phone,
    doc.basics.location,
    doc.basics.website || '',
    doc.basics.github || '',
    doc.basics.summary,
    ...doc.experience.flatMap((e) => [
      e.company,
      e.role,
      e.department || '',
      ...e.techStack,
      ...e.bullets.map((b) => b.text),
    ]),
    ...doc.projects.flatMap((p) => [
      p.name,
      p.role,
      p.summary || '',
      ...p.techStack,
      ...p.bullets.map((b) => b.text),
    ]),
    ...doc.skills.flatMap((s) => [s.category, ...s.items]),
    ...doc.education.flatMap((ed) => [ed.school, ed.degree, ed.major, ed.gpa || '', ed.honors || '']),
    ...doc.certifications,
    ...(doc.customSections || []).flatMap((cs) => [cs.title, ...cs.items]),
  ];

  const hasHiddenChars = allTextFragments.some((text) => HIDDEN_OR_CONTROL_CHAR_REGEX.test(text));
  const hasExcessiveWhitespace = allTextFragments.some((text) =>
    EXCESSIVE_WHITESPACE_REGEX.test(text)
  );

  if (hasHiddenChars) {
    score -= 18;
    checks.push({
      id: 'text-purity',
      label: '文本流纯净度检测',
      status: 'fail',
      badge: '含异常字符',
      detail: '检测到零宽字符、控制符或私有区图标字符，可能导致 ATS 分词中断或触发防作弊降权。',
    });
  } else if (hasExcessiveWhitespace) {
    score -= 8;
    checks.push({
      id: 'text-purity',
      label: '文本流纯净度检测',
      status: 'warn',
      badge: '含超长空白',
      detail: '检测到连续 3 行以上空行或超长空格缩进，建议清理以防止机筛段落错误切分。',
    });
  } else {
    checks.push({
      id: 'text-purity',
      label: '文本流纯净度检测',
      status: 'pass',
      badge: '纯净文本',
      detail: '未检出隐藏字符、控制符或异常超长空行，纯矢量 UTF-8 文本可直接无损复制。',
    });
  }

  const atsDimensionScore = audit.dimensions.find((d) => d.key === 'ats')?.score ?? 100;

  return {
    score: Math.max(0, Math.min(100, score)),
    atsDimensionScore,
    isMultiColumn,
    templateId: manifest.id,
    shell: manifest.shell,
    layoutVariant: manifest.layoutVariant,
    checks,
  };
}

export interface AtsXrayInspectorProps {
  document: ResumeDocument;
  audit: ResumeAuditReport;
  onAdoptKeyword?: (keyword: string) => void;
  onOpenImportModal?: () => void;
  onOpenQuickApplyCopy?: () => void;
}

const STATUS_CHIP_COLOR: Record<AtsCheckStatus, ChipColor> = {
  pass: 'lime',
  warn: 'yellow',
  fail: 'rose',
};

function renderStatusIcon(status: AtsCheckStatus) {
  if (status === 'pass') {
    return <RiCheckboxCircleLine className="size-4 shrink-0 text-status-lime-text" aria-hidden />;
  }
  if (status === 'warn') {
    return <RiAlertLine className="size-4 shrink-0 text-status-yellow-text" aria-hidden />;
  }
  return <RiCloseCircleLine className="size-4 shrink-0 text-status-rose-text" aria-hidden />;
}

/**
 * Simulates how enterprise ATS systems (Greenhouse, Lever, Moka, Beisen) tokenize and extract
 * structured fields from the resume DOM stream.
 */
export const AtsXrayInspector: React.FC<AtsXrayInspectorProps> = ({
  document: doc,
  audit,
  onAdoptKeyword,
  onOpenImportModal,
  onOpenQuickApplyCopy,
}) => {
  const [skillViewMode, setSkillViewMode] = useState<'plain' | 'pills'>('plain');

  const structuralReport = useMemo(
    () => evaluateAtsStructuralReadability(doc, audit),
    [doc, audit]
  );

  const skillPlainLines = useMemo(
    () =>
      doc.skills
        .filter((s) => s.category.trim() || s.items.length > 0)
        .map((s) => `${s.category || '专业技能'}: ${s.items.join(', ')}`),
    [doc.skills]
  );

  return (
    <div className="mx-auto w-full max-w-[210mm] rounded-3xl border border-border-button-default bg-background-primary-default p-6 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-separator-border pb-4">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-xl bg-status-blue-background text-status-blue-text">
            <RiFileSearchLine className="size-5" aria-hidden />
          </div>
          <div>
            <h2 className="text-headline-medium text-text-primary">
              ATS 机器解析透视图
            </h2>
            <p className="text-caption-1-regular text-text-secondary">
              模拟北森、Moka、Greenhouse 等招聘系统对当前简历的抽取结果
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenImportModal ? (
            <Button
              variant="secondary"
              size="small"
              leadingIcon={RiUploadCloud2Line}
              onClick={onOpenImportModal}
            >
              导入外部 PDF/DOCX 验 ATS
            </Button>
          ) : null}
          {onOpenQuickApplyCopy ? (
            <Button
              variant="secondary"
              size="small"
              leadingIcon={RiFileCopy2Line}
              onClick={onOpenQuickApplyCopy}
            >
              网申字段一键复制
            </Button>
          ) : null}
          <Chip color="lime" variant="subtle" className="gap-1">
            <RiShieldCheckLine className="size-3.5" aria-hidden />
            纯矢量原生文本 · 识别度 {structuralReport.atsDimensionScore}%
          </Chip>
        </div>
      </div>

      {/* Structural Readability Self-Check Card */}
      <div className="mt-4 rounded-2xl border border-separator-border bg-background-secondary-default p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-separator-border pb-3">
          <div>
            <h3 className="text-body-medium text-text-primary">ATS 结构解析自检清单</h3>
            <p className="text-caption-1-regular text-text-secondary">
              针对单双栏流向、联系方式、日期规范度、章节标题识别与文本纯净度的确定性预检
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Chip
              color={structuralReport.isMultiColumn ? 'yellow' : 'lime'}
              variant="caption"
            >
              {structuralReport.isMultiColumn ? '双栏风险' : '零串栏'}
            </Chip>
            <Chip
              color={
                structuralReport.score >= 90
                  ? 'lime'
                  : structuralReport.score >= 70
                    ? 'yellow'
                    : 'rose'
              }
              variant="subtle"
              className="tabular-nums"
            >
              结构可读性 {structuralReport.score}/100
            </Chip>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {structuralReport.checks.map((item, idx) => (
            <div
              key={item.id}
              className={cx(
                'flex items-start gap-2.5 rounded-xl border bg-background-primary-default p-3',
                item.status === 'fail'
                  ? 'border-border-error-default'
                  : 'border-separator-border',
                idx === structuralReport.checks.length - 1 &&
                  structuralReport.checks.length % 2 === 1 &&
                  'sm:col-span-2'
              )}
            >
              <div className="mt-0.5">{renderStatusIcon(item.status)}</div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-body-2-medium text-text-primary">{item.label}</span>
                  <Chip color={STATUS_CHIP_COLOR[item.status]} variant="caption">
                    {item.badge}
                  </Chip>
                </div>
                <p className="mt-1 text-caption-1-regular text-text-secondary">{item.detail}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Extracted Identity KV Table */}
      <div className="mt-5">
        <h3 className="text-caption-1-semibold text-text-tertiary">1. 候选人基础字段识别</h3>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {[
            { label: '姓名', value: doc.basics.fullName, ltr: false },
            { label: '职业头衔', value: doc.basics.headline, ltr: false },
            { label: '电子邮箱', value: doc.basics.email, ltr: true },
            { label: '联系电话', value: doc.basics.phone, ltr: true },
            { label: '所在地区', value: doc.basics.location, ltr: false },
            { label: 'GitHub', value: doc.basics.github || '未填写', ltr: true },
            { label: '个人主页', value: doc.basics.website || '未填写', ltr: true },
            { label: '年限 / 届别', value: doc.basics.yearsOfExperience || '未填写', ltr: false },
            { label: '求职画像', value: audit.appliedStrategySummary, ltr: false },
          ].map((field) => (
            <div
              key={field.label}
              className="rounded-xl border border-separator-border bg-background-secondary-default p-2.5"
            >
              <div className="text-caption-1-medium text-text-tertiary">{field.label}</div>
              <div
                dir={field.ltr ? 'ltr' : undefined}
                title={field.value || '缺失（高风险）'}
                className="mt-0.5 truncate text-body-2-medium text-text-primary"
              >
                {field.value || <span className="text-text-error-primary">缺失（高风险）</span>}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 3-Layer JD Keyword Recall Matrix */}
      <div className="mt-5">
        <h3 className="text-caption-1-semibold text-text-tertiary">
          2. 目标 JD 关键词三层召回
        </h3>
        {audit.jdMatch.hasTargetJd ? (
          <div className="mt-2 rounded-2xl border border-separator-border p-3">
            <div className="flex flex-wrap gap-1.5">
              {audit.jdMatch.evidenceDetails.map((item) => {
                if (item.evidenceLevel === 'experience-proven') {
                  return (
                    <Chip key={item.keyword} color="lime" variant="caption" className="gap-1">
                      <RiCheckboxCircleLine className="size-3" aria-hidden />
                      {item.keyword}（正文实证）
                    </Chip>
                  );
                }
                if (item.evidenceLevel === 'skills-only') {
                  return (
                    <Chip key={item.keyword} color="cyan" variant="caption" className="gap-1">
                      <RiCheckboxCircleLine className="size-3" aria-hidden />
                      {item.keyword}（仅技能栏）
                    </Chip>
                  );
                }
                return (
                  <span key={item.keyword} className="inline-flex items-center gap-1">
                    <Chip
                      color={item.tier === 'must-have' ? 'orange' : 'yellow'}
                      variant="caption"
                      className="gap-1"
                    >
                      <RiAlertLine className="size-3" aria-hidden />
                      {item.tier === 'must-have' ? '必备缺失' : '加分缺失'}: {item.keyword}
                    </Chip>
                    {onAdoptKeyword ? (
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => onAdoptKeyword(item.keyword)}
                      >
                        +技能
                      </Button>
                    ) : null}
                  </span>
                );
              })}
            </div>
          </div>
        ) : (
          <p className="mt-1.5 text-body-2-regular text-text-tertiary">
            尚未配置目标岗位 JD；在左侧「编辑 → 定位·JD」填入招聘要求后可实时检验三层关键词召回。
          </p>
        )}
      </div>

      {/* Linearized Full Stream */}
      <div className="mt-5">
        <h3 className="text-caption-1-semibold text-text-tertiary">
          3. 机筛阅读顺序抽取结果
        </h3>
        <div className="mt-2 space-y-2.5 text-body-2-regular">
          {doc.basics.summary ? (
            <div className="rounded-xl border border-separator-border bg-background-secondary-default p-3">
              <div className="mb-1 flex items-center gap-1.5">
                <Chip color="neutral" variant="caption">个人优势</Chip>
              </div>
              <div className="text-text-secondary">{doc.basics.summary}</div>
            </div>
          ) : null}

          {doc.experience.map((exp, idx) => (
            <div key={exp.id} className="rounded-xl border border-separator-border bg-background-secondary-default p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-body-2-medium text-text-primary">
                  <Chip color="blue" variant="caption">工作 #{idx + 1}</Chip>
                  <span>{exp.company} · {exp.role}</span>
                </div>
                <span dir="ltr" className="font-mono text-caption-1-medium text-text-tertiary tabular-nums">
                  {exp.startDate} – {exp.endDate}
                </span>
              </div>
              <ol className="mt-2 list-decimal space-y-1 ps-5 text-caption-1-regular text-text-secondary">
                {exp.bullets.map((b) => (
                  <li key={b.id}>{b.text}</li>
                ))}
              </ol>
            </div>
          ))}

          {doc.projects.map((proj, idx) => (
            <div key={proj.id} className="rounded-xl border border-separator-border bg-background-secondary-default p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-body-2-medium text-text-primary">
                  <Chip color="purple" variant="caption">项目 #{idx + 1}</Chip>
                  <span>{proj.name}{proj.role ? ` · ${proj.role}` : ''}</span>
                </div>
                <span dir="ltr" className="font-mono text-caption-1-medium text-text-tertiary tabular-nums">
                  {proj.startDate} – {proj.endDate}
                </span>
              </div>
              <ol className="mt-2 list-decimal space-y-1 ps-5 text-caption-1-regular text-text-secondary">
                {proj.bullets.map((b) => (
                  <li key={b.id}>{b.text}</li>
                ))}
              </ol>
            </div>
          ))}

          {doc.skills.length > 0 ? (
            <div className="rounded-xl border border-separator-border bg-background-secondary-default p-3">
              <div className="mb-1.5">
                <Chip color="neutral" variant="caption">专业技能</Chip>
              </div>
              <div className="space-y-1 text-caption-1-regular text-text-secondary">
                {doc.skills.map((s) => (
                  <div key={s.id}>
                    <span className="text-caption-1-semibold text-text-primary">{s.category}：</span>
                    {s.items.join(' · ')}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {doc.education.map((edu, idx) => (
            <div key={edu.id} className="rounded-xl border border-separator-border bg-background-secondary-default p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-body-2-medium text-text-primary">
                  <Chip color="lime" variant="caption">教育 #{idx + 1}</Chip>
                  <span>{edu.school} · {edu.degree} · {edu.major}</span>
                </div>
                <span dir="ltr" className="font-mono text-caption-1-medium text-text-tertiary tabular-nums">
                  {edu.startDate} – {edu.endDate}
                </span>
              </div>
            </div>
          ))}

          {doc.certifications.length > 0 ? (
            <div className="rounded-xl border border-separator-border bg-background-secondary-default p-3">
              <div className="mb-1">
                <Chip color="neutral" variant="caption">证书荣誉</Chip>
              </div>
              <div className="text-caption-1-regular text-text-secondary">
                {doc.certifications.join(' · ')}
              </div>
            </div>
          ) : null}

          {(doc.customSections || [])
            .filter((cs) => cs.items.length > 0)
            .map((cs) => (
              <div
                key={cs.id}
                className="rounded-xl border border-separator-border bg-background-secondary-default p-3"
              >
                <div className="mb-1.5">
                  <Chip color="neutral" variant="caption">{cs.title || '扩展模块'}</Chip>
                </div>
                <ul className="list-disc space-y-1 ps-5 text-caption-1-regular text-text-secondary">
                  {cs.items.map((item, iIdx) => (
                    <li key={iIdx}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}
        </div>
      </div>

      {/* 4. Skills ATS Dual-View Comparison (Pill Tags vs Plain Text Grouping) */}
      <div className="mt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-caption-1-semibold text-text-tertiary">
              4. 技能 ATS 视图对比（胶囊标签 vs 纯文本分组）
            </h3>
            <p className="mt-0.5 text-caption-1-regular text-text-secondary">
              直观对比简历视觉胶囊标签与招聘系统实际读出的 Category: Skill A, Skill B 纯文本
            </p>
          </div>
          <SegmentedControl
            aria-label="技能 ATS 视图切换"
            selectedKeys={new Set([skillViewMode])}
            onSelectionChange={(keys) => {
              const next = Array.from(keys)[0];
              if (next === 'plain' || next === 'pills') {
                setSkillViewMode(next);
              }
            }}
          >
            <SegmentedControlItem id="plain">纯文本分组</SegmentedControlItem>
            <SegmentedControlItem id="pills">胶囊标签</SegmentedControlItem>
          </SegmentedControl>
        </div>

        <div className="mt-2 rounded-2xl border border-separator-border bg-background-secondary-default p-3.5">
          {doc.skills.length === 0 ? (
            <p className="text-body-2-regular text-text-tertiary">
              尚未添加专业技能分组；添加后可在此对比胶囊标签与 ATS 纯文本流效果。
            </p>
          ) : skillViewMode === 'plain' ? (
            <div data-testid="ats-skills-plain-view" className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Chip color="blue" variant="caption">ATS 实际读取文本流</Chip>
                <span className="text-caption-1-regular text-text-tertiary">
                  无装饰图标 · 逗号分隔易检索
                </span>
              </div>
              <pre className="overflow-x-auto rounded-xl border border-separator-border bg-background-primary-default p-3 font-mono text-caption-1-regular whitespace-pre-wrap text-text-primary">
                {skillPlainLines.join('\n')}
              </pre>
            </div>
          ) : (
            <div data-testid="ats-skills-pills-view" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <Chip color="purple" variant="caption">视觉胶囊标签视图</Chip>
                <span className="text-caption-1-regular text-text-tertiary">
                  人类面试官快速扫读效果
                </span>
              </div>
              <div className="space-y-2.5">
                {doc.skills.map((group) => (
                  <div
                    key={group.id}
                    className="rounded-xl border border-separator-border bg-background-primary-default p-3"
                  >
                    <div className="text-caption-1-semibold text-text-primary">
                      {group.category || '专业技能'}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {group.items.map((item, idx) => (
                        <Chip key={`${group.id}-${idx}`} color="soft" variant="caption">
                          {item}
                        </Chip>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
