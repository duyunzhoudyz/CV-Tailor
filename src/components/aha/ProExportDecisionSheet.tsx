import React, { useEffect, useRef, useState } from 'react';
import {
  RiCheckLine,
  RiDownloadLine,
  RiShieldCheckLine,
  RiSparkling2Line,
  RiVipCrownLine,
} from '@remixicon/react';
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/base/modal/modal';
import { Button } from '@/components/base/buttons/button';
import { Chip } from '@/components/base/badges/chip';
import { useOptionalI18n, type UiLocale } from '@/core/i18n';
import type { ResumeDocument } from '@/core/resumeSchema';
import { ResumeSheetRenderer } from '@/templates/ResumeSheetRenderer';
import type { ResumeTemplateMeta } from '@/templates/templateCatalog';

export interface ProExportDecisionSheetProps {
  isOpen: boolean;
  onClose: () => void;
  format: 'pdf' | 'docx';
  document: ResumeDocument;
  /** Optional document merged with sandboxed Pro try-on layout tweaks for the left comparison card. */
  proDocument?: ResumeDocument;
  previewTemplate: ResumeTemplateMeta;
  previewAccentColor?: string | null;
  fallbackTemplate: ResumeTemplateMeta;
  avatarUrl?: string | null;
  privacyMask?: boolean;
  highlightMetrics?: boolean;
  onUnlockAndExport: () => void;
  onContinueFreeExport: () => void;
}

const A4_BASE_WIDTH_PX = 794;
const A4_ASPECT_RATIO = 297 / 210;

const CRAFT_HIGHLIGHT_MAP: Record<string, { zh: string; en: string }> = {
  'executive-ivory-pro': {
    zh: '象牙双线权威眉栏 · 打印自动省墨',
    en: 'Ivory Double-Rule Header · Ink-Safe Print',
  },
  'deedy-modern-pro': {
    zh: '30/70 智能配重双栏 · 等宽斜杠栈',
    en: '30/70 Balanced Dual-Col · Mono Stack',
  },
  'kinetic-tech-pro': {
    zh: '深空工程师横幅 · 经历专属科技轴线',
    en: 'Deep-Space Header · Experience Tech Rail',
  },
  'editorial-monograph-pro': {
    zh: '出版双横线 · 24mm 轻墨章节导览',
    en: 'Editorial Double Rules · 24mm Margin Guide',
  },
  'atelier-swiss-pro': {
    zh: '瑞士三栏头 · 28mm 实色 01–06 网格',
    en: '3-Col Swiss Header · 28mm 01–06 Grid',
  },
};

export function resolveFreeExportAccentColor(
  baseDoc: ResumeDocument,
  fallbackTemplate: ResumeTemplateMeta,
): string {
  return fallbackTemplate.id === baseDoc.layout.templateId
    ? baseDoc.layout.accentColor || fallbackTemplate.defaultAccent
    : fallbackTemplate.defaultAccent;
}

export function getProTemplateCraftHighlight(
  template: ResumeTemplateMeta,
  locale: UiLocale = 'zh-CN'
): string {
  const custom = CRAFT_HIGHLIGHT_MAP[template.id];
  if (custom) {
    return locale === 'en-US' ? custom.en : custom.zh;
  }
  return locale === 'en-US' ? template.sourceInspiration : template.designHighlight;
}

interface MiniSheetPreviewProps {
  document: ResumeDocument;
  templateId: string;
  accentColor: string;
  avatarUrl?: string | null;
  privacyMask?: boolean;
  highlightMetrics?: boolean;
}

