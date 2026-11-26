import { isLocalDemoAllowed, isProStateStructurallyValid } from './licenseService';
export { verifyLicenseKey } from './licenseService';

export type EditionTier = 'community' | 'pro';
export type LicensePlanType = 'monthly' | 'lifetime';

export interface EditionFeatureMatrix {
  tier: EditionTier;
  label: string;
  tagline: string;
  priceDisplay: string;
  billingNote: string;
  maxStoredSnapshots: number;
  maxManagedDocuments: number;
  allowProTemplates: boolean;
  allowFullBatchRewrite: boolean;
  allowCustomBrandAccent: boolean;
  allowAtsXrayExportReport: boolean;
  allowAiBilingualTranslate: boolean;
  allowCrossVersionDiff: boolean;
  allowInterviewPrep: boolean;
  allowJobDeliveryPack: boolean;
}

export type UpgradeTrigger =
  | 'template'
  | 'export-pro'
  | 'delivery-pack'
  | 'doc-quota'
  | 'batch-polish'
  | 'bilingual'
  | 'interview'
  | 'ats-report'
  | 'general';

export interface UpgradeContext {
  trigger: UpgradeTrigger;
  templateId?: string;
  templateName?: string;
  pendingJobCount?: number;
  pendingActionLabel?: string;
  resumeDocId?: string;
  /** 核销成功后需要自动续办的动作标识 */
  resumeAction?: 'export-pdf' | 'export-docx' | 'export-delivery-pack' | 'derive-jd' | 'batch-polish' | 'bilingual' | 'apply-template';
}

export interface LicenseState {
  tier: EditionTier;
  plan?: LicensePlanType;
  licenseKey: string;
  ownerMasked?: string;
  deviceToken?: string;
  expiresAt?: string | null;
  sandboxPreviewEnabled: boolean;
  activatedAt?: string;
}

export const PRO_PRICING_PLANS = {
  monthly: {
    id: 'monthly' as const,
    name: 'Pro 月卡',
    price: 8.8,
    unit: '/ 月',
    badge: '约 ¥0.29/天 · 求职冲刺',
    summary: '集中投递期间解锁 30 天本地 Pro 权益，模型增强需自备 BYOK 密钥',
  },
  lifetime: {
    id: 'lifetime' as const,
    name: 'Pro 永久买断',
    price: 28.8,
    unit: '一次买断',
    badge: '推荐 · 一次买断覆盖后续旗舰更新',
    summary: '长期保有旗舰版式、岗位投递包与版本对比，换岗时无需重复订阅',
  },
};

export const EDITION_CATALOG: Record<EditionTier, EditionFeatureMatrix> = {
  community: {
    tier: 'community',
    label: '免费基础版',
    tagline: '免费 2 份（1 母版 + 1 定向版），4 套基础模板，单份 PDF / DOCX 永久免费无水印',
    priceDisplay: '¥0 永久免费',
    billingNote: '4 套基础模板 · 老简历解析 · 单份矢量 PDF / DOCX 永久免费无水印 · BYOK 零加价',
    maxStoredSnapshots: 2,
    maxManagedDocuments: 2,
    allowProTemplates: false,
    allowFullBatchRewrite: false,
    allowCustomBrandAccent: false,
    allowAtsXrayExportReport: false,
    allowAiBilingualTranslate: false,
    allowCrossVersionDiff: false,
    allowInterviewPrep: false,
    allowJobDeliveryPack: false,
  },
  pro: {
    tier: 'pro',
    label: '商业增强版 Pro',
    tagline: '本地即用：21 套版式（含 5 套旗舰）、无限岗位定向、无 Key 岗位投递包、跨版本 Diff',
    priceDisplay: '¥8.8/月 或 ¥28.8 买断',
    billingNote: '本地保留 30 份版本快照；全篇语义改写、AI 双语精译、深度面试模拟需自备 BYOK 密钥',
    maxStoredSnapshots: 30,
    maxManagedDocuments: Number.POSITIVE_INFINITY,
    allowProTemplates: true,
    allowFullBatchRewrite: true,
    allowCustomBrandAccent: true,
    allowAtsXrayExportReport: true,
    allowAiBilingualTranslate: true,
    allowCrossVersionDiff: true,
    allowInterviewPrep: true,
    allowJobDeliveryPack: true,
  },
};

export function isSandboxPreviewAllowed(): boolean {
  return isLocalDemoAllowed();
}

export function getEffectiveEdition(
  state: LicenseState,
  options?: { allowSandbox?: boolean }
): EditionTier {
  const sandboxAllowed = isSandboxPreviewAllowed() && options?.allowSandbox !== false;
  return (sandboxAllowed && state.sandboxPreviewEnabled) || isProStateStructurallyValid(state)
    ? 'pro'
    : 'community';
}

export function getEffectiveCapabilities(
  state: LicenseState,
  options?: { allowSandbox?: boolean }
): EditionFeatureMatrix {
  return EDITION_CATALOG[getEffectiveEdition(state, options)];
}
