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
  buildByokTargetIdentity,
  clearStoredApiKey,
  fetchAvailableByokModels,
  isLocalOrPrivateUrl,
  isOfficialDeepSeekEndpoint,
  maskApiKey,
  normalizeByokProtocol,
  probeVisionCapability,
  resolveDeepSeekModel,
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
import { Checkbox } from '@/components/base/checkbox/checkbox';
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

const PROTOCOL_DEFAULT_BASE_URLS: Record<
  CanonicalByokProtocol,
  {
    defaultBaseUrl: string;
    keyPlaceholder: string;
  }
> = {
  'openai-chat-completions': {
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    keyPlaceholder: 'sk-…',
  },
  'openai-responses': {
    defaultBaseUrl: 'https://api.openai.com/v1',
    keyPlaceholder: 'sk-…',
  },
  'anthropic-messages': {
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    keyPlaceholder: 'sk-ant-…',
  },
  'ollama-chat': {
    defaultBaseUrl: 'http://localhost:11434',
    keyPlaceholder: '本地免密可留空',
  },
  'gemini-generate-content': {
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    keyPlaceholder: '填入 Gemini API Key…',
  },
};

const PRESET_NAMES_EN: Record<string, string> = {
  deepseek: 'DeepSeek',
  qwen: 'Alibaba Cloud Qwen',
  moonshot: 'Moonshot AI · Kimi',
  zhipu: 'Zhipu GLM',
  minimax: 'MiniMax',
  siliconflow: 'SiliconFlow',
  openai: 'OpenAI · Chat Completions',
  'openai-responses': 'OpenAI · Responses API',
  anthropic: 'Anthropic · Claude',
  gemini: 'Google · Gemini',
  'openai-gateway': 'Custom OpenAI-Compatible Gateway',
  ollama: 'Local Ollama',
};

const PRESET_HINTS_EN: Record<string, string> = {
  deepseek: 'deepseek-flash accepts images. deepseek-v4-pro accepts text.',
  qwen: 'DashScope OpenAI-compatible endpoint for Qwen 3.5 / 3.7 models.',
  moonshot: 'Strong long-context JD extraction and bilingual editing.',
  zhipu: 'Zhipu Open Platform OpenAI-compatible API.',
  minimax: 'MiniMax M2.5 / M2.7 OpenAI-compatible API.',
  siliconflow: 'Direct low-latency model aggregation platform.',
  openai: 'Official OpenAI Chat Completions endpoint.',
  'openai-responses': 'Official OpenAI Responses API with vision and structured JSON.',
  anthropic: 'Official Anthropic Messages API.',
  gemini: 'Native Google Gemini API with vision and JSON output.',
  'openai-gateway': 'Enter your trusted OpenAI-compatible gateway URL and key.',
  ollama: 'Offline local inference (set OLLAMA_ORIGINS=* for direct browser calls).',
};

const PRESET_GROUPS: ReadonlyArray<ProviderPreset['vendorGroup']> = [
  'domestic',
  'gateway',
  'local',
];

function normalizeDraft(config: ByokConfig): ByokConfig {
  const matchedPreset = PROVIDER_PRESETS.find((p) => p.id === config.presetId);
  return {
    ...config,
    protocol: normalizeByokProtocol(
      config.protocol,
      matchedPreset?.protocol ?? 'openai-chat-completions'
    ),
    visionOverride: config.visionOverride ?? 'auto',
    allowCloudProxyFallback: Boolean(config.allowCloudProxyFallback),
  };
}

/**
 * Resolves the canonical target identity shared with `byokClient` (preserving path case).
 * Returns an empty string when the URL is missing or invalid.
 */
function resolveModalTargetIdentity(
  rawProtocol: ByokConfig['protocol'],
  rawBaseUrl: string
): string {
  const protocol = normalizeByokProtocol(rawProtocol);
  const candidate =
    rawBaseUrl.trim() ||
    (protocol === 'gemini-generate-content'
      ? PROTOCOL_DEFAULT_BASE_URLS[protocol].defaultBaseUrl
      : '');
  return buildByokTargetIdentity(protocol, candidate);
}

