import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  LicenseState,
  PRO_PRICING_PLANS,
  type UpgradeContext,
  getEffectiveEdition,
} from '../core/editionManager';
import { useOptionalI18n, type UiLocale } from '../core/i18n';
import {
  redeemSingleUseLicense,
  transferLicenseToCurrentDevice,
} from '../core/licenseService';
import type { ResumeDocument } from '../core/resumeSchema';
import { ResumeSheetRenderer } from '../templates/ResumeSheetRenderer';
import { getTemplateById } from '../templates/templateCatalog';
import {
  RiArrowDownSLine,
  RiArrowRightLine,
  RiArrowUpSLine,
  RiCheckLine,
  RiCheckboxCircleLine,
  RiDeviceRecoverLine,
  RiExternalLinkLine,
  RiFileCopy2Line,
  RiInformationLine,
  RiKey2Line,
  RiLockUnlockLine,
  RiShieldCheckLine,
  RiSparkling2Line,
  RiStore2Line,
  RiVipCrownLine,
} from '@remixicon/react';
import { Modal, ModalBody, ModalHeader } from '@/components/base/modal/modal';
import { Input } from '@/components/base/input/input';
import { Button } from '@/components/base/buttons/button';
import { Switch } from '@/components/base/switch/switch';
import { Chip } from '@/components/base/badges/chip';
import { BrandLogoMark } from './BrandMark';
import { cx } from '@/utils/cx';

export interface ActivationLayoutCommitResult {
  ok: boolean;
  storageFailed?: boolean;
  docMismatch?: boolean;
  committedTemplateName?: string;
}

export interface EditionPricingModalProps {
  isOpen: boolean;
  licenseState: LicenseState;
  upgradeContext?: UpgradeContext | null;
  previewDocument?: ResumeDocument;
  prefilledLicenseKey?: string;
  officialSiteUrl?: string;
  onUpdateLicense: (next: LicenseState) => void;
  onCommitActivationLayout?: (context?: UpgradeContext | null) => ActivationLayoutCommitResult | void;
  onConsumePrefilledKey?: () => void;
  onActivationSuccess?: (context?: UpgradeContext | null) => void;
  onClose: () => void;
}

interface ContextualCopy {
  badge: string;
  headline: string;
  detail: string;
  requiresByokNote?: string;
}

function getContextualResonance(
  context: UpgradeContext | null | undefined,
  locale: UiLocale
): ContextualCopy {
  const isEn = locale === 'en-US';
  switch (context?.trigger) {
    case 'export-pro':
    case 'template': {
      const tplName = context.templateName || (isEn ? 'Flagship Layout' : '旗舰版式');
      return isEn
        ? {
            badge: 'Current action · Flagship export',
            headline: `Keep "${tplName}" and all 5 signature flagship layouts`,
            detail:
              'No API key required. Unlocking keeps your live preview layout, 24 curated color palettes, and automatically resumes export.',
          }
        : {
            badge: '当前场景 · 旗舰版式导出',
            headline: `立即保留「${tplName}」与全部 5 套出版/硅谷旗舰版式`,
            detail:
              '无需配置任何 API Key，解锁后即刻保留当前试穿版式、24 套出版色板与排版微调，并自动续办刚才的导出动作。',
          };
    }
    case 'delivery-pack':
      return isEn
        ? {
            badge: 'Current action · Zero-Key Delivery Pack',
            headline: 'Bundle tailored DOCX, zero-fabrication cover letter & interview prep in 1 click',
            detail:
              'Runs 100% locally with zero API key: bundles your editable Word résumé, change receipt, grounded cover letter, and role interview outline.',
          }
        : {
            badge: '当前场景 · 无 Key 岗位投递包',
            headline: '把本岗定向简历 + 零编造求职信 + 面试追问一键打包带走',
            detail:
              '完全本地零 API Key 运行：打包可编辑 Word 简历、变更回执、零编造求职信草稿与本岗面试追问提纲，核销后自动开始下载 ZIP。',
          };
    case 'doc-quota':
      return isEn
        ? {
            badge: 'Current action · Unlimited tailored roles',
            headline: 'Unlock unlimited tailored résumés and cross-version word diffs',
            detail: context.pendingJobCount
              ? `Go beyond the 2-document free limit to keep dedicated tailored résumés for all ${context.pendingJobCount} target roles and 30 snapshots.`
              : 'Go beyond the 2-document free limit to keep a separate tailored résumé per role, master evidence recall, and 30 version snapshots.',
          }
        : {
            badge: '当前场景 · 一母多投扩容',
            headline: '解锁无限岗位定向版与跨版本词级 Diff',
            detail: context.pendingJobCount
              ? `告别免费版 2 份文档槽限制，为当前 ${context.pendingJobCount} 个目标岗位各自保留独立定向简历与 30 份版本快照。`
              : '告别免费版 2 份文档槽限制，为每个目标岗位保留独立定向简历、母版证据召回与 30 份版本快照。',
          };
    case 'batch-polish':
      return isEn
        ? {
            badge: 'Current action · Full-résumé polish',
            headline: 'Unlock batch rewriting, line-by-line diff review & anti-hallucination guard',
            detail: 'Scans every experience bullet at once and produces reviewable word-level diffs.',
            requiresByokNote:
              'Note: Full semantic rewriting uses your own BYOK model key. CV-Tailor never marks up or resells tokens.',
          }
        : {
            badge: '当前场景 · 全篇方法论精修',
            headline: '解锁全篇批量改写、逐条复核与反幻觉核查',
            detail: '一次扫描整份简历全部经历要点并输出可勾选词级 Diff。',
            requiresByokNote:
              '说明：全篇深度语义改写依赖你自备的 BYOK 模型密钥，CV-Tailor（简小匠）不加价、不代扣 Token。',
          };
    case 'bilingual':
      return isEn
        ? {
            badge: 'Current action · Bilingual incremental sync',
            headline: 'Unlock block-level English / bilingual translation and glossary locking',
            detail:
              'Supports side-by-side manual editing, fixed terminology glossaries, and standalone English derivation.',
            requiresByokNote:
              'Note: AI incremental translation uses your own BYOK key; manual locking and exports run 100% locally.',
          }
        : {
            badge: '当前场景 · 双语增量精译',
            headline: '解锁全篇英文 / 双语分块增量精译与术语锁定',
            detail: '支持中英双栏对照手修、固定译名术语表与派生独立英文简历。',
            requiresByokNote:
              '说明：AI 全篇增量精译依赖你自备的 BYOK 模型密钥，手修锁定与导出均在本地完成。',
          };
    case 'interview':
      return isEn
        ? {
            badge: 'Current action · Deep interview prep',
            headline: 'Unlock customized interview prep scripts & pressure-question rehearsals',
            detail:
              'Builds STAR rehearsal scripts grounded in your résumé edits, keywords, and verified facts.',
            requiresByokNote:
              'Note: Deep AI rehearsal uses your own BYOK key; local basic outlines remain free offline.',
          }
        : {
            badge: '当前场景 · 深度面试准备',
            headline: '解锁深度定制面试弹药库与防露馅追问演练',
            detail: '围绕你的履历改动点、强插关键词与真实事实生成 STAR 演练脚本。',
            requiresByokNote:
              '说明：深度定制生成依赖你自备的 BYOK 模型密钥；本地基础面试提纲与投递包预览无需密钥。',
          };
    case 'ats-report':
      return isEn
        ? {
            badge: 'Current action · Diagnostic report export',
            headline: 'Unlock full Markdown ATS audit reports and the complete Pro workflow',
            detail:
              'Includes all 21 typeset templates, unlimited tailored versions, and Zero-Key Job Delivery Packs.',
          }
        : {
            badge: '当前场景 · 诊断审计单导出',
            headline: '解锁完整 Markdown 诊断审计单与全套 Pro 工作流',
            detail: '同步解锁 21 套精排模板、无限岗位定向版本与无 Key 岗位投递包。',
          };
    default:
      return isEn
        ? {
            badge: 'CV-Tailor Pro · Ready locally',
            headline: 'Focus on real impact and role fit — not fighting layout tools',
            detail:
              'All 21 A4 templates (5 flagships), Zero-Key Job Delivery Pack ZIP, unlimited tailored roles & cross-version Diff. One-time redemption, no auto-renewal.',
          }
        : {
            badge: 'CV-Tailor 简小匠 Pro · 本地即用权益',
            headline: '把时间花在真实经历与岗位匹配上',
            detail:
              '21 套 A4 精排模板（含 5 套旗舰）、无 Key 岗位投递包 ZIP、无限岗位定向与跨版本 Diff；单次核销，无自动续费。',
          };
  }
}