const MiniSheetPreview = React.memo<MiniSheetPreviewProps>(
  ({ document, templateId, accentColor, avatarUrl, privacyMask, highlightMetrics }) => {
    const boxRef = useRef<HTMLDivElement | null>(null);
    const [boxWidth, setBoxWidth] = useState(256);

    useEffect(() => {
      const node = boxRef.current;
      if (!node) return;
      const update = () => {
        const w = Math.round(node.getBoundingClientRect().width);
        if (w > 0) setBoxWidth(w);
      };
      update();
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(update);
      observer.observe(node);
      return () => observer.disconnect();
    }, []);

    const scale = Math.max(0.2, Math.min(0.42, boxWidth / A4_BASE_WIDTH_PX));
    const previewHeight = Math.round(boxWidth * A4_ASPECT_RATIO * 0.88);

    return (
      <div
        ref={boxRef}
        className="relative w-full overflow-hidden border-y border-separator-border bg-background-tertiary-default/55"
        style={{ height: `${previewHeight}px`, colorScheme: 'only light' }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none origin-top-left select-none"
          style={{
            width: `${A4_BASE_WIDTH_PX}px`,
            transform: `scale(${scale})`,
          }}
        >
          <ResumeSheetRenderer
            document={document}
            previewTemplateId={templateId}
            previewAccentColor={accentColor}
            avatarUrl={avatarUrl}
            privacyMask={privacyMask}
            highlightMetrics={highlightMetrics}
          />
        </div>
      </div>
    );
  }
);

MiniSheetPreview.displayName = 'MiniSheetPreview';

/**
 * 50/50 Live Comparison Decision Sheet shown when a Free user triggers PDF/DOCX export
 * while previewing or holding a Pro template. Replaces silent downgrade with an honest,
 * high-trust comparison using the user's own resume.
 */
export const ProExportDecisionSheet: React.FC<ProExportDecisionSheetProps> = ({
  isOpen,
  onClose,
  format,
  document: baseDoc,
  proDocument,
  previewTemplate,
  previewAccentColor,
  fallbackTemplate,
  avatarUrl,
  privacyMask = false,
  highlightMetrics = true,
  onUnlockAndExport,
  onContinueFreeExport,
}) => {
  const i18n = useOptionalI18n();
  const locale: UiLocale = i18n?.locale ?? 'zh-CN';
  const isEn = locale === 'en-US';

  const formatLabel = format === 'pdf' ? 'PDF' : 'Word (.docx)';
  const proDisplayName = isEn ? previewTemplate.englishCode : previewTemplate.name;
  const freeDisplayName = isEn ? fallbackTemplate.englishCode : fallbackTemplate.name;
  const craftHighlight = getProTemplateCraftHighlight(previewTemplate, locale);

  const proAccent = previewAccentColor || previewTemplate.defaultAccent;
  const freeAccent = resolveFreeExportAccentColor(baseDoc, fallbackTemplate);

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      size="lg"
    >
      <ModalHeader
        icon={RiVipCrownLine}
        title={
          isEn
            ? `Keep "${proDisplayName}" flagship layout for ${formatLabel}?`
            : `保留当前「${proDisplayName}」旗舰版式导出？`
        }
        description={
          isEn
            ? `Side-by-side preview of your real résumé before ${formatLabel} export. Free single-column export stays 100% watermark-free and keeps your Pro preview open.`
            : `以下均使用你当前的真实简历实时排版（即将导出 ${formatLabel}）。免费基础单栏永久 100% 无水印，继续免费导出也不会退出当前试穿视图。`
        }
        closeLabel={isEn ? 'Close export comparison dialog' : '关闭导出对比弹窗'}
      />

      <ModalBody className="space-y-4">
        <div
          data-testid="pro-export-comparison-grid"
          className="grid grid-cols-1 gap-3.5 sm:grid-cols-2"
        >
          {/* Left Card: Pro Flagship Layout */}
          <div
            data-testid="pro-export-card-flagship"
            className="flex min-w-0 flex-col overflow-hidden rounded-3xl border-2 border-accent-500 bg-background-primary-default shadow-xs"
          >
            <div className="space-y-1.5 px-3.5 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex min-w-0 items-center gap-1.5 text-body-2-semibold text-text-primary">
                  <RiSparkling2Line className="size-4 shrink-0 text-accent-600" aria-hidden />
                  <span className="truncate">{proDisplayName}</span>
                </span>
                <Chip color="blue" variant="caption" className="shrink-0">
                  Pro
                </Chip>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Chip color="purple" variant="caption">
                  {craftHighlight}
                </Chip>
              </div>
            </div>

            <MiniSheetPreview
              document={proDocument ?? baseDoc}
              templateId={previewTemplate.id}
              accentColor={proAccent}
              avatarUrl={avatarUrl}
              privacyMask={privacyMask}
              highlightMetrics={highlightMetrics}
            />

            <div className="flex items-center gap-1.5 bg-background-secondary-default/55 px-3.5 py-2.5 text-caption-1-medium text-text-secondary">
              <RiCheckLine className="size-3.5 shrink-0 text-accent-600" aria-hidden />
              <span className="truncate">
                {isEn
                  ? `Unlocks all 21 layouts & resumes ${formatLabel} export automatically`
                  : `核销后自动续办 ${formatLabel} 导出，含全部 21 套版式`}
              </span>
            </div>
          </div>

          {/* Right Card: Free Single-Column Fallback */}
          <div
            data-testid="pro-export-card-free"
            className="flex min-w-0 flex-col overflow-hidden rounded-3xl border border-separator-border bg-background-secondary-default/65"
          >
            <div className="space-y-1.5 px-3.5 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-body-2-semibold text-text-primary">
                  {freeDisplayName}
                </span>
                <Chip color="lime" variant="caption" className="shrink-0">
                  {isEn ? 'Free · No watermark' : '永久免费 · 100% 无水印'}
                </Chip>
              </div>
              <p className="truncate text-caption-1-regular text-text-secondary">
                {isEn
                  ? 'Clean ATS-friendly single-column vector layout'
                  : '单栏线性 ATS 友好版式 · 零水印可检索矢量文本'}
              </p>
            </div>

            <MiniSheetPreview
              document={baseDoc}
              templateId={fallbackTemplate.id}
              accentColor={freeAccent}
              avatarUrl={avatarUrl}
              privacyMask={privacyMask}
              highlightMetrics={highlightMetrics}
            />

            <div className="flex items-center gap-1.5 bg-background-secondary-default px-3.5 py-2.5 text-caption-1-regular text-text-secondary">
              <RiShieldCheckLine className="size-3.5 shrink-0 text-status-lime-text" aria-hidden />
              <span className="truncate">
                {isEn
                  ? 'Your Pro try-on view stays intact after exporting'
                  : '导出完成后继续保留你的 Pro 试穿视图不丢失'}
              </span>
            </div>
          </div>
        </div>
      </ModalBody>

      <ModalFooter className="flex-col-reverse gap-2.5 sm:flex-row sm:items-start sm:justify-between">
        <Button
          variant="secondary"
          size="medium"
          leadingIcon={RiDownloadLine}
          onClick={onContinueFreeExport}
          className="w-full sm:w-auto"
        >
          {isEn
            ? 'Continue free watermark-free single-column export'
            : '继续免费无水印导出基础单栏版'}
        </Button>
        <div className="flex w-full flex-col items-stretch gap-1 sm:w-auto sm:items-end">
          <Button
            variant="primary"
            size="medium"
            leadingIcon={RiVipCrownLine}
            onClick={onUnlockAndExport}
            className="w-full sm:w-auto"
          >
            {isEn ? 'Unlock Pro & export' : '解锁 Pro 并立即导出'}
          </Button>
          <span className="text-center text-caption-2-regular text-text-tertiary sm:text-end">
            {isEn
              ? '¥8.8/mo · ¥28.8 lifetime · No auto-renewal'
              : '¥8.8/月 · ¥28.8 永久买断 · 无自动续费'}
          </span>
        </div>
      </ModalFooter>
    </Modal>
  );
};
