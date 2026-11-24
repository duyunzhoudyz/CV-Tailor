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
    price: 8,
    unit: '/ 月',
    badge: '约 ¥0.27/天 · 求职冲刺',
    summary: '30 天全功能解锁，校招/社招集中投递期首选',
  },
  lifetime: {
    id: 'lifetime' as const,
    name: 'Pro 永久买断',
    price: 28,
    unit: '一次买断',
    badge: '推荐 · 3.5 个月回本',
    summary: '终身解锁全部 21 套（含 5 套旗舰惊艳系列）高阶模板与后续新增 Pro 版式',
  },
};

export const EDITION_CATALOG: Record<EditionTier, EditionFeatureMatrix> = {
  community: {
    tier: 'community',
    label: '免费基础版',
    tagline: '免费 2 份（1 母版 + 1 定向版）、老简历解析与 4 套基础模板永久免费无水印',
    priceDisplay: '¥0 永久免费',
    billingNote: '4 套标准基础模板 · 免费 2 份（1 母版 + 1 定向版）· 无水印矢量 PDF 导出 · BYOK 零加价',
    maxStoredSnapshots: 2,
    maxManagedDocuments: 2,
    allowProTemplates: false,
    allowFullBatchRewrite: false,
    allowCustomBrandAccent: false,
    allowAtsXrayExportReport: false,
    allowAiBilingualTranslate: false,
    allowCrossVersionDiff: false,
    allowInterviewPrep: false,
  },
  pro: {
    tier: 'pro',
    label: '商业增强版 Pro',
    tagline: '无限岗位派生版 + 跨版本 Diff + 面试弹药库，高阶精排模板与全篇双语翻译',
    priceDisplay: '¥8/月 或 ¥28 买断',
    billingNote: '解锁全部 21 套（含 5 套旗舰惊艳系列）高阶模板 · 无限岗位派生版 + 跨版本 Diff + 面试弹药库 · 30 份版本快照',
    maxStoredSnapshots: 30,
    maxManagedDocuments: 999,
    allowProTemplates: true,
    allowFullBatchRewrite: true,
    allowCustomBrandAccent: true,
    allowAtsXrayExportReport: true,
    allowAiBilingualTranslate: true,
    allowCrossVersionDiff: true,
    allowInterviewPrep: true,
  },
};

// Supports both 16688 storefront single-use keys (JJ-PRO-M-XXXX-XXXX / JJ-PRO-L-XXXX-XXXX)
// and official reviewer demo key (RMP-PRO-2026-OPEN). Cryptographic authenticity is enforced server-side.
const PRO_KEY_PATTERN = /^(?:JJ-PRO-[ML]-[A-Z0-9]{4}-[A-Z0-9]{4}|RMP-PRO-[A-Z0-9]{4}-[A-Z0-9]{4})$/i;

export function verifyLicenseKey(rawKey: string): boolean {
  const normalized = rawKey.trim().toUpperCase();
  return PRO_KEY_PATTERN.test(normalized);
}

export function isSandboxPreviewAllowed(envOverride?: {
  DEV?: boolean;
  MODE?: string;
}): boolean {
  const dev = envOverride ? Boolean(envOverride.DEV) : Boolean(import.meta.env.DEV);
  const mode = envOverride ? envOverride.MODE : import.meta.env.MODE;
  return dev || mode === 'test';
}

export function getEffectiveEdition(
  state: LicenseState,
  options?: { allowSandbox?: boolean }
): EditionTier {
  const sandboxAllowed = options?.allowSandbox ?? isSandboxPreviewAllowed();
  const effectiveSandbox = sandboxAllowed && Boolean(state.sandboxPreviewEnabled);
  if (state.expiresAt && new Date(state.expiresAt).getTime() < Date.now()) {
    return effectiveSandbox ? 'pro' : 'community';
  }
  if (state.tier === 'pro' || effectiveSandbox) {
    return 'pro';
  }
  return 'community';
}

export function getEffectiveCapabilities(
  state: LicenseState,
  options?: { allowSandbox?: boolean }
): EditionFeatureMatrix {
  return EDITION_CATALOG[getEffectiveEdition(state, options)];
}
