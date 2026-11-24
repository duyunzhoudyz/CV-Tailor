import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BYOK_PROTOCOL_METADATA,
  ByokClientError,
  ByokConfig,
  CanonicalByokProtocol,
  PROVIDER_PRESETS,
  ProviderPreset,
  VisionCapabilityResult,
  VisionOverrideMode,
  clearStoredApiKey,
  fetchAvailableByokModels,
  isLocalOrPrivateUrl,
  maskApiKey,
  normalizeByokProtocol,
  probeVisionCapability,
  testByokConnection,
} from '../byok/byokClient';
import { translateUi, useOptionalI18n } from '@/core/i18n';
import { ProviderLogo } from '../byok/providerLogos';
import {
  RiCheckboxCircleLine,
  RiDeleteBinLine,
  RiErrorWarningLine,
  RiEyeLine,
  RiEyeOffLine,
  RiInformationLine,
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

const PROTOCOL_ORDER: readonly CanonicalByokProtocol[] = [
  'openai-chat-completions',
  'openai-responses',
  'anthropic-messages',
  'ollama-chat',
  'gemini-generate-content',
];

const PROTOCOL_GUIDES: Record<
  CanonicalByokProtocol,
  {
    defaultBaseUrl: string;
    keyPlaceholder: string;
    hint: string;
    badge: string;
  }
> = {
  'openai-chat-completions': {
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    keyPlaceholder: 'sk-…',
    badge: '最通用',
    hint: '兼容 DeepSeek / 通义千问 / Kimi / 智谱 GLM / MiniMax / 硅基流动 / OpenAI 及标准 /v1 兼容网关，Base URL 填至 /v1 即可。',
  },
  'openai-responses': {
    defaultBaseUrl: 'https://api.openai.com/v1',
    keyPlaceholder: 'sk-…',
    badge: 'OpenAI 新版',
    hint: 'OpenAI 官方 Responses 协议（默认端点 https://api.openai.com/v1，自动拼接 /responses），支持 GPT-4.1 / o-series 多模态与结构化 JSON 输出。',
  },
  'anthropic-messages': {
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    keyPlaceholder: 'sk-ant-…',
    badge: 'Claude 原生',
    hint: 'Anthropic 官方 Messages 协议（默认端点 https://api.anthropic.com/v1，请求自动携带 x-api-key 与 anthropic-version: 2023-06-01），支持浏览器直连或兼容网关。',
  },
  'ollama-chat': {
    defaultBaseUrl: 'http://localhost:11434',
    keyPlaceholder: '本地免密可留空',
    badge: '本地离线',
    hint: '本地 Ollama 原生 /api/chat 接口（默认 http://localhost:11434，免 API Key，零云端出站）。首次浏览器直连请配置环境变量 OLLAMA_ORIGINS=*（或指定本站来源）后重启 Ollama。',
  },
  'gemini-generate-content': {
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    keyPlaceholder: '填入 Gemini API Key…',
    badge: 'Gemini 原生',
    hint: 'Google Gemini 原生协议（默认端点 https://generativelanguage.googleapis.com/v1beta，请求落至 /models/{model}:generateContent，使用 x-goog-api-key 鉴权）。',
  },
};

const PRESET_GROUPS: ReadonlyArray<{
  key: ProviderPreset['vendorGroup'];
  label: string;
  description: string;
}> = [
  { key: 'domestic', label: '国内主力', description: '低延迟直连' },
  { key: 'gateway', label: '国际原生与兼容网关', description: 'OpenAI / Claude / Gemini / 自定义网关' },
  { key: 'local', label: '本地 Ollama', description: '离线私有化推理' },
];

function normalizeDraft(config: ByokConfig): ByokConfig {
  const matchedPreset = PROVIDER_PRESETS.find((p) => p.id === config.presetId);
  return {
    ...config,
    protocol: normalizeByokProtocol(config.protocol, matchedPreset?.protocol ?? 'openai-chat-completions'),
    visionOverride: config.visionOverride ?? 'auto',
  };
}

function resolveEndpointTargetKey(
  rawBaseUrl: string,
  rawProtocol: ByokConfig['protocol']
): string {
  const protocol = normalizeByokProtocol(rawProtocol);
  const candidate =
    rawBaseUrl.trim() ||
    (protocol === 'gemini-generate-content' ? PROTOCOL_GUIDES[protocol].defaultBaseUrl : '');
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return `invalid::${candidate.toLowerCase()}`;
    }
    let normalizedPath = parsed.pathname.replace(/\/+$/, '');
    if (protocol === 'ollama-chat') {
      normalizedPath = normalizedPath.replace(/\/v1$/i, '');
    } else if (protocol === 'gemini-generate-content') {
      normalizedPath = normalizedPath.replace(/\/v1beta$/i, '');
    }
    return `${parsed.origin.toLowerCase()}${normalizedPath.toLowerCase()}`;
  } catch {
    return `invalid::${candidate.toLowerCase()}`;
  }
}

