import React, { useCallback, useEffect, useState } from 'react';
import {
  ByokClientError,
  ByokConfig,
  PROVIDER_PRESETS,
  ProviderProtocol,
  VisionCapabilityResult,
  VisionOverrideMode,
  clearStoredApiKey,
  fetchAvailableByokModels,
  maskApiKey,
  probeVisionCapability,
  testByokConnection,
} from '../byok/byokClient';
import { ProviderLogo } from '../byok/providerLogos';
import {
  RiCheckboxCircleLine,
  RiDeleteBinLine,
  RiErrorWarningLine,
  RiEyeLine,
  RiEyeOffLine,
  RiKey2Line,
  RiLoader4Line,
  RiRefreshLine,
} from '@remixicon/react';
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/base/modal/modal';
import { Select, SelectItem } from '@/components/base/select/select';
import { ComboBox, ComboBoxItem } from '@/components/base/combobox/combobox';
import { Input } from '@/components/base/input/input';
import { RadioGroup } from '@/components/base/radio/radio';
import { RadioCard } from '@/components/base/radio/radio-card';
import { Button } from '@/components/base/buttons/button';
import { IconButton } from '@/components/base/buttons/icon-button';
import { Chip } from '@/components/base/badges/chip';
import { Label } from '@/components/base/input/label';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import { cx } from '@/utils/cx';

interface ByokSettingsModalProps {
  isOpen: boolean;
  config: ByokConfig;
  onSave: (next: ByokConfig) => void;
  onClose: () => void;
}