function getResumeButtonLabel(
  context: UpgradeContext | null | undefined,
  locale: UiLocale
): string {
  const isEn = locale === 'en-US';
  if (context?.pendingActionLabel) return `${context.pendingActionLabel} →`;
  switch (context?.resumeAction) {
    case 'export-pdf':
      return isEn
        ? context.templateName
          ? `Continue exporting "${context.templateName}" PDF →`
          : 'Continue exporting flagship PDF →'
        : context.templateName
          ? `继续导出「${context.templateName}」PDF →`
          : '继续导出旗舰 PDF →';
    case 'export-docx':
      return isEn ? 'Continue exporting flagship Word (.docx) →' : '继续导出旗舰 Word (.docx) →';
    case 'export-delivery-pack':
      return isEn
        ? 'Continue downloading Job Delivery Pack (.zip) →'
        : '继续打包下载岗位投递包 (.zip) →';
    case 'apply-template':
      return isEn
        ? context.templateName
          ? `Apply "${context.templateName}" & return to studio →`
          : 'Apply flagship layout & return to studio →'
        : context.templateName
          ? `应用「${context.templateName}」并返回工作台 →`
          : '应用旗舰版式并返回工作台 →';
    case 'batch-polish':
      return isEn ? 'Continue full-résumé polish →' : '继续全篇精修 →';
    case 'bilingual':
      return isEn ? 'Continue bilingual translation →' : '继续英文/双语精译 →';
    case 'derive-jd':
      return isEn ? 'Continue creating tailored résumé →' : '继续创建岗位定向版 →';
    default:
      return isEn ? 'Continue previous action →' : '继续刚才的操作 →';
  }
}

function readOptionalEnvFlag(key: string): string {
  const envMap = import.meta.env as Record<string, string | undefined>;
  return String(envMap[key] ?? '').trim();
}

function isStaticMirrorDeployment(): boolean {
  const staticFlag = (
    readOptionalEnvFlag('VITE_STATIC_MIRROR') ||
    readOptionalEnvFlag('VITE_DISABLE_LICENSE_API')
  ).toLowerCase();
  if (staticFlag === 'true' || staticFlag === '1') return true;
  if (
    typeof globalThis !== 'undefined' &&
    (globalThis as { __TAILORCV_STATIC_MIRROR__?: boolean }).__TAILORCV_STATIC_MIRROR__ === true
  ) {
    return true;
  }
  if (typeof document !== 'undefined') {
    const meta = document.querySelector('meta[name="tailorcv-static-mirror"]');
    if (meta?.getAttribute('content')?.trim().toLowerCase() === 'true') return true;
  }
  if (typeof window === 'undefined') return false;
  return /\.(?:github\.io|gitlab\.io|surge\.sh)$/i.test(window.location.hostname);
}

const DEFAULT_OFFICIAL_ACTIVATION_URL = 'https://cv-tailor.win/#/studio';
const CONTEXT_MINI_WIDTH_PX = 794;
const MONTHLY_PRICE_DISPLAY = PRO_PRICING_PLANS.monthly.price;
const LIFETIME_PRICE_DISPLAY = PRO_PRICING_PLANS.lifetime.price;