function presetModelReplacement(draft: ByokConfig, models: string[]): string | null | undefined {
  const preset = PROVIDER_PRESETS.find(({ id }) => id === draft.presetId);
  if (!preset || preset.id === 'openai-gateway' || preset.protocol !== normalizeByokProtocol(draft.protocol)) return;
  const matchesPreset = preset.id === 'deepseek' ? isOfficialDeepSeekEndpoint(draft.baseUrl) :
    resolveModalTargetIdentity(draft.protocol, draft.baseUrl) === buildByokTargetIdentity(preset.protocol, preset.baseUrl);
  const model = draft.model.trim();
  if (!matchesPreset || models.includes(model)) return;
  const isPresetDefault = model === preset.defaultModel || resolveDeepSeekModel(draft.baseUrl, model) !== model;
  if (!isPresetDefault) return;
  if (models.includes(preset.defaultModel)) return preset.defaultModel;
  // A missing Flash model must not silently downgrade the official preset to text-only.
  return preset.id === 'deepseek'
    ? models.find((id) => id.toLowerCase().includes('flash')) ?? null
    : models[0];
}

const ENGLISH_DIAGNOSTICS: Partial<Record<ByokClientError['code'], readonly [string, string]>> = {
  TIMEOUT: ['The request timed out.', 'Try again or shorten the input.'],
  CANCELLED: ['The request was cancelled.', 'Start a new request to continue.'],
  MODEL_INVALID: ['The model ID is invalid or unsupported.', 'Fetch the available models and check the model ID.'],
  OUTPUT_TRUNCATED: ['The model reached its output limit.', 'Try again or shorten the input.'],
  EMPTY_RESPONSE: ['The model returned no content.', 'Try again and check that the model supports this request.'],
  INVALID_JSON: ['The model returned invalid JSON.', 'Try again and check that the model supports JSON output.'],
  INCOMPLETE_RESPONSE: ['The model did not complete its response.', 'Try again and check the model status.'],
};

function englishVisionReason({ supported, source, httpStatus }: VisionCapabilityResult): string {
  if (source === 'provider-capability') return 'DeepSeek lists deepseek-v4-pro as a text-only model.';
  if (source === 'pending') return httpStatus === undefined
    ? 'The vision test could not finish. Try again.' : `The vision test returned HTTP ${httpStatus}. Try again.`;
  if (source === 'live-probe') return supported
    ? 'The model identified both images and returned unknown when no image was attached.'
    : 'The model did not pass the two-image test and the no-image check.';
  const key = source === 'cache' ? 'cached' : supported ? 'overrideVision' : 'overrideText';
  return translateUi('en-US', `byok.modal.visionReason.${key}`);
}