function createAbortableFetch(signal: AbortSignal): typeof fetch {
  return (input, init) => {
    const mergedSignal =
      init?.signal && typeof AbortSignal.any === 'function'
        ? AbortSignal.any([init.signal, signal])
        : init?.signal ?? signal;
    return fetch(input, { ...init, signal: mergedSignal });
  };
}

export const ByokSettingsModal: React.FC<ByokSettingsModalProps> = ({
  isOpen,
  config,
  onSave,
  onClose,
}) => {
  const i18n = useOptionalI18n();
  const t = useCallback(
    (key: string) => (i18n ? i18n.t(key) : translateUi('zh-CN', key)),
    [i18n]
  );

  const [draft, setDraft] = useState<ByokConfig>(() => normalizeDraft(config));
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

  const draftRef = useRef(draft);
  draftRef.current = draft;

  // In-memory per-endpoint draft key vault (never persisted across modal close; prevents cross-endpoint key leakage)
  const keyVaultRef = useRef<Map<string, string>>(new Map());
  const requestEpochRef = useRef(0);
  const manualFetchSeqRef = useRef(0);
  const connectivitySeqRef = useRef(0);
  const autoFetchControllerRef = useRef<AbortController | null>(null);
  const manualFetchControllerRef = useRef<AbortController | null>(null);
  const connectivityControllerRef = useRef<AbortController | null>(null);

  const abortAllPendingRequests = useCallback(() => {
    requestEpochRef.current += 1;
    autoFetchControllerRef.current?.abort();
    autoFetchControllerRef.current = null;
    manualFetchControllerRef.current?.abort();
    manualFetchControllerRef.current = null;
    connectivityControllerRef.current?.abort();
    connectivityControllerRef.current = null;
    setFetchingModels(false);
    setTesting(false);
  }, []);

  useEffect(() => {
    if (isOpen) {
      abortAllPendingRequests();
      const normalized = normalizeDraft(config);
      const vault = new Map<string, string>();
      const initialTargetKey = resolveEndpointTargetKey(normalized.baseUrl, normalized.protocol);
      if (!initialTargetKey.startsWith('invalid::') && normalized.apiKey) {
        vault.set(initialTargetKey, normalized.apiKey);
      }
      keyVaultRef.current = vault;
      draftRef.current = normalized;
      setDraft(normalized);
      setShowKey(false);
      setFetchedModels([]);
      setProbeResult({ status: 'idle', message: '' });
      setVisionProbe(null);
      return;
    }
    abortAllPendingRequests();
    keyVaultRef.current.clear();
  }, [isOpen, config, abortAllPendingRequests]);

  useEffect(() => {
    return () => {
      abortAllPendingRequests();
      keyVaultRef.current.clear();
    };
  }, [abortAllPendingRequests]);

  const activePreset = useMemo(
    () => PROVIDER_PRESETS.find((p) => p.id === draft.presetId) || PROVIDER_PRESETS[0],
    [draft.presetId]
  );

  const canonicalProtocol = normalizeByokProtocol(draft.protocol, activePreset.protocol);
  const activeProtocolMeta = BYOK_PROTOCOL_METADATA[canonicalProtocol];
  const activeProtocolGuide = PROTOCOL_GUIDES[canonicalProtocol];

  const groupedPresets = useMemo(
    () =>
      PRESET_GROUPS.map((group) => ({
        ...group,
        presets: PROVIDER_PRESETS.filter((preset) => preset.vendorGroup === group.key),
      })),
    []
  );

  const handleFetchModels = useCallback(
    async (targetConfig: Pick<ByokConfig, 'protocol' | 'baseUrl' | 'apiKey'>) => {
      manualFetchControllerRef.current?.abort();
      const controller = new AbortController();
      manualFetchControllerRef.current = controller;
      const myEpoch = requestEpochRef.current;
      const mySeq = ++manualFetchSeqRef.current;
      const targetProtocol = normalizeByokProtocol(targetConfig.protocol);
      const targetKey = resolveEndpointTargetKey(targetConfig.baseUrl, targetProtocol);

      setFetchingModels(true);
      setProbeResult({ status: 'idle', message: '' });
      try {
        const list = await fetchAvailableByokModels(
          {
            ...targetConfig,
            protocol: targetProtocol,
          },
          fetch,
          controller.signal
        );
        const currentKey = resolveEndpointTargetKey(
          draftRef.current.baseUrl,
          draftRef.current.protocol
        );
        if (
          controller.signal.aborted ||
          myEpoch !== requestEpochRef.current ||
          mySeq !== manualFetchSeqRef.current ||
          currentKey !== targetKey
        ) {
          return;
        }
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
        if (
          controller.signal.aborted ||
          myEpoch !== requestEpochRef.current ||
          mySeq !== manualFetchSeqRef.current
        ) {
          return;
        }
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
        if (manualFetchControllerRef.current === controller) {
          manualFetchControllerRef.current = null;
          setFetchingModels(false);
        }
      }
    },
    []
  );

  // Auto-fetch available models shortly after user finishes entering a valid Base URL + API Key (or local Ollama)
  useEffect(() => {
    if (!isOpen) return;
    const base = draft.baseUrl.trim();
    const key = draft.apiKey.trim();
    const protocol = normalizeByokProtocol(draft.protocol);
    const canAutoFetch =
      /^https?:\/\/.+/.test(base) &&
      (key.length >= 12 || protocol === 'ollama-chat' || isLocalOrPrivateUrl(base));
    if (!canAutoFetch) return;
    const myEpoch = requestEpochRef.current;
    const myTargetKey = resolveEndpointTargetKey(base, protocol);
    const controller = new AbortController();
    autoFetchControllerRef.current = controller;
    const timer = setTimeout(() => {
      void fetchAvailableByokModels(
        {
          protocol,
          baseUrl: base,
          apiKey: key,
        },
        fetch,
        controller.signal
      )
        .then((list) => {
          const currentKey = resolveEndpointTargetKey(
            draftRef.current.baseUrl,
            draftRef.current.protocol
          );
          if (
            !controller.signal.aborted &&
            myEpoch === requestEpochRef.current &&
            currentKey === myTargetKey &&
            list.length > 0
          ) {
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
      if (autoFetchControllerRef.current === controller) {
        autoFetchControllerRef.current = null;
      }
    };
  }, [isOpen, draft.protocol, draft.baseUrl, draft.apiKey]);

  const handlePresetChange = (presetId: string) => {
    const preset = PROVIDER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    abortAllPendingRequests();
    const prev = draftRef.current;
    const prevTargetKey = resolveEndpointTargetKey(prev.baseUrl, prev.protocol);
    if (!prevTargetKey.startsWith('invalid::')) {
      keyVaultRef.current.set(prevTargetKey, prev.apiKey);
    }
    const nextProtocol = normalizeByokProtocol(preset.protocol);
    const nextTargetKey = resolveEndpointTargetKey(preset.baseUrl, nextProtocol);
    const nextApiKey =
      nextTargetKey === prevTargetKey
        ? prev.apiKey
        : keyVaultRef.current.get(nextTargetKey) ?? '';

    const nextDraft: ByokConfig = {
      ...prev,
      presetId: preset.id,
      protocol: nextProtocol,
      baseUrl: preset.baseUrl,
      apiKey: nextApiKey,
      model: preset.defaultModel,
    };
    draftRef.current = nextDraft;
    setDraft(nextDraft);
    setFetchedModels([]);
    setProbeResult({ status: 'idle', message: '' });
    setVisionProbe(null);
  };

  const handleProtocolChange = (rawProtocol: string) => {
    const nextProtocol = normalizeByokProtocol(rawProtocol);
    abortAllPendingRequests();
    const prev = draftRef.current;
    const prevTargetKey = resolveEndpointTargetKey(prev.baseUrl, prev.protocol);
    if (!prevTargetKey.startsWith('invalid::')) {
      keyVaultRef.current.set(prevTargetKey, prev.apiKey);
    }
    const prevBase = prev.baseUrl.trim();
    const matchesAnotherPresetDefault = PROVIDER_PRESETS.some(
      (preset) => preset.baseUrl === prevBase && preset.protocol !== nextProtocol
    );
    const nextBaseUrl =
      !prevBase || matchesAnotherPresetDefault
        ? PROTOCOL_GUIDES[nextProtocol].defaultBaseUrl
        : prev.baseUrl;
    const nextTargetKey = resolveEndpointTargetKey(nextBaseUrl, nextProtocol);
    const nextApiKey =
      nextTargetKey === prevTargetKey
        ? prev.apiKey
        : keyVaultRef.current.get(nextTargetKey) ?? '';

    const nextDraft: ByokConfig = {
      ...prev,
      protocol: nextProtocol,
      baseUrl: nextBaseUrl,
      apiKey: nextApiKey,
    };
    draftRef.current = nextDraft;
    setDraft(nextDraft);
    setFetchedModels([]);
    setProbeResult({ status: 'idle', message: '' });
    setVisionProbe(null);
  };

  const handleBaseUrlChange = (nextBaseUrl: string) => {
    const prev = draftRef.current;
    const prevTargetKey = resolveEndpointTargetKey(prev.baseUrl, prev.protocol);
    const nextTargetKey = resolveEndpointTargetKey(nextBaseUrl, prev.protocol);
    if (nextTargetKey !== prevTargetKey) {
      abortAllPendingRequests();
      if (!prevTargetKey.startsWith('invalid::')) {
        keyVaultRef.current.set(prevTargetKey, prev.apiKey);
      }
      const nextApiKey = !nextTargetKey.startsWith('invalid::')
        ? keyVaultRef.current.get(nextTargetKey) ?? ''
        : '';
      const nextDraft: ByokConfig = {
        ...prev,
        baseUrl: nextBaseUrl,
        apiKey: nextApiKey,
      };
      draftRef.current = nextDraft;
      setDraft(nextDraft);
      setFetchedModels([]);
      setProbeResult({ status: 'idle', message: '' });
      setVisionProbe(null);
      return;
    }
    const nextDraft: ByokConfig = { ...prev, baseUrl: nextBaseUrl };
    draftRef.current = nextDraft;
    setDraft(nextDraft);
  };

  const handleApiKeyChange = (nextKey: string) => {
    abortAllPendingRequests();
    const prev = draftRef.current;
    const targetKey = resolveEndpointTargetKey(prev.baseUrl, prev.protocol);
    if (!targetKey.startsWith('invalid::')) {
      keyVaultRef.current.set(targetKey, nextKey);
    }
    const nextDraft: ByokConfig = { ...prev, apiKey: nextKey };
    draftRef.current = nextDraft;
    setDraft(nextDraft);
  };

  const handleTestConnectivity = async () => {
    connectivityControllerRef.current?.abort();
    const controller = new AbortController();
    connectivityControllerRef.current = controller;
    const myEpoch = requestEpochRef.current;
    const mySeq = ++connectivitySeqRef.current;

    const currentDraft = draftRef.current;
    const targetProtocol = normalizeByokProtocol(currentDraft.protocol, activePreset.protocol);
    const normalizedConfig: ByokConfig = {
      ...currentDraft,
      protocol: targetProtocol,
    };
    const targetKey = resolveEndpointTargetKey(normalizedConfig.baseUrl, targetProtocol);
    const abortableFetch = createAbortableFetch(controller.signal);

    setTesting(true);
    setProbeResult({ status: 'idle', message: '' });
    setVisionProbe(null);

    const isStale = () =>
      controller.signal.aborted ||
      myEpoch !== requestEpochRef.current ||
      mySeq !== connectivitySeqRef.current ||
      resolveEndpointTargetKey(draftRef.current.baseUrl, draftRef.current.protocol) !== targetKey;

    try {
      const res = await testByokConnection(normalizedConfig, abortableFetch);
      if (isStale()) return;

      if (!res.ok) {
        setProbeResult({
          status: 'error',
          message: `连接测试未通过${res.modelEcho ? ` · ${res.modelEcho}` : ''}`,
          fixHint: '上游返回空内容或异常响应，请检查 API Key、模型 ID 与协议配置。',
        });
        return;
      }

      setProbeResult({
        status: 'success',
        message: `连通正常 · ${res.modelEcho} · ${res.latencyMs}ms`,
      });
      try {
        const vision = await probeVisionCapability(normalizedConfig, abortableFetch, {
          bypassCache: true,
          signal: controller.signal,
        });
        if (!isStale()) {
          setVisionProbe(vision);
        }
      } catch {
        // Vision probe failure must not mask a successful connectivity test
      }
    } catch (err) {
      if (isStale()) return;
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
      if (connectivityControllerRef.current === controller) {
        connectivityControllerRef.current = null;
        setTesting(false);
      }
    }
  };

  const handleClearKey = () => {
    abortAllPendingRequests();
    clearStoredApiKey();
    const targetKey = resolveEndpointTargetKey(draftRef.current.baseUrl, draftRef.current.protocol);
    keyVaultRef.current.delete(targetKey);
    const updated: ByokConfig = { ...draftRef.current, protocol: canonicalProtocol, apiKey: '' };
    draftRef.current = updated;
    setDraft(updated);
    onSave(updated);
    setFetchedModels([]);
    setProbeResult({ status: 'idle', message: '已清除密钥' });
    setVisionProbe(null);
  };

  const handleSave = () => {
    const cleanUrl =
      draft.baseUrl.trim() ||
      (canonicalProtocol === 'gemini-generate-content' ? activeProtocolGuide.defaultBaseUrl : '');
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
        fixHint: `请填写完整的 http:// 或 https:// 端点地址（例如 ${activeProtocolGuide.defaultBaseUrl}）。`,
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
    onSave({
      ...draft,
      protocol: canonicalProtocol,
      baseUrl: cleanUrl,
      model: cleanModel,
    });
    onClose();
  };

  const modelChoices = useMemo(() => {
    const protocolPresetSuggestions = PROVIDER_PRESETS.filter(
      (preset) => preset.protocol === canonicalProtocol
    ).flatMap((preset) => preset.modelSuggestions);
    return Array.from(
      new Set([...fetchedModels, ...activePreset.modelSuggestions, ...protocolPresetSuggestions])
    );
  }, [fetchedModels, activePreset.modelSuggestions, canonicalProtocol]);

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
        title={t('byok.modal.title')}
        description={t('byok.modal.description')}
        closeLabel={t('byok.modal.closeLabel')}
      />

      <ModalBody className="space-y-4">
        {/* Grouped Vendor Preset Panel */}
        <div className="space-y-2.5 rounded-2xl border border-separator-border bg-background-secondary-default/60 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label>一键厂商预设</Label>
            <span className="text-caption-1-regular text-text-tertiary">
              {activePreset.docsHint}
            </span>
          </div>
          <div className="space-y-2.5">
            {groupedPresets.map((group) => (
              <div key={group.key} className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-caption-1-semibold text-text-secondary">
                    {group.label}
                  </span>
                  <span className="text-caption-2-regular text-text-tertiary">
                    · {group.description}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {group.presets.map((preset) => {
                    const selected = draft.presetId === preset.id;
                    return (
                      <Button
                        key={preset.id}
                        variant={selected ? 'primary' : 'secondary'}
                        size="xs"
                        aria-pressed={selected}
                        onClick={() => handlePresetChange(preset.id)}
                        className="h-7 rounded-lg px-2"
                        contentClassName="inline-flex items-center gap-1.5 px-0"
                      >
                        <ProviderLogo providerId={preset.id} className="size-3.5 shrink-0" />
                        <span>{preset.name}</span>
                      </Button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Standard 5-Protocol Selector + Metadata Guidance */}
        <div className="space-y-2">
          <Select
            label="接入协议"
            selectedKey={canonicalProtocol}
            onSelectionChange={(k) => handleProtocolChange(String(k))}
            renderValue={() => (
              <span className="flex min-w-0 items-center gap-2 truncate">
                <span className="truncate font-medium">{activeProtocolMeta.name}</span>
                <span className="hidden truncate font-mono text-caption-1-regular text-text-tertiary sm:inline">
                  {activeProtocolMeta.endpoint}
                </span>
              </span>
            )}
          >
            {PROTOCOL_ORDER.map((protocolId) => {
              const meta = BYOK_PROTOCOL_METADATA[protocolId];
              return (
                <SelectItem
                  key={protocolId}
                  id={protocolId}
                  textValue={`${meta.name} ${meta.endpoint} ${meta.auth}`}
                >
                  <div className="flex min-w-0 flex-col gap-0.5 py-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-body-2-medium text-text-primary">
                        {meta.name}
                      </span>
                      <span className="shrink-0 font-mono text-caption-2-medium text-text-tertiary">
                        {meta.endpoint}
                      </span>
                    </div>
                    <span className="truncate font-mono text-caption-2-regular text-text-tertiary">
                      {meta.auth}
                    </span>
                  </div>
                </SelectItem>
              );
            })}
          </Select>

          <div
            data-protocol-info={canonicalProtocol}
            className="rounded-xl border border-separator-border bg-background-secondary-default/70 p-2.5"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <RiInformationLine className="size-4 shrink-0 text-accent-600" aria-hidden />
              <Chip color="blue" variant="caption">
                {activeProtocolGuide.badge}
              </Chip>
              <span className="inline-flex items-center gap-1 rounded-md bg-background-primary-default px-1.5 py-0.5 font-mono text-caption-2-medium text-text-primary">
                <span>端点：</span>
                <span>{activeProtocolMeta.endpoint}</span>
              </span>
              <span className="inline-flex items-center gap-1 rounded-md bg-background-primary-default px-1.5 py-0.5 font-mono text-caption-2-medium text-text-secondary">
                <span>鉴权：</span>
                <span>{activeProtocolMeta.auth}</span>
              </span>
            </div>
            <p className="mt-1.5 text-caption-1-regular text-text-secondary">
              {activeProtocolGuide.hint}
            </p>
          </div>
        </div>

        <Input
          label="API Base URL"
          type="url"
          isRequired
          value={draft.baseUrl}
          onChange={handleBaseUrlChange}
          placeholder={activeProtocolGuide.defaultBaseUrl}
          inputClassName="font-mono text-body-2-regular"
        />

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Label>API Key</Label>
              <Chip
                color={
                  draft.apiKey
                    ? 'lime'
                    : canonicalProtocol === 'ollama-chat'
                      ? 'blue'
                      : 'neutral'
                }
                variant="caption"
              >
                {draft.apiKey
                  ? maskApiKey(draft.apiKey)
                  : canonicalProtocol === 'ollama-chat'
                    ? '本地免鉴权'
                    : maskApiKey(draft.apiKey)}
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
            onChange={handleApiKeyChange}
            placeholder={
              canonicalProtocol === activePreset.protocol
                ? activePreset.keyPlaceholder
                : activeProtocolGuide.keyPlaceholder
            }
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
                protocol: canonicalProtocol,
                baseUrl: draft.baseUrl,
                apiKey: draft.apiKey,
              })
            }
          >
            {fetchingModels ? t('byok.modal.fetchingModels') : t('byok.modal.fetchModels')}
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
          {testing ? t('byok.modal.testing') : t('byok.modal.testConnectivity')}
        </Button>

        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" onClick={handleSave}>
            {t('common.save')}
          </Button>
        </div>
      </ModalFooter>
    </Modal>
  );
};