export const EditionPricingModal: React.FC<EditionPricingModalProps> = ({
  isOpen,
  licenseState,
  upgradeContext,
  previewDocument,
  prefilledLicenseKey,
  officialSiteUrl,
  onUpdateLicense,
  onCommitActivationLayout,
  onConsumePrefilledKey,
  onActivationSuccess,
  onClose,
}) => {
  const uiLocale: UiLocale = useOptionalI18n()?.locale ?? 'zh-CN';
  const isEn = uiLocale === 'en-US';

  const [keyInput, setKeyInput] = useState(prefilledLicenseKey || licenseState.licenseKey || '');
  const [ownerInput, setOwnerInput] = useState('');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [selectedPlanHint, setSelectedPlanHint] = useState<'monthly' | 'lifetime'>('lifetime');
  const [showRedeemConsole, setShowRedeemConsole] = useState(false);
  const [showTransferDrawer, setShowTransferDrawer] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [issuedRecoveryCode, setIssuedRecoveryCode] = useState<string | null>(null);
  const [justActivated, setJustActivated] = useState(false);
  const [layoutSaveFailed, setLayoutSaveFailed] = useState(false);
  const [recoveryCopied, setRecoveryCopied] = useState(false);
  const [staticEndpointDetected, setStaticEndpointDetected] = useState(false);
  const [networkTempError, setNetworkTempError] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const keySectionRef = useRef<HTMLDivElement | null>(null);

  const isDevOrTest = import.meta.env.DEV || import.meta.env.MODE === 'test';
  const isStaticMirror = isStaticMirrorDeployment() || staticEndpointDetected;
  const resolvedOfficialUrl =
    officialSiteUrl?.trim() ||
    readOptionalEnvFlag('VITE_OFFICIAL_SITE_URL') ||
    DEFAULT_OFFICIAL_ACTIVATION_URL;
  const storeBaseUrl = (import.meta.env.VITE_STORE_16688_URL as string | undefined)?.trim() || '';
  const activeStoreUrl =
    (selectedPlanHint === 'monthly'
      ? (import.meta.env.VITE_STORE_16688_MONTHLY_URL as string | undefined)?.trim()
      : (import.meta.env.VITE_STORE_16688_LIFETIME_URL as string | undefined)?.trim()) ||
    storeBaseUrl;

  useEffect(() => {
    if (!isOpen) return;
    let urlKey = '';
    if (typeof window !== 'undefined') {
      try {
        const params = new URLSearchParams(window.location.search);
        urlKey = (params.get('key') || '').trim().toUpperCase();
        if (urlKey && typeof window.history?.replaceState === 'function') {
          params.delete('key');
          const nextSearch = params.toString();
          const cleanedUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
          window.history.replaceState(null, '', cleanedUrl);
        }
      } catch {
        // Ignore URL parsing issues in restricted environments.
      }
    }
    const incomingKey = urlKey || prefilledLicenseKey?.trim() || '';
    setKeyInput(incomingKey || licenseState.licenseKey || '');
    // Keep activation console collapsed by default for cleaner focus; auto-expand if ?key= or prefilled key arrived
    setShowRedeemConsole(Boolean(incomingKey));
    setShowTransferDrawer(false);
    setFeedback(null);
    setIssuedRecoveryCode(null);
    setJustActivated(false);
    setLayoutSaveFailed(false);
    setRecoveryCopied(false);
    setStaticEndpointDetected(false);
    setNetworkTempError(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, prefilledLicenseKey]);

  const effectiveTier = getEffectiveEdition(licenseState);
  const contextualCopy = useMemo(
    () => getContextualResonance(upgradeContext, uiLocale),
    [upgradeContext, uiLocale]
  );
  const previewTemplateMeta = useMemo(
    () => (upgradeContext?.templateId ? getTemplateById(upgradeContext.templateId) : null),
    [upgradeContext?.templateId]
  );

  const isRedeemConsoleOpen =
    isStaticMirror ||
    showRedeemConsole ||
    showTransferDrawer ||
    justActivated ||
    Boolean(feedback) ||
    networkTempError;

  const openOfficialActivationSite = () => {
    if (typeof window !== 'undefined') {
      window.open(resolvedOfficialUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const handleSelectPlanAction = (plan: 'monthly' | 'lifetime') => {
    setSelectedPlanHint(plan);
    if (isStaticMirror) {
      openOfficialActivationSite();
      return;
    }
    const planStoreUrl =
      (plan === 'monthly'
        ? (import.meta.env.VITE_STORE_16688_MONTHLY_URL as string | undefined)?.trim()
        : (import.meta.env.VITE_STORE_16688_LIFETIME_URL as string | undefined)?.trim()) ||
      storeBaseUrl;

    setShowRedeemConsole(true);
    setShowTransferDrawer(false);
    if (planStoreUrl && typeof window !== 'undefined') {
      window.open(planStoreUrl, '_blank', 'noopener,noreferrer');
    }
    setTimeout(() => {
      keySectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    }, 40);
  };

  const handleCopyProductName = async () => {
    if (isStaticMirror) {
      openOfficialActivationSite();
      return;
    }
    const productName =
      selectedPlanHint === 'monthly'
        ? 'CV-Tailor 简小匠 Pro 月卡（¥8.8）'
        : 'CV-Tailor 简小匠 Pro 永久买断（¥28.8）';
    try {
      await navigator.clipboard.writeText(productName);
      setFeedback({
        type: 'ok',
        text: isEn
          ? `Copied "${productName}". After obtaining your single-use key via cv-tailor.win, paste it on the right to activate.`
          : `已复制商品名称「${productName}」，在官方渠道获取单次授权码后粘贴至右侧即可立即解锁。`,
      });
    } catch {
      setFeedback({
        type: 'ok',
        text: isEn
          ? `Product name: "${productName}". Paste your single-use key on the right after purchase.`
          : `官方商品名称：「${productName}」，获取单次授权码后粘贴至右侧输入框核销激活即可。`,
      });
    }
  };

  const handleCopyRecoveryCode = async () => {
    if (!issuedRecoveryCode) return;
    try {
      await navigator.clipboard.writeText(issuedRecoveryCode);
      setRecoveryCopied(true);
      setTimeout(() => setRecoveryCopied(false), 2000);
    } catch {
      setFeedback({
        type: 'ok',
        text: isEn
          ? `Please save your recovery code manually: ${issuedRecoveryCode}`
          : `请手动记录恢复口令：${issuedRecoveryCode}`,
      });
    }
  };

  const finalizeActivation = (nextLicense: LicenseState, message: string, recoveryCode?: string) => {
    onUpdateLicense(nextLicense);
    onConsumePrefilledKey?.();
    const commitRes = onCommitActivationLayout?.(upgradeContext);
    const failedSave = Boolean(commitRes && commitRes.ok === false && commitRes.storageFailed);
    setLayoutSaveFailed(failedSave);
    if (recoveryCode) {
      setIssuedRecoveryCode(recoveryCode);
    }
    setJustActivated(true);
    setStaticEndpointDetected(false);
    setNetworkTempError(false);
    setFeedback({
      type: failedSave ? 'err' : 'ok',
      text: failedSave
        ? isEn
          ? 'License activated, but browser storage is full so the selected layout could not be saved. Export a JSON backup first.'
          : '授权已激活，但本地存储空间不足，未能保存所选版式；请先导出 JSON 备份后再试。'
        : message,
    });
  };

  const handleActivateKey = async () => {
    if (isStaticMirror) {
      openOfficialActivationSite();
      return;
    }
    const trimmedKey = keyInput.trim().toUpperCase();
    const owner =
      ownerInput.trim() ||
      (isDevOrTest && trimmedKey === 'RMP-PRO-2026-OPEN' ? 'reviewer@cv-tailor.win' : '');
    if (!owner) {
      setFeedback({
        type: 'err',
        text: isEn
          ? 'Enter a binding phone number or email (used for verification and future device transfers).'
          : '请填写绑定手机号或邮箱（用于核验及后续更换设备迁移）。',
      });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    setNetworkTempError(false);
    try {
      const res = await redeemSingleUseLicense({
        licenseKey: trimmedKey,
        ownerAccount: owner,
      });
      if (res.ok) {
        finalizeActivation(
          {
            tier: 'pro',
            plan: res.plan || 'lifetime',
            licenseKey: trimmedKey,
            ownerMasked: res.ownerMasked,
            deviceToken: res.deviceToken,
            expiresAt: res.expiresAt ?? null,
            sandboxPreviewEnabled: false,
            activatedAt: new Date().toISOString(),
          },
          res.message,
          res.recoveryCode
        );
      } else {
        if (res.code === 'STATIC_MIRROR' || res.code === 'API_NOT_FOUND') {
          setStaticEndpointDetected(true);
          setNetworkTempError(false);
        } else if (res.code === 'SERVER_UNREACHABLE') {
          setNetworkTempError(true);
        }
        setFeedback({
          type: 'err',
          text:
            res.code === 'SERVER_UNREACHABLE'
              ? isEn
                ? 'Activation service is temporarily unreachable. Please retry shortly (your key is not consumed).'
                : '核销服务暂时不可达，请稍后重试（卡密不会被消耗）。'
              : res.message,
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleTransferDevice = async () => {
    if (isStaticMirror) {
      openOfficialActivationSite();
      return;
    }
    if (!keyInput.trim() || !ownerInput.trim() || !recoveryInput.trim()) {
      setFeedback({
        type: 'err',
        text: isEn
          ? 'Please enter your original license key, bound account, and recovery code.'
          : '请完整填写原授权码、绑定账号与恢复口令。',
      });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    setNetworkTempError(false);
    try {
      const res = await transferLicenseToCurrentDevice({
        licenseKey: keyInput,
        ownerAccount: ownerInput,
        recoveryCode: recoveryInput,
      });
      if (res.ok) {
        finalizeActivation(
          {
            tier: 'pro',
            plan: res.plan || 'lifetime',
            licenseKey: keyInput.trim().toUpperCase(),
            ownerMasked: res.ownerMasked,
            deviceToken: res.deviceToken,
            expiresAt: res.expiresAt ?? null,
            sandboxPreviewEnabled: false,
            activatedAt: new Date().toISOString(),
          },
          res.message
        );
      } else {
        setFeedback({ type: 'err', text: res.message });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleSandbox = (nextSandbox: boolean) => {
    onUpdateLicense({
      ...licenseState,
      sandboxPreviewEnabled: nextSandbox,
    });
    setFeedback({
      type: 'ok',
      text: nextSandbox
        ? isEn
          ? 'Pro preview sandbox enabled.'
          : '已开启 Pro 预览体验模式。'
        : isEn
          ? 'Switched back to Free edition boundaries.'
          : '已切回免费基础版边界。',
    });
  };

  const showPreviewHook =
    Boolean(previewDocument) &&
    Boolean(previewTemplateMeta) &&
    (upgradeContext?.trigger === 'export-pro' || upgradeContext?.trigger === 'template');

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      size="xl"
    >
      <ModalHeader
        title={
          <span className="inline-flex items-center gap-2.5">
            <BrandLogoMark className="size-8 shrink-0" />
            <span className="text-headline-semibold text-text-primary">
              {isEn ? 'Upgrade to CV-Tailor Pro' : '升级 CV-Tailor 简小匠 Pro'}
            </span>
          </span>
        }
        description={
          isEn
            ? 'One-time redemption, zero auto-renewal. Free single-column PDF / Word exports always stay 100% watermark-free.'
            : '单次核销、无自动续费；免费基础单栏 PDF / Word 导出始终 100% 无水印。'
        }
        closeLabel={isEn ? 'Close pricing dialog' : '关闭版本对比弹窗'}
      />

      <ModalBody className="space-y-3.5">
        {/* 1. Compact Contextual Resonance Strip */}
        <div
          data-testid="pricing-contextual-banner"
          className="flex flex-col gap-3 rounded-2xl border border-accent-500/25 bg-status-blue-background/30 px-4 py-3 sm:flex-row sm:items-center"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Chip color="blue" variant="caption">
                {contextualCopy.badge}
              </Chip>
              {upgradeContext?.templateName ? (
                <Chip color="purple" variant="caption">
                  {upgradeContext.templateName}
                </Chip>
              ) : null}
            </div>
            <h3 className="text-body-semibold text-text-primary">{contextualCopy.headline}</h3>
            <p className="text-caption-1-regular leading-relaxed text-text-secondary">
              {contextualCopy.detail}
            </p>
            {contextualCopy.requiresByokNote ? (
              <p className="flex items-start gap-1.5 text-caption-1-medium text-status-orange-text">
                <RiInformationLine className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span>{contextualCopy.requiresByokNote}</span>
              </p>
            ) : null}
          </div>

          {showPreviewHook && previewDocument && previewTemplateMeta ? (
            <div
              aria-hidden="true"
              className="hidden h-[112px] w-[84px] shrink-0 overflow-hidden rounded-xl border border-accent-500/40 bg-background-primary-default shadow-xs sm:block"
              style={{ colorScheme: 'only light' }}
            >
              <div
                className="pointer-events-none origin-top-left select-none"
                style={{
                  width: `${CONTEXT_MINI_WIDTH_PX}px`,
                  transform: 'scale(0.106)',
                }}
              >
                <ResumeSheetRenderer
                  document={previewDocument}
                  previewTemplateId={previewTemplateMeta.id}
                  previewAccentColor={previewTemplateMeta.defaultAccent}
                  highlightMetrics
                  thumbnailMode
                />
              </div>
            </div>
          ) : null}
        </div>

        {/* Activation Celebration & Auto-Resume Card */}
        {justActivated ? (
          <div
            data-testid="pricing-activation-success"
            role="status"
            className="space-y-3 rounded-3xl border border-status-lime-text/30 bg-status-lime-background/40 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <RiCheckboxCircleLine className="size-5 shrink-0 text-status-lime-text" aria-hidden />
                <div>
                  <div className="text-body-semibold text-text-primary">
                    {isEn ? 'CV-Tailor Pro is now active' : 'Pro 权益已解锁生效'}
                  </div>
                  <div className="text-caption-1-regular text-text-secondary">
                    {layoutSaveFailed
                      ? isEn
                        ? 'License unlocked, but browser storage is full so the selected layout was not saved.'
                        : '授权已解锁，但因本地存储空间不足未能保存版式，请先导出备份释放空间。'
                      : isEn
                        ? 'All 21 templates, Zero-Key Job Delivery Pack, and unlimited tailored roles are ready.'
                        : '全部 21 套模板、无 Key 岗位投递包与无限岗位定向均已就绪。'}
                  </div>
                </div>
              </div>
              {layoutSaveFailed ? (
                <Button variant="secondary" size="small" onClick={onClose}>
                  {isEn ? 'Return to studio to free storage' : '返回工作台清理存储'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="small"
                  trailingIcon={RiArrowRightLine}
                  onClick={() => {
                    if (onActivationSuccess) {
                      onActivationSuccess(upgradeContext);
                    } else {
                      onClose();
                    }
                  }}
                >
                  {getResumeButtonLabel(upgradeContext, uiLocale)}
                </Button>
              )}
            </div>

            {layoutSaveFailed ? (
              <div
                role="alert"
                data-testid="pricing-layout-save-failed"
                className="rounded-2xl border border-border-error-default bg-status-rose-background/60 px-3.5 py-2.5 text-caption-1-medium text-status-rose-text"
              >
                {isEn
                  ? 'Browser storage is full, so the selected layout could not be saved. Auto-resume was paused to prevent exporting an outdated layout.'
                  : '存储空间不足，未能保存版式。已阻止自动续办以避免导出旧版式，请先导出 JSON 备份或清理浏览器存储后重新应用。'}
              </div>
            ) : null}

            {issuedRecoveryCode ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-status-orange-text/25 bg-background-primary-default px-3.5 py-2.5 text-caption-1-medium text-text-secondary">
                <span>
                  {isEn
                    ? 'Device transfer recovery code (save safely to unbind old devices):'
                    : '换机恢复口令（请妥善保存，更换电脑时解绑旧设备）：'}
                  <code className="mx-1.5 rounded-md bg-background-secondary-default px-2 py-0.5 font-mono text-body-2-medium text-text-primary">
                    {issuedRecoveryCode}
                  </code>
                </span>
                <Button
                  variant="secondary"
                  size="xs"
                  leadingIcon={recoveryCopied ? RiCheckLine : RiFileCopy2Line}
                  onClick={() => void handleCopyRecoveryCode()}
                >
                  {recoveryCopied
                    ? isEn
                      ? 'Copied'
                      : '已复制口令'
                    : isEn
                      ? 'Copy recovery code'
                      : '复制恢复口令'}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* 2. Two-Column High-Conversion Pricing Cards (¥8.8/mo + ¥28.8 Lifetime Hero, single primary CTA) */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* Left Card: Pro Monthly ¥8.8/mo */}
          <div
            className={cx(
              'flex flex-col justify-between rounded-3xl border bg-background-primary-default p-4 shadow-2xs transition-colors',
              selectedPlanHint === 'monthly'
                ? 'border-accent-500 ring-1 ring-accent-500/20'
                : 'border-border-button-default'
            )}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-body-semibold text-text-primary">
                  {isEn ? 'Pro Monthly' : PRO_PRICING_PLANS.monthly.name}
                </span>
                <Chip color="blue" variant="caption">
                  {licenseState.plan === 'monthly' && effectiveTier === 'pro'
                    ? isEn
                      ? 'Active'
                      : '当前生效'
                    : isEn
                      ? 'Job Sprint'
                      : '求职冲刺'}
                </Chip>
              </div>
              <div className="mt-2 flex items-baseline gap-1">
                <span className="text-title-1-semibold text-text-primary tabular-nums">
                  ¥{MONTHLY_PRICE_DISPLAY}
                </span>
                <span className="text-caption-1-medium text-text-secondary">
                  {isEn ? '/ mo' : PRO_PRICING_PLANS.monthly.unit}
                </span>
              </div>
              <p className="mt-1 text-caption-1-regular text-text-tertiary">
                {isEn ? '≈ ¥0.29/day · 30-day job search pass' : PRO_PRICING_PLANS.monthly.badge}
              </p>
              <p className="mt-2.5 text-caption-1-regular leading-relaxed text-text-secondary">
                {isEn
                  ? '30 days of full local Pro features during active applications. Optional AI upgrades use your own BYOK key.'
                  : PRO_PRICING_PLANS.monthly.summary}
              </p>
            </div>
            <Button
              variant="secondary"
              size="small"
              className="mt-3.5 w-full"
              leadingIcon={isStaticMirror ? RiExternalLinkLine : undefined}
              onClick={() => handleSelectPlanAction('monthly')}
            >
              {licenseState.plan === 'monthly' && effectiveTier === 'pro'
                ? isEn
                  ? 'Monthly pass active'
                  : '月卡生效中'
                : isStaticMirror
                  ? isEn
                    ? 'Activate Pro on official site'
                    : '前往官方托管站激活 Pro'
                  : isEn
                    ? 'Get Monthly Pass · ¥8.8'
                    : '获取月卡授权码 · ¥8.8'}
            </Button>
          </div>

          {/* Right Card: Pro Lifetime ¥28.8 Hero */}
          <div
            className={cx(
              'relative flex flex-col justify-between overflow-hidden rounded-3xl border-2 border-accent-600 bg-linear-to-b from-status-blue-background/45 to-background-primary-default p-4 shadow-sm',
              selectedPlanHint === 'lifetime' && 'ring-2 ring-accent-500/20'
            )}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-body-semibold text-accent-600">
                  <RiVipCrownLine className="size-4 shrink-0" aria-hidden />
                  {isEn ? 'Pro Lifetime' : PRO_PRICING_PLANS.lifetime.name}
                </span>
                <Chip color="orange" variant="caption">
                  {licenseState.plan === 'lifetime' && effectiveTier === 'pro'
                    ? isEn
                      ? 'Owned'
                      : '已买断'
                    : isEn
                      ? 'Recommended'
                      : '推荐'}
                </Chip>
              </div>
              <div className="mt-2 flex items-baseline gap-1.5">
                <span className="text-title-1-semibold text-accent-600 tabular-nums">
                  ¥{LIFETIME_PRICE_DISPLAY}
                </span>
                <span className="text-caption-1-medium text-text-secondary">
                  {isEn ? 'one-time' : PRO_PRICING_PLANS.lifetime.unit}
                </span>
              </div>
              <p className="mt-1 text-caption-1-medium text-accent-600">
                {isEn
                  ? 'Recommended · Includes future flagship updates'
                  : PRO_PRICING_PLANS.lifetime.badge}
              </p>
              <p className="mt-2.5 text-caption-1-regular leading-relaxed text-text-secondary">
                {isEn
                  ? 'Permanent access to all flagship layouts, Job Delivery Packs & version diffs across every future job switch.'
                  : PRO_PRICING_PLANS.lifetime.summary}
              </p>
            </div>
            <Button
              variant={!isRedeemConsoleOpen || isStaticMirror ? 'primary' : 'secondary'}
              size="small"
              className={cx(
                'mt-3.5 w-full',
                isRedeemConsoleOpen &&
                  !isStaticMirror &&
                  'border-accent-500/45 bg-status-blue-background/35 text-accent-600 hover:bg-status-blue-background/55'
              )}
              leadingIcon={isStaticMirror ? RiExternalLinkLine : undefined}
              onClick={() => handleSelectPlanAction('lifetime')}
            >
              {licenseState.plan === 'lifetime' && effectiveTier === 'pro'
                ? isEn
                  ? 'Lifetime license active'
                  : '买断已生效'
                : isStaticMirror
                  ? isEn
                    ? 'Activate Pro on official site'
                    : '前往官方托管站激活 Pro'
                  : isEn
                    ? 'Unlock Lifetime · ¥28.8'
                    : '立即买断永久版 · ¥28.8'}
            </Button>
          </div>
        </div>

        {/* Concise Split: Zero-Key Instant Value vs Optional BYOK Enhancements */}
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          <div className="space-y-1.5 rounded-2xl border border-separator-border bg-background-secondary-default/75 px-3.5 py-2.5">
            <Chip color="lime" variant="caption">
              {isEn ? 'Zero API Key · Ready Immediately' : '无需 API Key · 解锁即刻可用'}
            </Chip>
            <ul className="space-y-1 text-caption-1-regular text-text-secondary">
              <li className="flex items-start gap-1.5">
                <RiCheckLine className="mt-0.5 size-3.5 shrink-0 text-status-lime-text" aria-hidden />
                <span>
                  {isEn
                    ? 'All 21 A4 templates (incl. 5 flagships) & 24 curated palettes'
                    : '全部 21 套精排模板（含 5 套旗舰）与 24 套主题色板'}
                </span>
              </li>
              <li className="flex items-start gap-1.5">
                <RiCheckLine className="mt-0.5 size-3.5 shrink-0 text-status-lime-text" aria-hidden />
                <span>
                  {isEn
                    ? 'Zero-Key Job Delivery Pack ZIP (Word + cover letter + interview prep)'
                    : '无 Key 岗位投递包 ZIP（定制 Word + 零编造求职信 + 面试追问）'}
                </span>
              </li>
              <li className="flex items-start gap-1.5">
                <RiCheckLine className="mt-0.5 size-3.5 shrink-0 text-status-lime-text" aria-hidden />
                <span>
                  {isEn
                    ? 'Unlimited tailored versions, word-level Diff & 30 snapshots'
                    : '无限岗位定向简历、跨版本词级 Diff 与 30 份版本快照'}
                </span>
              </li>
            </ul>
          </div>

          <div className="space-y-1.5 rounded-2xl border border-separator-border bg-background-secondary-default/55 px-3.5 py-2.5">
            <Chip color="blue" variant="caption">
              {isEn ? 'Optional · Enhanced with Your BYOK Key' : '搭配自备 BYOK 密钥增强'}
            </Chip>
            <ul className="space-y-1 text-caption-1-regular text-text-secondary">
              <li className="flex items-start gap-1.5">
                <RiSparkling2Line className="mt-0.5 size-3.5 shrink-0 text-accent-600" aria-hidden />
                <span>
                  {isEn
                    ? 'Full-résumé batch polishing with anti-hallucination verification'
                    : '全篇批量方法论精修与逐条反幻觉复核'}
                </span>
              </li>
              <li className="flex items-start gap-1.5">
                <RiSparkling2Line className="mt-0.5 size-3.5 shrink-0 text-accent-600" aria-hidden />
                <span>
                  {isEn
                    ? 'Incremental English / bilingual translation & fixed glossary'
                    : '英文 / 双语分块增量精译与固定术语表'}
                </span>
              </li>
              <li className="flex items-start gap-1.5">
                <RiSparkling2Line className="mt-0.5 size-3.5 shrink-0 text-accent-600" aria-hidden />
                <span>
                  {isEn
                    ? 'Deep role-specific interview probes & STAR talking points'
                    : '深度定制模拟面试追问与回答框架'}
                </span>
              </li>
            </ul>
          </div>
        </div>

        {/* Static Mirror Honest Notice vs Transient Official-Host Network Error */}
        {isStaticMirror ? (
          <div
            role="status"
            data-testid="pricing-static-mirror-notice"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-status-yellow-text/25 bg-status-yellow-background/50 px-3.5 py-2.5 text-caption-1-regular text-text-secondary"
          >
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <RiInformationLine className="mt-0.5 size-4 shrink-0 text-status-yellow-text" aria-hidden />
              <p className="min-w-0 flex-1">
                <span className="font-medium text-text-primary">
                  {isEn ? 'Static mirror notice: ' : '静态镜像部署提示：'}
                </span>
                {isEn ? (
                  <>
                    This site is an open-source static mirror without online{' '}
                    <code className="font-mono">/api/license</code> verification. Please purchase
                    and activate Pro on the official hosted site.
                  </>
                ) : (
                  <>
                    当前站点为开源纯静态镜像（无线上{' '}
                    <code className="font-mono">/api/license</code>{' '}
                    核销服务），不支持在此购买或核销 Pro
                    授权码。请前往官方托管站完成购买与激活，避免误购无法核销。
                  </>
                )}
              </p>
            </div>
            <Button
              variant="primary"
              size="xs"
              leadingIcon={RiExternalLinkLine}
              onClick={openOfficialActivationSite}
              className="shrink-0"
            >
              {isEn ? 'Activate Pro on official site' : '前往官方托管站激活 Pro'}
            </Button>
          </div>
        ) : networkTempError ? (
          <div
            role="alert"
            data-testid="pricing-network-error-notice"
            className="flex items-start gap-2 rounded-2xl border border-status-orange-text/25 bg-status-orange-background/45 px-3.5 py-2.5 text-caption-1-regular text-status-orange-text"
          >
            <RiInformationLine className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p className="min-w-0 flex-1">
              <span className="font-medium">
                {isEn
                  ? 'Activation service temporarily unreachable: '
                  : '核销服务暂时不可达，请稍后重试：'}
              </span>
              {isEn
                ? 'Could not reach the license API right now. Your license key has not been consumed — check your network and click Activate again.'
                : '当前无法连接授权核销接口（可能为临时网络波动）。你的授权码不会被消耗，请检查网络连接后再次点击「立即激活」。'}
            </p>
          </div>
        ) : null}

        {/* 3. Collapsible License Activation Console (Collapsed by default to cut visual overload by ~35%) */}
        {!isRedeemConsoleOpen ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-separator-border bg-background-secondary-default/70 px-3.5 py-2.5">
            <button
              type="button"
              data-testid="pricing-toggle-redeem-btn"
              aria-expanded={false}
              onClick={() => setShowRedeemConsole(true)}
              className="inline-flex cursor-pointer items-center gap-1.5 text-body-2-medium text-accent-600 transition-colors hover:text-accent-700 outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-border-focus-ring"
            >
              <RiKey2Line className="size-4 shrink-0" aria-hidden />
              <span>{isEn ? 'Already have a license key? Activate →' : '已有授权码？输入激活 →'}</span>
            </button>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setShowRedeemConsole(true);
                  setShowTransferDrawer(true);
                }}
                className="inline-flex cursor-pointer items-center gap-1 text-caption-1-medium text-text-secondary transition-colors hover:text-text-primary outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-border-focus-ring"
              >
                <RiDeviceRecoverLine className="size-3.5" aria-hidden />
                <span>{isEn ? 'Transfer device' : '换机迁移'}</span>
              </button>
              {isDevOrTest ? (
                <Switch
                  size="sm"
                  isSelected={licenseState.sandboxPreviewEnabled}
                  onChange={handleToggleSandbox}
                >
                  <span className="text-caption-1-medium text-text-secondary">
                    {isEn ? 'Preview sandbox' : '评审预览开关'}
                  </span>
                </Switch>
              ) : null}
              {effectiveTier === 'pro' ? (
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => {
                    onUpdateLicense({
                      tier: 'community',
                      plan: undefined,
                      licenseKey: '',
                      deviceToken: undefined,
                      expiresAt: null,
                      sandboxPreviewEnabled: false,
                    });
                    setJustActivated(false);
                    setFeedback({
                      type: 'ok',
                      text: isEn ? 'Switched back to Free edition.' : '已切回免费基础版。',
                    });
                  }}
                >
                  {isEn ? 'Switch to Free' : '切回免费版'}
                </Button>
              ) : null}
            </div>
          </div>
        ) : (
          <div
            ref={keySectionRef}
            className="space-y-3 rounded-3xl border border-border-button-default bg-background-secondary-default p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <RiKey2Line className="size-4 text-accent-600" aria-hidden />
                <span className="text-body-2-semibold text-text-primary">
                  {isStaticMirror
                    ? isEn
                      ? 'Free local features only on this mirror'
                      : '当前镜像仅支持本地免费功能'
                    : isEn
                      ? 'Activate with Single-Use License Key'
                      : '2 步完成授权激活'}
                </span>
                {!isStaticMirror ? (
                  <Chip color="blue" variant="caption">
                    {isEn
                      ? selectedPlanHint === 'monthly'
                        ? 'Selected: ¥8.8 Monthly'
                        : 'Selected: ¥28.8 Lifetime'
                      : `已选：${selectedPlanHint === 'monthly' ? '¥8.8 月卡' : '¥28.8 永久买断'}`}
                  </Chip>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                {isDevOrTest ? (
                  <Switch
                    size="sm"
                    isSelected={licenseState.sandboxPreviewEnabled}
                    onChange={handleToggleSandbox}
                  >
                    <span className="text-caption-1-medium text-text-secondary">
                      {isEn ? 'Preview sandbox' : '评审预览开关'}
                    </span>
                  </Switch>
                ) : null}
                {effectiveTier === 'pro' ? (
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() => {
                      onUpdateLicense({
                        tier: 'community',
                        plan: undefined,
                        licenseKey: '',
                        deviceToken: undefined,
                        expiresAt: null,
                        sandboxPreviewEnabled: false,
                      });
                      setJustActivated(false);
                      setFeedback({
                        type: 'ok',
                        text: isEn ? 'Switched back to Free edition.' : '已切回免费基础版。',
                      });
                    }}
                  >
                    {isEn ? 'Switch to Free' : '切回免费版'}
                  </Button>
                ) : null}
                {!isStaticMirror && !justActivated ? (
                  <Button
                    variant="ghost"
                    size="xs"
                    trailingIcon={RiArrowUpSLine}
                    onClick={() => {
                      setShowRedeemConsole(false);
                      setShowTransferDrawer(false);
                      setFeedback(null);
                      setNetworkTempError(false);
                    }}
                    className="bg-transparent text-text-secondary hover:bg-background-primary-hover hover:text-text-primary"
                  >
                    {isEn ? 'Collapse' : '收起'}
                  </Button>
                ) : null}
              </div>
            </div>

            {isStaticMirror ? (
              <div
                data-testid="pricing-static-mirror-cta"
                className="flex flex-col items-start justify-between gap-3 rounded-2xl border border-separator-border bg-background-primary-default p-4 sm:flex-row sm:items-center"
              >
                <div className="space-y-1">
                  <p className="text-body-2-semibold text-text-primary">
                    {isEn
                      ? 'Purchase and activate Pro on the official hosted site'
                      : '请前往官方托管站完成 Pro 购买与卡密核销'}
                  </p>
                  <p className="text-caption-1-regular text-text-secondary">
                    {isEn
                      ? 'Redemption is disabled on pure static mirrors so you never purchase a key you cannot verify here. All free watermark-free features remain fully usable.'
                      : '为防止在纯静态站点购卡后无法核销，本镜像已暂停购买与卡密校验入口；全部免费基础排版与无水印导出功能仍可照常使用。'}
                  </p>
                </div>
                <a
                  href={resolvedOfficialUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 w-full shrink-0 items-center justify-center gap-1.5 rounded-lg bg-button-primary px-3 text-body-2-medium text-text-white shadow-xs transition-opacity hover:opacity-92 outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring sm:w-auto"
                >
                  <RiExternalLinkLine className="size-4 shrink-0" aria-hidden />
                  <span>{isEn ? 'Activate Pro on official site' : '前往官方托管站激活 Pro'}</span>
                </a>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-[260px_1fr]">
                {/* Step 1: Transparent Official Purchase Guidance (Zero opaque channel codes) */}
                <div className="flex min-w-0 flex-col justify-between gap-2.5 rounded-2xl border border-separator-border bg-background-primary-default p-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-caption-1-semibold text-text-primary">
                      <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-600 text-caption-2-semibold text-text-white tabular-nums">
                        1
                      </span>
                      <span>{isEn ? 'Get a single-use license key' : '获取官方单次授权码'}</span>
                    </div>
                    <p className="text-caption-1-regular leading-relaxed text-text-secondary">
                      {isEn ? (
                        <>
                          Order{' '}
                          <span className="text-text-primary">
                            CV-Tailor Pro ({selectedPlanHint === 'monthly' ? '¥8.8 Monthly' : '¥28.8 Lifetime'})
                          </span>{' '}
                          via the official channel (WeChat Pay / Alipay) to receive your instant key{' '}
                          <code className="font-mono text-text-primary">
                            JJ-PRO-{selectedPlanHint === 'monthly' ? 'M' : 'L'}-…
                          </code>
                        </>
                      ) : (
                        <>
                          通过 <span className="font-medium text-text-primary">cv-tailor.win</span>{' '}
                          官方渠道选购「CV-Tailor 简小匠 Pro{' '}
                          {selectedPlanHint === 'monthly' ? '月卡 ¥8.8' : '永久买断 ¥28.8'}
                          」（支持微信/支付宝），即时获取单次授权码{' '}
                          <code className="font-mono text-text-primary">
                            JJ-PRO-{selectedPlanHint === 'monthly' ? 'M' : 'L'}-…
                          </code>
                        </>
                      )}
                    </p>
                  </div>

                  {activeStoreUrl ? (
                    <Button
                      variant="secondary"
                      size="small"
                      leadingIcon={RiExternalLinkLine}
                      onClick={() => window.open(activeStoreUrl, '_blank', 'noopener,noreferrer')}
                      className="w-full shrink-0"
                    >
                      {isEn
                        ? 'Purchase at official store →'
                        : '前往官方发卡店下单（支持微信/支付宝）→'}
                    </Button>
                  ) : (
                    <div className="space-y-1.5">
                      <Button
                        variant="secondary"
                        size="small"
                        leadingIcon={RiExternalLinkLine}
                        onClick={openOfficialActivationSite}
                        className="w-full shrink-0"
                      >
                        {isEn ? 'Open cv-tailor.win purchase guide' : '前往 cv-tailor.win 官方指引'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        leadingIcon={RiStore2Line}
                        onClick={() => void handleCopyProductName()}
                        className="w-full bg-transparent text-text-secondary hover:bg-background-secondary-hover hover:text-text-primary"
                      >
                        {isEn ? 'Copy official product name' : '复制官方商品名称'}
                      </Button>
                    </div>
                  )}
                </div>

                {/* Step 2: License Redemption Inputs + Sole Primary CTA */}
                <div className="flex min-w-0 flex-col justify-between gap-2.5 rounded-2xl border border-separator-border bg-background-primary-default p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-caption-1-semibold text-text-primary">
                      <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-600 text-caption-2-semibold text-text-white tabular-nums">
                        2
                      </span>
                      <span>{isEn ? 'Enter license key to unlock' : '输入授权码立即解锁'}</span>
                    </div>
                    {isDevOrTest ? (
                      <Button
                        variant="ghost"
                        size="xs"
                        leadingIcon={RiSparkling2Line}
                        onClick={() => {
                          setKeyInput('RMP-PRO-2026-OPEN');
                          setOwnerInput('reviewer@cv-tailor.win');
                        }}
                      >
                        {isEn ? 'Fill demo key' : '填入演示码'}
                      </Button>
                    ) : null}
                  </div>

                  <div className="space-y-2.5">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <Input
                        label={isEn ? 'Pro License Key' : '商业版授权码'}
                        size="small"
                        className="min-w-0"
                        spellCheck={false}
                        value={keyInput}
                        onChange={setKeyInput}
                        placeholder="JJ-PRO-L-XXXX-XXXX…"
                        inputClassName="font-mono text-body-2-regular"
                      />
                      <Input
                        label={isEn ? 'Bound Phone / Email' : '绑定手机号 / 邮箱'}
                        size="small"
                        className="min-w-0"
                        spellCheck={false}
                        value={ownerInput}
                        onChange={setOwnerInput}
                        placeholder={isEn ? 'For device transfers…' : '用于换机核验…'}
                      />
                    </div>
                    <Button
                      variant="primary"
                      size="small"
                      disabled={submitting}
                      leadingIcon={RiLockUnlockLine}
                      aria-label={
                        submitting
                          ? isEn
                            ? 'Activating…'
                            : '核销中…'
                          : isEn
                            ? 'Verify and activate license'
                            : '校验并激活授权（立即激活）'
                      }
                      onClick={() => void handleActivateKey()}
                      className="w-full shrink-0 whitespace-nowrap"
                    >
                      {submitting
                        ? isEn
                          ? 'Activating…'
                          : '核销中…'
                        : isEn
                          ? 'Activate Now'
                          : '立即激活'}
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {feedback ? (
              <p
                role={feedback.type === 'err' ? 'alert' : 'status'}
                className={cx(
                  'flex items-center gap-1.5 text-body-2-medium',
                  feedback.type === 'ok' ? 'text-status-lime-text' : 'text-text-error-primary'
                )}
              >
                <RiShieldCheckLine className="size-4 shrink-0" aria-hidden />
                <span>{feedback.text}</span>
              </p>
            ) : null}

            {/* Low-Frequency Device Transfer Disclosure */}
            {!isStaticMirror ? (
              <div className="border-t border-separator-border pt-2">
                <button
                  type="button"
                  aria-expanded={showTransferDrawer}
                  onClick={() => setShowTransferDrawer((prev) => !prev)}
                  className="inline-flex cursor-pointer items-center gap-1.5 text-caption-1-medium text-text-secondary transition-colors hover:text-text-primary outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                >
                  <RiDeviceRecoverLine className="size-3.5" aria-hidden />
                  <span>
                    {isEn
                      ? 'Switched computers? Expand device transfer'
                      : '更换电脑了？展开换机迁移'}
                  </span>
                  {showTransferDrawer ? (
                    <RiArrowUpSLine className="size-4" aria-hidden />
                  ) : (
                    <RiArrowDownSLine className="size-4" aria-hidden />
                  )}
                </button>

                {showTransferDrawer ? (
                  <div className="mt-2.5 space-y-2.5 rounded-2xl border border-separator-border bg-background-primary-default p-3">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <Input
                        label={isEn ? 'Original License Key' : '原授权码'}
                        size="small"
                        className="min-w-0"
                        spellCheck={false}
                        value={keyInput}
                        onChange={setKeyInput}
                        placeholder="JJ-PRO-L-XXXX-XXXX…"
                        inputClassName="font-mono text-body-2-regular"
                      />
                      <Input
                        label={isEn ? 'Original Phone / Email' : '原绑定手机号 / 邮箱'}
                        size="small"
                        className="min-w-0"
                        spellCheck={false}
                        value={ownerInput}
                        onChange={setOwnerInput}
                        placeholder={isEn ? 'Same as first activation…' : '与首次激活一致…'}
                      />
                      <Input
                        label={isEn ? 'Recovery Code' : '恢复口令'}
                        size="small"
                        className="min-w-0"
                        spellCheck={false}
                        value={recoveryInput}
                        onChange={setRecoveryInput}
                        placeholder={isEn ? 'e.g. RCV-A1B2C3…' : '如 RCV-A1B2C3…'}
                        inputClassName="font-mono text-body-2-regular"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-caption-1-regular text-text-tertiary">
                        {isEn
                          ? 'Transferring immediately revokes the previous device (up to 2 transfers per 30 days).'
                          : '迁移成功后旧电脑凭证立即失效（30 天内最多迁移 2 次）'}
                      </span>
                      <Button
                        variant="secondary"
                        size="small"
                        disabled={submitting}
                        leadingIcon={RiDeviceRecoverLine}
                        onClick={() => void handleTransferDevice()}
                      >
                        {submitting
                          ? isEn
                            ? 'Transferring…'
                            : '迁移中…'
                          : isEn
                            ? 'Transfer to this device'
                            : '迁移至当前设备'}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        )}

        {/* Single Restrained Trust Footnote */}
        <p className="text-center text-caption-2-regular text-text-tertiary">
          {isEn
            ? 'Open & transparent: MIT open-source · Local-first browser storage (BYOK sends selected fields only when triggered) · No auto-renewal · 7-day offline ticket renewal'
            : '开源透明：MIT 协议源码公开 · 默认本地存储（仅手动启用 BYOK 后才向你配置的模型发送所选字段）· 单次核销无自动续费 · 7 天离线票据续签'}
        </p>
      </ModalBody>
    </Modal>
  );
};