export const ByokSettingsModal: React.FC<ByokSettingsModalProps> = ({
  isOpen,
  config,
  onSave,
  onClose,
}) => {
  const [draft, setDraft] = useState<ByokConfig>(config);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [probeResult, setProbeResult] = useState<{
    status: 'idle' | 'success' | 'error';
    message: string;
    fixHint?: string;
  }>({ status: 'idle', message: '' });
  const [visionProbe, setVisionProbe] = useState<VisionCapabilityResult | null>(null);

  useEffect(() => {
    if (isOpen) {
      setDraft({ ...config, visionOverride: config.visionOverride ?? 'auto' });
      setShowKey(false);
      setFetchedModels([]);
      setProbeResult({ status: 'idle', message: '' });
      setVisionProbe(null);
    }
  }, [isOpen, config]);

  const activePreset = PROVIDER_PRESETS.find((p) => p.id === draft.presetId) || PROVIDER_PRESETS[0];

  const handleFetchModels = useCallback(
    async (targetConfig: Pick<ByokConfig, 'protocol' | 'baseUrl' | 'apiKey'>) => {
      setFetchingModels(true);
      setProbeResult({ status: 'idle', message: '' });
      try {
        const list = await fetchAvailableByokModels(targetConfig);
        setFetchedModels(list);
        setDraft((prev) => ({
          ...prev,
          model: list.includes(prev.model) ? prev.model : list[0] || prev.model,
        }));
        setProbeResult({
          status: 'success',
          message: `已拉取 ${list.length} 个可用模型`,
        });
      } catch (err) {
        if (err instanceof ByokClientError) {
          setProbeResult({
            status: 'error',
            message: err.message,
            fixHint: err.actionableFix,
          });
        } else {
          setProbeResult({
            status: 'error',
            message: err instanceof Error ? err.message : '拉取模型列表失败',
          });
        }
      } finally {
        setFetchingModels(false);
      }
    },
    []
  );

  // Auto-fetch available models shortly after user finishes entering a valid Base URL + API Key (or Ollama localhost)
  useEffect(() => {
    if (!isOpen) return;
    const base = draft.baseUrl.trim();
    const key = draft.apiKey.trim();
    const canAutoFetch =
      /^https?:\/\/.+/.test(base) &&
      (key.length >= 12 || draft.protocol === 'ollama' || /localhost|127\.0\.0\.1/.test(base));
    if (!canAutoFetch) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void fetchAvailableByokModels(
        {
          protocol: draft.protocol,
          baseUrl: base,
          apiKey: key,
        },
        fetch,
        controller.signal
      )
        .then((list) => {
          if (!controller.signal.aborted && list.length > 0) {
            setFetchedModels(list);
          }
        })
        .catch(() => {
          // Silent on background auto-probe; manual button surfaces detailed error
        });
    }, 650);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, draft.protocol, draft.baseUrl, draft.apiKey]);

  const handlePresetChange = (presetId: string) => {
    const preset = PROVIDER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setDraft((prev) => ({
      ...prev,
      presetId: preset.id,
      protocol: preset.protocol,
      baseUrl: preset.baseUrl,
      model: preset.defaultModel,
    }));
    setFetchedModels([]);
    setProbeResult({ status: 'idle', message: '' });
    setVisionProbe(null);
  };

  const handleTestConnectivity = async () => {
    setTesting(true);
    setProbeResult({ status: 'idle', message: '' });
    setVisionProbe(null);
    try {
      const res = await testByokConnection(draft);
      setProbeResult({
        status: 'success',
        message: `连通正常 · ${res.modelEcho} · ${res.latencyMs}ms`,
      });
      try {
        const vision = await probeVisionCapability(draft, fetch, { bypassCache: true });
        setVisionProbe(vision);
      } catch {
        // Vision probe failure must not mask a successful connectivity test
      }
    } catch (err) {
      if (err instanceof ByokClientError) {
        setProbeResult({
          status: 'error',
          message: err.message,
          fixHint: err.actionableFix,
        });
      } else {
        setProbeResult({
          status: 'error',
          message: err instanceof Error ? err.message : '连接测试失败',
        });
      }
    } finally {
      setTesting(false);
    }
  };

  const handleClearKey = () => {
    clearStoredApiKey();
    const updated = { ...draft, apiKey: '' };
    setDraft(updated);
    onSave(updated);
    setFetchedModels([]);
    setProbeResult({ status: 'idle', message: '已清除密钥' });
  };

  const handleSave = () => {
    const cleanUrl = draft.baseUrl.trim();
    const cleanModel = draft.model.trim();
    try {
      const parsed = new URL(cleanUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('bad protocol');
      }
    } catch {
      setProbeResult({
        status: 'error',
        message: 'API Base URL 格式无效',
        fixHint: '请填写完整的 http:// 或 https:// 端点地址（例如 https://api.deepseek.com/v1）。',
      });
      return;
    }
    if (!cleanModel) {
      setProbeResult({
        status: 'error',
        message: '请选择或输入模型名称（Model ID）',
      });
      return;
    }
    onSave({ ...draft, baseUrl: cleanUrl, model: cleanModel });
    onClose();
  };

  const modelChoices = Array.from(
    new Set([...fetchedModels, ...activePreset.modelSuggestions])
  );

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      size="lg"
    >
      <ModalHeader
        icon={RiKey2Line}
        title="AI 模型配置"
        description="密钥仅存本机直连模型，填完后自动拉取可用模型"
        closeLabel="关闭模型配置"
      />

      <ModalBody className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            label="模型厂商"
            selectedKey={draft.presetId}
            onSelectionChange={(k) => handlePresetChange(String(k))}
            renderValue={() => (
              <span className="flex items-center gap-2 truncate">
                <ProviderLogo providerId={activePreset.id} className="size-4 shrink-0" />
                <span className="truncate">{activePreset.name}</span>
              </span>
            )}
          >
            {PROVIDER_PRESETS.map((preset) => (
              <SelectItem key={preset.id} id={preset.id} textValue={preset.name}>
                <span className="flex items-center gap-2">
                  <ProviderLogo providerId={preset.id} className="size-4 shrink-0" />
                  <span className="truncate">{preset.name}</span>
                </span>
              </SelectItem>
            ))}
          </Select>

          <Select
            label="接入协议"
            selectedKey={draft.protocol}
            onSelectionChange={(k) =>
              setDraft((prev) => ({ ...prev, protocol: String(k) as ProviderProtocol }))
            }
          >
            <SelectItem id="openai-compatible">OpenAI 兼容网关</SelectItem>
            <SelectItem id="ollama">Ollama 本地模型</SelectItem>
          </Select>
        </div>

        <Input
          label="API Base URL"
          type="url"
          isRequired
          value={draft.baseUrl}
          onChange={(val) => setDraft((prev) => ({ ...prev, baseUrl: val }))}
          placeholder="https://api.deepseek.com/v1"
          inputClassName="font-mono text-body-2-regular"
        />

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Label>API Key</Label>
              <Chip color={draft.apiKey ? 'lime' : 'neutral'} variant="caption">
                {maskApiKey(draft.apiKey)}
              </Chip>
            </div>
            <div className="flex items-center gap-1">
              <IconButton
                size="small"
                icon={showKey ? RiEyeOffLine : RiEyeLine}
                aria-label={showKey ? '隐藏密钥' : '显示密钥'}
                onClick={() => setShowKey((s) => !s)}
              />
              {draft.apiKey ? (
                <IconButton
                  size="small"
                  icon={RiDeleteBinLine}
                  aria-label="清除密钥"
                  onClick={handleClearKey}
                  className="text-text-error-primary"
                />
              ) : null}
            </div>
          </div>

          <Input
            aria-label="API Key"
            type={showKey ? 'text' : 'password'}
            autoComplete="off"
            spellCheck={false}
            value={draft.apiKey}
            onChange={(val) => setDraft((prev) => ({ ...prev, apiKey: val }))}
            placeholder={activePreset.keyPlaceholder}
            inputClassName="font-mono text-body-2-regular"
          />
        </div>

        {/* Model Selector + Live Fetch Button */}
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <ComboBox
              label={
                fetchedModels.length > 0
                  ? `模型（已拉取 ${fetchedModels.length} 个）`
                  : '模型'
              }
              allowsCustomValue
              inputValue={draft.model}
              onInputChange={(val) => setDraft((prev) => ({ ...prev, model: val }))}
              onSelectionChange={(k) => {
                if (k != null) {
                  setDraft((prev) => ({ ...prev, model: String(k) }));
                }
              }}
              placeholder="选择可用模型"
            >
              {modelChoices.map((m) => (
                <ComboBoxItem key={m} id={m} textValue={m}>
                  <span className="font-mono text-body-2-medium">{m}</span>
                </ComboBoxItem>
              ))}
            </ComboBox>
          </div>
          <Button
            variant="secondary"
            size="medium"
            disabled={fetchingModels}
            leadingIcon={fetchingModels ? RiLoader4Line : RiRefreshLine}
            onClick={() =>
              handleFetchModels({
                protocol: draft.protocol,
                baseUrl: draft.baseUrl,
                apiKey: draft.apiKey,
              })
            }
          >
            {fetchingModels ? '拉取中' : '拉取模型'}
          </Button>
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label>视觉多模态能力</Label>
            <SegmentedControl
              aria-label="视觉多模态能力覆盖模式"
              selectedKeys={new Set([draft.visionOverride ?? 'auto'])}
              onSelectionChange={(keys) => {
                const selected = Array.from(keys)[0];
                if (selected) {
                  setDraft((prev) => ({
                    ...prev,
                    visionOverride: String(selected) as VisionOverrideMode,
                  }));
                  setVisionProbe(null);
                }
              }}
            >
              <SegmentedControlItem id="auto">自动实测</SegmentedControlItem>
              <SegmentedControlItem id="supported">强制支持视觉</SegmentedControlItem>
              <SegmentedControlItem id="text-only">仅文本</SegmentedControlItem>
            </SegmentedControl>
          </div>
          <p className="text-caption-1-regular text-text-tertiary">
            {(draft.visionOverride ?? 'auto') === 'auto'
              ? '自动用极小图片探针实测当前模型并缓存 7 天，避免仅凭模型名误判。'
              : draft.visionOverride === 'supported'
                ? '强制启用视觉直读，导入图片/扫描件简历时跳过探测直接发送图像。'
                : '仅走纯文本协议，跳过多模态探测与图片直读以节省 Token。'}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label>密钥存储</Label>
          <RadioGroup
            aria-label="密钥存储策略"
            value={draft.persistenceMode}
            onChange={(val) =>
              setDraft((prev) => ({
                ...prev,
                persistenceMode: val as ByokConfig['persistenceMode'],
              }))
            }
            className="grid grid-cols-1 gap-2 sm:grid-cols-2"
          >
            <RadioCard
              value="session-only"
              title="仅当前会话（推荐）"
              description="关闭标签页自动销毁"
            />
            <RadioCard
              value="local-persistent"
              title="本机持久化"
              description="下次打开免重输"
            />
          </RadioGroup>
        </div>

        {probeResult.message ? (
          <div
            role={probeResult.status === 'error' ? 'alert' : 'status'}
            className={cx(
              'rounded-xl border p-3 text-body-2-regular',
              probeResult.status === 'success'
                ? 'border-status-lime-text/25 bg-status-lime-background text-status-lime-text'
                : probeResult.status === 'error'
                  ? 'border-status-rose-text/25 bg-status-rose-background text-status-rose-text'
                  : 'border-separator-border bg-background-secondary-default text-text-secondary'
            )}
          >
            <div className="flex items-center gap-1.5 font-medium">
              {probeResult.status === 'success' ? (
                <RiCheckboxCircleLine className="size-4 shrink-0" />
              ) : null}
              {probeResult.status === 'error' ? (
                <RiErrorWarningLine className="size-4 shrink-0" />
              ) : null}
              <span>{probeResult.message}</span>
            </div>
            {probeResult.fixHint ? (
              <p className="mt-1 text-caption-1-regular text-text-secondary">
                {probeResult.fixHint}
              </p>
            ) : null}
            {visionProbe ? (
              <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-separator-border/60 pt-2">
                <Chip color={visionProbe.supported ? 'lime' : 'neutral'} variant="caption">
                  {visionProbe.supported ? '视觉多模态：支持' : '视觉多模态：仅文本'}
                </Chip>
                <span className="text-caption-1-regular text-text-secondary">
                  {visionProbe.reason}
                </span>
              </div>
            ) : null}
          </div>
        ) : null}
      </ModalBody>

      <ModalFooter className="sm:justify-between">
        <Button
          variant="secondary"
          disabled={testing}
          leadingIcon={testing ? RiLoader4Line : undefined}
          onClick={handleTestConnectivity}
        >
          {testing ? '测试中…' : '测试连通'}
        </Button>

        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" onClick={handleSave}>
            保存
          </Button>
        </div>
      </ModalFooter>
    </Modal>
  );
};
