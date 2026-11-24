import React, { useEffect, useState } from 'react';
import {
  LicenseState,
  PRO_PRICING_PLANS,
  getEffectiveEdition,
} from '../core/editionManager';
import {
  redeemSingleUseLicense,
  transferLicenseToCurrentDevice,
} from '../core/licenseService';
import {
  RiAwardLine,
  RiVipCrownLine,
  RiDeviceRecoverLine,
  RiExternalLinkLine,
  RiFileCopyLine,
  RiKey2Line,
  RiLockUnlockLine,
  RiShieldCheckLine,
  RiSparkling2Line,
  RiStore2Line,
} from '@remixicon/react';
import { Modal, ModalBody, ModalHeader } from '@/components/base/modal/modal';
import { Input } from '@/components/base/input/input';
import { Button } from '@/components/base/buttons/button';
import { Switch } from '@/components/base/switch/switch';
import { Chip } from '@/components/base/badges/chip';
import { Tabs, Tab, TabList, TabPanel } from '@/components/base/tabs/tabs';

interface EditionPricingModalProps {
  isOpen: boolean;
  licenseState: LicenseState;
  onUpdateLicense: (next: LicenseState) => void;
  onClose: () => void;
}

export const EditionPricingModal: React.FC<EditionPricingModalProps> = ({
  isOpen,
  licenseState,
  onUpdateLicense,
  onClose,
}) => {
  const [keyInput, setKeyInput] = useState(licenseState.licenseKey || '');
  const [ownerInput, setOwnerInput] = useState('');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [selectedPlanHint, setSelectedPlanHint] = useState<'monthly' | 'lifetime' | null>(null);
  const [consoleTab, setConsoleTab] = useState<'redeem' | 'transfer'>('redeem');
  const [submitting, setSubmitting] = useState(false);
  const [issuedRecoveryCode, setIssuedRecoveryCode] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const keySectionRef = React.useRef<HTMLDivElement | null>(null);

  const isDevOrTest = import.meta.env.DEV || import.meta.env.MODE === 'test';
  const storeBaseUrl = (import.meta.env.VITE_STORE_16688_URL as string | undefined)?.trim() || '';
  const activeStoreUrl =
    (selectedPlanHint === 'monthly'
      ? (import.meta.env.VITE_STORE_16688_MONTHLY_URL as string | undefined)?.trim()
      : selectedPlanHint === 'lifetime'
        ? (import.meta.env.VITE_STORE_16688_LIFETIME_URL as string | undefined)?.trim()
        : '') || storeBaseUrl;

  useEffect(() => {
    if (isOpen) {
      const urlKey =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search).get('key') || ''
          : '';
      setKeyInput(urlKey.trim().toUpperCase() || licenseState.licenseKey || '');
      setConsoleTab('redeem');
      setFeedback(null);
      setIssuedRecoveryCode(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const focusRedeemConsole = (plan: 'monthly' | 'lifetime') => {
    setSelectedPlanHint(plan);
    setConsoleTab('redeem');
    keySectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  };

  const handleCopyStoreKeyword = async () => {
    const keyword =
      selectedPlanHint === 'monthly'
        ? '简匠 Pro 月卡'
        : selectedPlanHint === 'lifetime'
          ? '简匠 Pro 永久买断'
          : '简匠 Pro';
    try {
      await navigator.clipboard.writeText(keyword);
      setFeedback({ type: 'ok', text: `已复制「${keyword}」，前往 16688 小铺搜索下单即可自动发卡。` });
    } catch {
      setFeedback({ type: 'ok', text: `请前往 16688 小铺搜索「${keyword}」下单获取单次授权码。` });
    }
  };

  const effectiveTier = getEffectiveEdition(licenseState);

  const handleActivateKey = async () => {
    const trimmedKey = keyInput.trim().toUpperCase();
    const owner =
      ownerInput.trim() ||
      (isDevOrTest && trimmedKey === 'RMP-PRO-2026-OPEN' ? 'reviewer@jianjiang.app' : '');
    if (!owner) {
      setFeedback({ type: 'err', text: '请填写绑定手机号或邮箱（用于防转借核验及后续换设备迁移）。' });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await redeemSingleUseLicense({
        licenseKey: trimmedKey,
        ownerAccount: owner,
      });
      if (res.ok) {
        onUpdateLicense({
          tier: 'pro',
          plan: res.plan || 'lifetime',
          licenseKey: trimmedKey,
          ownerMasked: res.ownerMasked,
          deviceToken: res.deviceToken,
          expiresAt: res.expiresAt ?? null,
          sandboxPreviewEnabled: false,
          activatedAt: new Date().toISOString(),
        });
        if (res.recoveryCode) {
          setIssuedRecoveryCode(res.recoveryCode);
        }
        setFeedback({ type: 'ok', text: res.message });
      } else {
        setFeedback({ type: 'err', text: res.message });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleTransferDevice = async () => {
    if (!keyInput.trim() || !ownerInput.trim() || !recoveryInput.trim()) {
      setFeedback({ type: 'err', text: '请完整填写原授权码、绑定账号与恢复口令。' });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await transferLicenseToCurrentDevice({
        licenseKey: keyInput,
        ownerAccount: ownerInput,
        recoveryCode: recoveryInput,
      });
      if (res.ok) {
        onUpdateLicense({
          tier: 'pro',
          plan: res.plan || 'lifetime',
          licenseKey: keyInput.trim().toUpperCase(),
          ownerMasked: res.ownerMasked,
          deviceToken: res.deviceToken,
          expiresAt: res.expiresAt ?? null,
          sandboxPreviewEnabled: false,
          activatedAt: new Date().toISOString(),
        });
        setFeedback({ type: 'ok', text: res.message });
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
        ? '已开启 Pro 预览体验模式。'
        : '已切回免费基础版边界。',
    });
  };

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      size="xl"
    >
      <ModalHeader
        icon={RiVipCrownLine}
        title="升级简匠 Pro"
        description="免费 4 套模板永久可用；Pro 解锁全部 21 套精排模板（含 5 套旗舰系列）、全篇精修与英文双语。"
        closeLabel="关闭版本对比弹窗"
      />

      <ModalBody className="space-y-5">
        {/* Top 3-Tier Visual Pricing Cards (Free / ¥8 Monthly / ¥28 Lifetime Hero) */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {/* Free Tier */}
          <div className="flex flex-col justify-between rounded-2xl border border-separator-border bg-background-secondary-default p-4">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-body-medium text-text-primary">免费基础版</span>
                {effectiveTier === 'community' ? (
                  <Chip color="neutral" variant="caption">当前使用</Chip>
                ) : null}
              </div>
              <div className="mt-2 flex items-baseline gap-1">
                <span className="font-mono text-title-1-semibold text-text-primary">¥0</span>
                <span className="text-caption-1-regular text-text-tertiary">永久免费</span>
              </div>
              <p className="mt-3 text-caption-1-regular text-text-secondary">
                4 套基础模板，含老简历解析、体检与无水印 PDF 导出。
              </p>
            </div>
          </div>

          {/* ¥8/mo Monthly Pro */}
          <div className="flex flex-col justify-between rounded-2xl border border-border-button-default bg-background-primary-default p-4 shadow-2xs">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-body-medium text-text-primary">
                  {PRO_PRICING_PLANS.monthly.name}
                </span>
                <Chip color="blue" variant="caption">冲刺首选</Chip>
              </div>
              <div className="mt-2 flex items-baseline gap-1">
                <span className="font-mono text-title-1-semibold text-text-primary">
                  ¥{PRO_PRICING_PLANS.monthly.price}
                </span>
                <span className="text-caption-1-medium text-text-secondary">
                  {PRO_PRICING_PLANS.monthly.unit}
                </span>
              </div>
              <p className="mt-1 text-caption-1-regular text-text-tertiary">
                {PRO_PRICING_PLANS.monthly.badge}
              </p>
              <p className="mt-3 text-caption-1-medium text-text-primary">
                30 天解锁全部 Pro 能力：21 套模板（含 5 套旗舰）、24 套色板、全篇精修、双语与 30 份版本。
              </p>
            </div>
            <Button
              variant="secondary"
              size="small"
              className="mt-4 w-full"
              onClick={() => focusRedeemConsole('monthly')}
            >
              {licenseState.plan === 'monthly' ? '月卡生效中' : '获取月卡授权码 · ¥8'}
            </Button>
          </div>

          {/* ¥28 Lifetime Hero Card */}
          <div className="relative flex flex-col justify-between overflow-hidden rounded-2xl border-2 border-accent-600 bg-linear-to-b from-status-blue-background/55 to-background-primary-default p-4 shadow-sm">
            <div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1 text-body-medium font-semibold text-accent-600">
                  <RiAwardLine className="size-4" />
                  {PRO_PRICING_PLANS.lifetime.name}
                </span>
                <Chip color="orange" variant="caption">
                  {licenseState.plan === 'lifetime' ? '已买断' : '最划算'}
                </Chip>
              </div>
              <div className="mt-2 flex items-baseline gap-1.5">
                <span className="font-mono text-title-1-semibold text-accent-600">
                  ¥{PRO_PRICING_PLANS.lifetime.price}
                </span>
                <span className="text-caption-1-medium text-text-secondary">一次买断 · 终身有效</span>
              </div>
              <p className="mt-1 text-caption-1-medium text-status-orange-text">
                仅 3.5 个月卡费用，含后续所有新增 Pro 模板
              </p>
              <p className="mt-3 text-caption-1-medium text-text-primary">
                永久享有 Pro 全部能力，免续费，同步解锁后续新增 Pro 模板。
              </p>
            </div>
            <Button
              variant="primary"
              size="small"
              className="mt-4 w-full"
              onClick={() => focusRedeemConsole('lifetime')}
            >
              {licenseState.plan === 'lifetime' ? '买断已生效' : '立即买断永久版 · ¥28'}
            </Button>
          </div>
        </div>

        {/* 16688 Storefront & Single-Use Key Redemption / Device Transfer Console */}
        <div
          ref={keySectionRef}
          className="space-y-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <RiStore2Line className="size-4 text-accent-600" />
              <span className="text-body-2-medium text-text-primary">
                授权码激活与换机
              </span>
              {selectedPlanHint ? (
                <Chip color="blue" variant="caption">
                  已选：{selectedPlanHint === 'monthly' ? '¥8 月卡' : '¥28 永久买断'}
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
                  <span className="text-caption-1-medium text-text-secondary">评审预览开关</span>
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
                    setFeedback({ type: 'ok', text: '已切回免费基础版。' });
                  }}
                >
                  切回免费版
                </Button>
              ) : null}
            </div>
          </div>

          {/* Always-visible 16688 Storefront Purchase & Redemption Guide */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent-500/25 bg-status-blue-background/35 px-3 py-2 text-caption-1-regular text-text-secondary">
            <span>
              {selectedPlanHint ? (
                <>
                  在 16688 小铺下单「简匠 Pro {selectedPlanHint === 'monthly' ? '月卡 ¥8' : '永久买断 ¥28'}」，凭自动发放卡密{' '}
                  <code className="font-mono text-text-primary">
                    JJ-PRO-{selectedPlanHint === 'monthly' ? 'M' : 'L'}-XXXX-XXXX
                  </code>{' '}
                  在下方激活。
                </>
              ) : (
                <>
                  前往 16688 小铺购买「简匠 Pro」月卡（¥8）或买断（¥28），自动发卡后将{' '}
                  <code className="font-mono text-text-primary">JJ-PRO-…</code> 填入下方激活。
                </>
              )}
            </span>
            {activeStoreUrl ? (
              <Button
                variant="secondary"
                size="xs"
                leadingIcon={RiExternalLinkLine}
                onClick={() => window.open(activeStoreUrl, '_blank', 'noopener,noreferrer')}
              >
                前往 16688 下单
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="xs"
                leadingIcon={RiFileCopyLine}
                onClick={handleCopyStoreKeyword}
              >
                复制 16688 商品名
              </Button>
            )}
          </div>

          <Tabs
            selectedKey={consoleTab}
            onSelectionChange={(k) => setConsoleTab(String(k) as 'redeem' | 'transfer')}
          >
            <TabList aria-label="授权操作">
              <Tab id="redeem" icon={RiKey2Line}>
                激活授权码
              </Tab>
              <Tab id="transfer" icon={RiDeviceRecoverLine}>
                换机迁移
              </Tab>
            </TabList>

            <TabPanel id="redeem" className="space-y-3 pt-1">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <Input
                  label="商业版授权码"
                  size="small"
                  spellCheck={false}
                  value={keyInput}
                  onChange={setKeyInput}
                  placeholder="JJ-PRO-L-XXXX-XXXX…"
                  inputClassName="font-mono text-body-2-regular"
                />
                <Input
                  label="绑定手机号 / 邮箱"
                  size="small"
                  spellCheck={false}
                  value={ownerInput}
                  onChange={setOwnerInput}
                  placeholder="用于后续更换电脑核验身份…"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-caption-1-regular text-text-tertiary">
                  激活后自动生成换机恢复口令
                </span>
                <div className="flex items-center gap-1.5">
                  {isDevOrTest ? (
                    <Button
                      variant="secondary"
                      size="small"
                      leadingIcon={RiSparkling2Line}
                      onClick={() => {
                        setKeyInput('RMP-PRO-2026-OPEN');
                        setOwnerInput('reviewer@jianjiang.app');
                      }}
                    >
                      填入演示码
                    </Button>
                  ) : null}
                  <Button
                    variant="primary"
                    size="small"
                    disabled={submitting}
                    leadingIcon={RiLockUnlockLine}
                    onClick={handleActivateKey}
                  >
                    {submitting ? '核销中…' : '校验并激活授权'}
                  </Button>
                </div>
              </div>
            </TabPanel>

            <TabPanel id="transfer" className="space-y-3 pt-1">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <Input
                  label="原授权码"
                  size="small"
                  spellCheck={false}
                  value={keyInput}
                  onChange={setKeyInput}
                  placeholder="JJ-PRO-L-XXXX-XXXX…"
                  inputClassName="font-mono text-body-2-regular"
                />
                <Input
                  label="原绑定手机号 / 邮箱"
                  size="small"
                  spellCheck={false}
                  value={ownerInput}
                  onChange={setOwnerInput}
                  placeholder="与首次激活一致…"
                />
                <Input
                  label="恢复口令"
                  size="small"
                  spellCheck={false}
                  value={recoveryInput}
                  onChange={setRecoveryInput}
                  placeholder="如 RCV-A1B2C3…"
                  inputClassName="font-mono text-body-2-regular"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-caption-1-regular text-text-tertiary">
                  迁移成功后旧电脑凭证立即失效，防共享限 30 天内最多迁移 2 次
                </span>
                <Button
                  variant="primary"
                  size="small"
                  disabled={submitting}
                  leadingIcon={RiDeviceRecoverLine}
                  onClick={handleTransferDevice}
                >
                  {submitting ? '迁移中…' : '迁移至当前设备'}
                </Button>
              </div>
            </TabPanel>
          </Tabs>

          {issuedRecoveryCode ? (
            <div className="rounded-xl border border-status-orange-text/25 bg-status-orange-background/60 p-3 text-caption-1-medium text-status-orange-text">
              请立即截图保存您的换机恢复口令：
              <code className="mx-1.5 rounded bg-background-primary-default px-2 py-0.5 font-mono text-body-2-medium text-text-primary">
                {issuedRecoveryCode}
              </code>
              （更换电脑时凭「原授权码 + 绑定账号 + 恢复口令」一键解绑旧设备）
            </div>
          ) : null}

          {feedback ? (
            <p
              role={feedback.type === 'err' ? 'alert' : 'status'}
              className={`flex items-center gap-1.5 text-body-2-medium ${
                feedback.type === 'ok' ? 'text-status-lime-text' : 'text-text-error-primary'
              }`}
            >
              <RiShieldCheckLine className="size-4 shrink-0" />
              {feedback.text}
            </p>
          ) : null}
        </div>
      </ModalBody>
    </Modal>
  );
};