export const ByokSettingsModal: React.FC<ByokSettingsModalProps> = ({
  isOpen,
  config,
  onSave,
  onClose,
}) => {
  const i18n = useOptionalI18n();
  const uiLocale = i18n?.locale ?? 'zh-CN';
  const t = useCallback(
    (key: string, params?: Readonly<Record<string, string | number>>) =>
      i18n ? i18n.t(key, params) : translateUi('zh-CN', key, params),
    [i18n]
  );
  const describeDiagnosticError = useCallback((error: unknown, fallback: string) => {
    if (error instanceof ByokClientError) {
      if (uiLocale === 'zh-CN') return { message: error.message, fixHint: error.actionableFix };
      const english = ENGLISH_DIAGNOSTICS[error.code];
      return {
        message: english?.[0] ?? t(`byok.modal.error.${error.code}`),
        fixHint: error.details?.upstreamMessage || english?.[1] || t(`byok.modal.error.${error.code}.hint`),
      };
    }
    return { message: uiLocale === 'zh-CN' && error instanceof Error ? error.message : t(fallback) };
  }, [t, uiLocale]);

  const [draft, setDraft] = useState<ByokConfig>(() => normalizeDraft(config));
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [modelListNotice, setModelListNotice] = useState('');
  const [probeResult, setProbeResult] = useState<{
    status: 'idle' | 'success' | 'error';
    message: string;
    fixHint?: string;
  }>({ status: 'idle', message: '' });
  const [visionProbe, setVisionProbe] = useState<VisionCapabilityResult | null>(null);

  const draftRef = useRef(draft);
  draftRef.current = draft;

  // In-memory per-target draft vaults (never persisted across modal close; prevent cross-endpoint key or proxy consent leakage)
  const keyVaultRef = useRef<Map<string, string>>(new Map());
  const proxyFallbackVaultRef = useRef<Map<string, boolean>>(new Map());
  const requestEpochRef = useRef(0);
  const modelEditedRef = useRef(false);
  const diagnosticSeqRef = useRef(0);
  const autoFetchControllerRef = useRef<AbortController | null>(null);
  const manualFetchControllerRef = useRef<AbortController | null>(null);
  const connectivityControllerRef = useRef<AbortController | null>(null);

  const invalidateDiagnostics = useCallback(() => {
    diagnosticSeqRef.current += 1;
    connectivityControllerRef.current?.abort();
    connectivityControllerRef.current = null;
    setTesting(false);
    setProbeResult({ status: 'idle', message: '' });
    setVisionProbe(null);
  }, []);

  const abortAllPendingRequests = useCallback(() => {
    requestEpochRef.current += 1;
    invalidateDiagnostics();
    setModelListNotice('');
    autoFetchControllerRef.current?.abort();
    autoFetchControllerRef.current = null;
    manualFetchControllerRef.current?.abort();
    manualFetchControllerRef.current = null;
    setFetchingModels(false);
  }, [invalidateDiagnostics]);

  useEffect(() => {
    if (isOpen) {
      abortAllPendingRequests();
      const normalized = normalizeDraft(config);
      modelEditedRef.current = false;
      const vault = new Map<string, string>();
      const proxyVault = new Map<string, boolean>();
      const initialTargetIdentity = resolveModalTargetIdentity(
        normalized.protocol,
        normalized.baseUrl
      );
      if (initialTargetIdentity) {
        if (normalized.apiKey) {
          vault.set(initialTargetIdentity, normalized.apiKey);
        }
        if (normalized.allowCloudProxyFallback) {
          proxyVault.set(initialTargetIdentity, true);
        }
      }
      keyVaultRef.current = vault;
      proxyFallbackVaultRef.current = proxyVault;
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
    proxyFallbackVaultRef.current.clear();
  }, [isOpen, config, abortAllPendingRequests]);

  useEffect(() => {
    return () => {
      abortAllPendingRequests();
      keyVaultRef.current.clear();
      proxyFallbackVaultRef.current.clear();
    };
  }, [abortAllPendingRequests]);

  const activePreset = useMemo(
    () => PROVIDER_PRESETS.find((p) => p.id === draft.presetId) || PROVIDER_PRESETS[0],
    [draft.presetId]
  );

  const canonicalProtocol = normalizeByokProtocol(draft.protocol, activePreset.protocol);
  const activeProtocolMeta = BYOK_PROTOCOL_METADATA[canonicalProtocol];
  const activeProtocolDefaults = PROTOCOL_DEFAULT_BASE_URLS[canonicalProtocol];

  const trimmedBaseUrl = draft.baseUrl.trim();
  const currentTargetIdentity = resolveModalTargetIdentity(canonicalProtocol, trimmedBaseUrl);
  const showCloudProxyConsent = Boolean(currentTargetIdentity) && !isLocalOrPrivateUrl(trimmedBaseUrl);

  const groupedPresets = useMemo(
    () =>
      PRESET_GROUPS.map((groupKey) => ({
        key: groupKey,
        label: t(`byok.modal.group.${groupKey}.label`),
        description: t(`byok.modal.group.${groupKey}.desc`),
        presets: PROVIDER_PRESETS.filter((preset) => preset.vendorGroup === groupKey),
      })),
    [t]
  );

  const updateDraftModel = useCallback(
    (nextModel: string) => {
      const prev = draftRef.current;
      if (nextModel === prev.model) return;
      modelEditedRef.current = true;
      invalidateDiagnostics();
      setModelListNotice('');
      const nextDraft: ByokConfig = { ...prev, model: nextModel, deepSeekModelMigrated: undefined };
      draftRef.current = nextDraft;
      setDraft(nextDraft);
    },
    [invalidateDiagnostics]
  );

  const fetchModels = useCallback(async (snapshot: ByokConfig, controller: AbortController, automatic: boolean) => {
    const epoch = requestEpochRef.current;
    const target = resolveModalTargetIdentity(snapshot.protocol, snapshot.baseUrl);
    const apiKey = snapshot.apiKey.trim();
    const isCurrent = () => {
      const current = draftRef.current;
      return !controller.signal.aborted && epoch === requestEpochRef.current &&
        resolveModalTargetIdentity(current.protocol, current.baseUrl) === target &&
        current.apiKey.trim() === apiKey && current.presetId === snapshot.presetId &&
        current.allowCloudProxyFallback === snapshot.allowCloudProxyFallback;
    };
    if (!isCurrent()) return;
    if (!automatic) {
      setFetchingModels(true);
      setProbeResult({ status: 'idle', message: '' });
    }
    setModelListNotice('');
    try {
      const list = await fetchAvailableByokModels(snapshot, fetch, controller.signal);
      if (!isCurrent()) return;
      setFetchedModels(list);
      const current = draftRef.current;
      const replacement = !modelEditedRef.current && current.model === snapshot.model
        ? presetModelReplacement(current, list) : undefined;
      if (replacement) {
        invalidateDiagnostics();
        const nextDraft = { ...current, model: replacement, deepSeekModelMigrated: undefined };
        draftRef.current = nextDraft;
        setDraft(nextDraft);
        setModelListNotice(uiLocale === 'en-US'
          ? `The preset model was unavailable. Switched to ${replacement}.`
          : `原预设模型已不可用，已切换到 ${replacement}。`);
      } else if (replacement === null) {
        setModelListNotice(uiLocale === 'en-US'
          ? 'No DeepSeek Flash model was found. The current model was kept; select an available model manually.'
          : '未找到可用的 DeepSeek Flash 模型，已保留当前模型；请从列表手动选择。');
      }
      if (!automatic) {
        setProbeResult({ status: 'success', message: t('byok.modal.fetchedModelsCount', { count: list.length }) });
      }
    } catch (err) {
      if (!isCurrent()) return;
      if (automatic) {
        setModelListNotice(uiLocale === 'en-US'
          ? 'Automatic model listing failed. Select Fetch models to retry.'
          : '自动拉取模型失败，请点击「拉取模型」重试。');
      } else {
        setProbeResult({ status: 'error', ...describeDiagnosticError(err, 'byok.modal.fetchModelsFailed') });
      }
    } finally {
      if (manualFetchControllerRef.current === controller) {
        manualFetchControllerRef.current = null;
        setFetchingModels(false);
      }
    }
  }, [describeDiagnosticError, invalidateDiagnostics, t, uiLocale]);

  const handleFetchModels = () => {
    autoFetchControllerRef.current?.abort();
    manualFetchControllerRef.current?.abort();
    const controller = new AbortController();
    manualFetchControllerRef.current = controller;
    void fetchModels(draftRef.current, controller, false);
  };

  useEffect(() => {
    if (!isOpen) return;
    const snapshot = draftRef.current;
    const base = snapshot.baseUrl.trim();
    if (!resolveModalTargetIdentity(snapshot.protocol, base) ||
        !(snapshot.apiKey.trim().length >= 12 || normalizeByokProtocol(snapshot.protocol) === 'ollama-chat' || isLocalOrPrivateUrl(base))) return;
    const controller = new AbortController();
    autoFetchControllerRef.current = controller;
    const timer = setTimeout(() => { void fetchModels(snapshot, controller, true); }, 650);
    return () => {
      clearTimeout(timer);
      controller.abort();
      if (autoFetchControllerRef.current === controller) autoFetchControllerRef.current = null;
    };
  }, [isOpen, draft.protocol, draft.baseUrl, draft.apiKey, draft.presetId, draft.allowCloudProxyFallback, fetchModels]);

  const handlePresetChange = (presetId: string) => {
    const preset = PROVIDER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    modelEditedRef.current = false;
    abortAllPendingRequests();
    const prev = draftRef.current;
    const prevTargetIdentity = resolveModalTargetIdentity(prev.protocol, prev.baseUrl);
    if (prevTargetIdentity) {
      keyVaultRef.current.set(prevTargetIdentity, prev.apiKey);
      proxyFallbackVaultRef.current.set(prevTargetIdentity, Boolean(prev.allowCloudProxyFallback));
    }
    const nextProtocol = normalizeByokProtocol(preset.protocol);
    const nextTargetIdentity = resolveModalTargetIdentity(nextProtocol, preset.baseUrl);
    const sameTarget = Boolean(nextTargetIdentity) && nextTargetIdentity === prevTargetIdentity;
    const nextApiKey = sameTarget
      ? prev.apiKey
      : nextTargetIdentity
        ? keyVaultRef.current.get(nextTargetIdentity) ?? ''
        : '';
    const nextAllowProxy = sameTarget
      ? Boolean(prev.allowCloudProxyFallback)
      : nextTargetIdentity
        ? proxyFallbackVaultRef.current.get(nextTargetIdentity) ?? false
        : false;

    const nextDraft: ByokConfig = {
      ...prev,
      presetId: preset.id,
      protocol: nextProtocol,
      baseUrl: preset.baseUrl,
      apiKey: nextApiKey,
      model: preset.defaultModel,
      deepSeekModelMigrated: undefined,
      allowCloudProxyFallback: nextAllowProxy,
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
    const prevTargetIdentity = resolveModalTargetIdentity(prev.protocol, prev.baseUrl);
    if (prevTargetIdentity) {
      keyVaultRef.current.set(prevTargetIdentity, prev.apiKey);
      proxyFallbackVaultRef.current.set(prevTargetIdentity, Boolean(prev.allowCloudProxyFallback));
    }
    const prevBase = prev.baseUrl.trim();
    const matchesAnotherPresetDefault = PROVIDER_PRESETS.some(
      (preset) => preset.baseUrl === prevBase && preset.protocol !== nextProtocol
    );
    const nextBaseUrl =
      !prevBase || matchesAnotherPresetDefault
        ? PROTOCOL_DEFAULT_BASE_URLS[nextProtocol].defaultBaseUrl
        : prev.baseUrl;
    const nextTargetIdentity = resolveModalTargetIdentity(nextProtocol, nextBaseUrl);
    const sameTarget = Boolean(nextTargetIdentity) && nextTargetIdentity === prevTargetIdentity;
    const nextApiKey = sameTarget
      ? prev.apiKey
      : nextTargetIdentity
        ? keyVaultRef.current.get(nextTargetIdentity) ?? ''
        : '';
    const nextAllowProxy = sameTarget
      ? Boolean(prev.allowCloudProxyFallback)
      : nextTargetIdentity
        ? proxyFallbackVaultRef.current.get(nextTargetIdentity) ?? false
        : false;

    const nextDraft: ByokConfig = {
      ...prev,
      protocol: nextProtocol,
      baseUrl: nextBaseUrl,
      apiKey: nextApiKey,
      allowCloudProxyFallback: nextAllowProxy,
    };
    draftRef.current = nextDraft;
    setDraft(nextDraft);
    setFetchedModels([]);
    setProbeResult({ status: 'idle', message: '' });
    setVisionProbe(null);
  };

  const handleBaseUrlChange = (nextBaseUrl: string) => {
    const prev = draftRef.current;
    const prevTargetIdentity = resolveModalTargetIdentity(prev.protocol, prev.baseUrl);
    const nextTargetIdentity = resolveModalTargetIdentity(prev.protocol, nextBaseUrl);
    if (nextTargetIdentity !== prevTargetIdentity) {
      abortAllPendingRequests();
      if (prevTargetIdentity) {
        keyVaultRef.current.set(prevTargetIdentity, prev.apiKey);
        proxyFallbackVaultRef.current.set(
          prevTargetIdentity,
          Boolean(prev.allowCloudProxyFallback)
        );
      }
      const nextApiKey = nextTargetIdentity
        ? keyVaultRef.current.get(nextTargetIdentity) ?? ''
        : '';
      const nextAllowProxy = nextTargetIdentity
        ? proxyFallbackVaultRef.current.get(nextTargetIdentity) ?? false
        : false;
      const nextDraft: ByokConfig = {
        ...prev,
        baseUrl: nextBaseUrl,
        apiKey: nextApiKey,
        allowCloudProxyFallback: nextAllowProxy,
      };
      draftRef.current = nextDraft;
      setDraft(nextDraft);
      setFetchedModels([]);
      setProbeResult({ status: 'idle', message: '' });
      setVisionProbe(null);
      return;
    }
    const nextDraft: ByokConfig = {
      ...prev,
      baseUrl: nextBaseUrl,
      apiKey: nextTargetIdentity ? prev.apiKey : '',
      allowCloudProxyFallback: nextTargetIdentity ? Boolean(prev.allowCloudProxyFallback) : false,
    };
    draftRef.current = nextDraft;
    setDraft(nextDraft);
  };

  const handleApiKeyChange = (nextKey: string) => {
    abortAllPendingRequests();
    const prev = draftRef.current;
    const targetIdentity = resolveModalTargetIdentity(prev.protocol, prev.baseUrl);
    if (targetIdentity) {
      keyVaultRef.current.set(targetIdentity, nextKey);
    }
    const nextDraft: ByokConfig = { ...prev, apiKey: nextKey };
    draftRef.current = nextDraft;
    setDraft(nextDraft);
    setFetchedModels([]);
  };

  const handleCloudProxyFallbackChange = (allowed: boolean) => {
    abortAllPendingRequests();
    const prev = draftRef.current;
    const targetIdentity = resolveModalTargetIdentity(prev.protocol, prev.baseUrl);
    if (targetIdentity) {
      proxyFallbackVaultRef.current.set(targetIdentity, allowed);
    }
    const nextDraft: ByokConfig = { ...prev, allowCloudProxyFallback: allowed };
    draftRef.current = nextDraft;
    setDraft(nextDraft);
  };

  const handleVisionOverrideChange = (nextOverride: VisionOverrideMode) => {
    const prev = draftRef.current;
    if ((prev.visionOverride ?? 'auto') === nextOverride) return;
    invalidateDiagnostics();
    const nextDraft: ByokConfig = { ...prev, visionOverride: nextOverride };
    draftRef.current = nextDraft;
    setDraft(nextDraft);
  };

  const handleTestConnectivity = async () => {
    connectivityControllerRef.current?.abort();
    const controller = new AbortController();
    connectivityControllerRef.current = controller;
    const myEpoch = requestEpochRef.current;
    const myDiagnosticSeq = ++diagnosticSeqRef.current;

    const currentDraft = draftRef.current;
    const targetProtocol = normalizeByokProtocol(currentDraft.protocol, activePreset.protocol);
    const normalizedConfig: ByokConfig = {
      ...currentDraft,
      protocol: targetProtocol,
      visionOverride: currentDraft.visionOverride ?? 'auto',
      allowCloudProxyFallback: Boolean(currentDraft.allowCloudProxyFallback),
    };
    const targetIdentity = resolveModalTargetIdentity(targetProtocol, normalizedConfig.baseUrl);
    const targetModel = normalizedConfig.model.trim();
    const targetVisionOverride = normalizedConfig.visionOverride ?? 'auto';

    setTesting(true);
    setProbeResult({ status: 'idle', message: '' });
    setVisionProbe(null);

    const isStale = () => {
      const latest = draftRef.current;
      return (
        controller.signal.aborted ||
        myEpoch !== requestEpochRef.current ||
        myDiagnosticSeq !== diagnosticSeqRef.current ||
        resolveModalTargetIdentity(latest.protocol, latest.baseUrl) !== targetIdentity ||
        latest.model.trim() !== targetModel ||
        (latest.visionOverride ?? 'auto') !== targetVisionOverride
      );
    };

    try {
      const res = await testByokConnection(normalizedConfig, fetch, controller.signal);
      if (isStale()) return;

      if (!res.ok) {
        setProbeResult({
          status: 'error',
          message: t('byok.modal.testFailed', {
            model: res.modelEcho ? ` · ${res.modelEcho}` : '',
          }),
          fixHint: t('byok.modal.testFailedHint'),
        });
        return;
      }

      setProbeResult({
        status: 'success',
        message: t('byok.modal.testSuccess', {
          model: res.modelEcho,
          latency: res.latencyMs,
        }),
      });
      if (isStale()) return;
      try {
        const vision = await probeVisionCapability(normalizedConfig, fetch, {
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
      setProbeResult({ status: 'error', ...describeDiagnosticError(err, 'byok.modal.testErrorFallback') });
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
    const targetIdentity = resolveModalTargetIdentity(
      draftRef.current.protocol,
      draftRef.current.baseUrl
    );
    if (targetIdentity) {
      keyVaultRef.current.delete(targetIdentity);
    }
    const updated: ByokConfig = { ...draftRef.current, protocol: canonicalProtocol, apiKey: '' };
    draftRef.current = updated;
    setDraft(updated);
    onSave(updated);
    setFetchedModels([]);
    setProbeResult({ status: 'idle', message: t('byok.modal.keyCleared') });
    setVisionProbe(null);
  };

  const handleSave = () => {
    const cleanUrl =
      draft.baseUrl.trim() ||
      (canonicalProtocol === 'gemini-generate-content'
        ? activeProtocolDefaults.defaultBaseUrl
        : '');
    const cleanModel = draft.model.trim();
    if (!resolveModalTargetIdentity(canonicalProtocol, cleanUrl)) {
      setProbeResult({
        status: 'error',
        message: t('byok.modal.invalidBaseUrl'),
        fixHint: t('byok.modal.invalidBaseUrlHint', {
          example: activeProtocolDefaults.defaultBaseUrl,
        }),
      });
      return;
    }
    if (!cleanModel) {
      setProbeResult({
        status: 'error',
        message: t('byok.modal.missingModel'),
      });
      return;
    }
    const { deepSeekModelMigrated: _migrationNotice, ...settings } = draft;
    onSave({
      ...settings,
      protocol: canonicalProtocol,
      baseUrl: cleanUrl,
      model: cleanModel,
      allowCloudProxyFallback: !isLocalOrPrivateUrl(cleanUrl) && Boolean(draft.allowCloudProxyFallback),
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

  const formatProtocolAuth = (protocolId: CanonicalByokProtocol) =>
    protocolId === 'ollama-chat'
      ? t('byok.modal.localNoAuth')
      : BYOK_PROTOCOL_METADATA[protocolId].auth;

  const resolveKeyPlaceholder = () => {
    const raw =
      canonicalProtocol === activePreset.protocol
        ? activePreset.keyPlaceholder
        : activeProtocolDefaults.keyPlaceholder;
    if (uiLocale === 'en-US') {
      if (canonicalProtocol === 'ollama-chat') return t('byok.modal.keyPlaceholderLocal');
      if (/^sk[-…]/.test(raw)) return raw;
      return t('byok.modal.keyPlaceholderGeneric');
    }
    return raw;
  };

  const formatPresetName = (preset: ProviderPreset) =>
    uiLocale === 'en-US' ? PRESET_NAMES_EN[preset.id] || preset.name : preset.name;

  const activePresetHint =
    uiLocale === 'en-US'
      ? PRESET_HINTS_EN[activePreset.id] || activePreset.docsHint
      : activePreset.docsHint;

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
        description={uiLocale === 'en-US'
          ? 'Your browser stores the API key. Choose a protocol and endpoint for your model requests.'
          : 'API Key 保存在浏览器中。请选择模型请求使用的协议和端点。'}
        closeLabel={t('byok.modal.closeLabel')}
      />

      <ModalBody className="space-y-4">
        {/* Grouped Vendor Preset Panel */}
        <div className="space-y-2.5 rounded-2xl border border-separator-border bg-background-secondary-default/60 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label>{t('byok.modal.presetsLabel')}</Label>
            <span className="text-caption-1-regular text-text-tertiary">{activePresetHint}</span>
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
                        <span>{formatPresetName(preset)}</span>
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
            label={t('byok.modal.protocolLabel')}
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
              const authLabel = formatProtocolAuth(protocolId);
              return (
                <SelectItem
                  key={protocolId}
                  id={protocolId}
                  textValue={`${meta.name} ${meta.endpoint} ${authLabel}`}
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
                      {authLabel}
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
                {t(`byok.modal.protocol.${canonicalProtocol}.badge`)}
              </Chip>
              <span className="inline-flex items-center gap-1 rounded-md bg-background-primary-default px-1.5 py-0.5 font-mono text-caption-2-medium text-text-primary">
                <span>{t('byok.modal.endpointPrefix')}</span>
                <span>{activeProtocolMeta.endpoint}</span>
              </span>
              <span className="inline-flex items-center gap-1 rounded-md bg-background-primary-default px-1.5 py-0.5 font-mono text-caption-2-medium text-text-secondary">
                <span>{t('byok.modal.authPrefix')}</span>
                <span>{formatProtocolAuth(canonicalProtocol)}</span>
              </span>
            </div>
            <p className="mt-1.5 text-caption-1-regular text-text-secondary">
              {t(`byok.modal.protocol.${canonicalProtocol}.hint`)}
            </p>
          </div>
        </div>

        <Input
          label="API Base URL"
          type="url"
          isRequired
          value={draft.baseUrl}
          onChange={handleBaseUrlChange}
          placeholder={activeProtocolDefaults.defaultBaseUrl}
          inputClassName="font-mono text-body-2-regular"
        />

        {showCloudProxyConsent ? (
          <div className="space-y-1.5 rounded-xl border border-separator-border bg-background-secondary-default/70 p-3">
            <Checkbox
              size="sm"
              isSelected={Boolean(draft.allowCloudProxyFallback)}
              onChange={handleCloudProxyFallbackChange}
            >
              {uiLocale === 'en-US' ? 'Allow this site to relay requests if direct access fails' : '直连受阻时允许经本站中继'}
            </Checkbox>
            <p className="ps-5 text-caption-1-regular text-text-secondary">
              {uiLocale === 'en-US'
                ? 'Off by default. If direct access fails, this site forwards your API key and request data to the HTTPS endpoint above.'
                : '默认关闭。若直连失败，本站服务器会收到 API Key 和请求内容，并转发到上方填写的 HTTPS 端点。'}
            </p>
          </div>
        ) : null}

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
                    ? t('byok.modal.localNoAuth')
                    : t('byok.modal.keyUnconfigured')}
              </Chip>
            </div>
            <div className="flex items-center gap-1">
              <IconButton
                size="small"
                icon={showKey ? RiEyeOffLine : RiEyeLine}
                aria-label={showKey ? t('byok.modal.hideKey') : t('byok.modal.showKey')}
                onClick={() => setShowKey((s) => !s)}
              />
              {draft.apiKey ? (
                <IconButton
                  size="small"
                  icon={RiDeleteBinLine}
                  aria-label={t('byok.modal.clearKey')}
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
            placeholder={resolveKeyPlaceholder()}
            inputClassName="font-mono text-body-2-regular"
          />
        </div>

        {/* Model Selector + Live Fetch Button */}
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <ComboBox
              label={
                fetchedModels.length > 0
                  ? t('byok.modal.modelLabelFetched', { count: fetchedModels.length })
                  : t('byok.modal.modelLabel')
              }
              allowsCustomValue
              inputValue={draft.model}
              onInputChange={(val) => updateDraftModel(val)}
              onSelectionChange={(k) => {
                if (k != null) {
                  updateDraftModel(String(k));
                }
              }}
              placeholder={t('byok.modal.modelPlaceholder')}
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
            onClick={handleFetchModels}
          >
            {fetchingModels ? t('byok.modal.fetchingModels') : t('byok.modal.fetchModels')}
          </Button>
        </div>

        {modelListNotice ? (
          <p role="status" className="text-caption-1-regular text-text-secondary">{modelListNotice}</p>
        ) : draft.deepSeekModelMigrated && isOfficialDeepSeekEndpoint(draft.baseUrl) ? (
          <p role="status" className="text-caption-1-regular text-text-secondary">
            {uiLocale === 'en-US' ? 'The saved DeepSeek model was updated to deepseek-flash.' : '已将保存的旧版 DeepSeek 模型更新为 deepseek-flash。'}
          </p>
        ) : null}

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label>{t('byok.modal.visionLabel')}</Label>
            <SegmentedControl
              aria-label={t('byok.modal.visionAria')}
              selectedKeys={new Set([draft.visionOverride ?? 'auto'])}
              onSelectionChange={(keys) => {
                const selected = Array.from(keys)[0];
                if (selected) {
                  handleVisionOverrideChange(String(selected) as VisionOverrideMode);
                }
              }}
            >
              <SegmentedControlItem id="auto">{t('byok.modal.visionAuto')}</SegmentedControlItem>
              <SegmentedControlItem id="supported">
                {t('byok.modal.visionSupported')}
              </SegmentedControlItem>
              <SegmentedControlItem id="text-only">
                {t('byok.modal.visionTextOnly')}
              </SegmentedControlItem>
            </SegmentedControl>
          </div>
          <p className="text-caption-1-regular text-text-tertiary">
            {(draft.visionOverride ?? 'auto') === 'auto'
              ? (uiLocale === 'en-US'
                ? 'Tests the model with two images and a no-image check. Confirmed results are cached for 7 days.'
                : '用两张互换颜色的图片与无图对照实测当前模型，已确认的结果缓存 7 天。')
              : draft.visionOverride === 'supported'
                ? t('byok.modal.visionHintSupported')
                : t('byok.modal.visionHintTextOnly')}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label>{t('byok.modal.storageLabel')}</Label>
          <RadioGroup
            aria-label={t('byok.modal.storageAria')}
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
              title={t('byok.modal.storageSessionTitle')}
              description={t('byok.modal.storageSessionDesc')}
            />
            <RadioCard
              value="local-persistent"
              title={t('byok.modal.storageLocalTitle')}
              description={t('byok.modal.storageLocalDesc')}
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
                  {visionProbe.supported
                    ? t('byok.modal.visionChipSupported')
                    : visionProbe.source === 'pending'
                      ? (uiLocale === 'en-US' ? 'Vision: Unverified' : '视觉多模态：待验证')
                      : t('byok.modal.visionChipTextOnly')}
                </Chip>
                <span className="text-caption-1-regular text-text-secondary">
                  {uiLocale === 'en-US' ? englishVisionReason(visionProbe) : visionProbe.reason}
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
