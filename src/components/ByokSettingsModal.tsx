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
  isVerifiedOfficialPublicPresetEndpoint,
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
  deepseek: 'DeepSeek V4.1 Flash / V4 Pro with direct vision and long context.',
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

function englishVisionReason({ supported, source, httpStatus }: VisionCapabilityResult): string {
  const key = source === 'user-override' ? (supported ? 'overrideVision' : 'overrideText')
    : source === 'cache' ? 'cached'
    : source === 'live-probe' ? (supported ? 'supported' : 'unsupported')
    : httpStatus === undefined ? 'network'
    : httpStatus === 400 || httpStatus === 422 ? 'unconfirmed' : 'temporary';
  return translateUi('en-US', `byok.modal.visionReason.${key}`, { status: httpStatus ?? '' });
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
      return uiLocale === 'en-US'
        ? { message: t(`byok.modal.error.${error.code}`), fixHint: t(`byok.modal.error.${error.code}.hint`) }
        : { message: error.message, fixHint: error.actionableFix };
    }
    return { message: uiLocale === 'zh-CN' && error instanceof Error ? error.message : t(fallback) };
  }, [t, uiLocale]);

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

  // In-memory per-target draft vaults (never persisted across modal close; prevent cross-endpoint key or proxy consent leakage)
  const keyVaultRef = useRef<Map<string, string>>(new Map());
  const proxyFallbackVaultRef = useRef<Map<string, boolean>>(new Map());
  const requestEpochRef = useRef(0);
  const manualFetchSeqRef = useRef(0);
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
    manualFetchSeqRef.current += 1;
    invalidateDiagnostics();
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
  const isDirectOnlyEndpoint =
    canonicalProtocol === 'ollama-chat' || isLocalOrPrivateUrl(trimmedBaseUrl);
  const isOfficialPublicPreset = isVerifiedOfficialPublicPresetEndpoint(
    canonicalProtocol,
    trimmedBaseUrl
  );
  const showCloudProxyConsent =
    Boolean(currentTargetIdentity) && !isDirectOnlyEndpoint && !isOfficialPublicPreset;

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
      invalidateDiagnostics();
      const nextDraft: ByokConfig = { ...prev, model: nextModel };
      draftRef.current = nextDraft;
      setDraft(nextDraft);
    },
    [invalidateDiagnostics]
  );

  const handleFetchModels = useCallback(
    async (
      targetConfig: Pick<ByokConfig, 'protocol' | 'baseUrl' | 'apiKey' | 'allowCloudProxyFallback'>
    ) => {
      manualFetchControllerRef.current?.abort();
      const controller = new AbortController();
      manualFetchControllerRef.current = controller;
      const myEpoch = requestEpochRef.current;
      const mySeq = ++manualFetchSeqRef.current;
      const targetProtocol = normalizeByokProtocol(targetConfig.protocol);
      const targetIdentity = resolveModalTargetIdentity(targetProtocol, targetConfig.baseUrl);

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
        const currentIdentity = resolveModalTargetIdentity(
          draftRef.current.protocol,
          draftRef.current.baseUrl
        );
        if (
          controller.signal.aborted ||
          myEpoch !== requestEpochRef.current ||
          mySeq !== manualFetchSeqRef.current ||
          !targetIdentity ||
          currentIdentity !== targetIdentity
        ) {
          return;
        }
        setFetchedModels(list);
        const prevDraft = draftRef.current;
        const resolvedModel = list.includes(prevDraft.model)
          ? prevDraft.model
          : list[0] || prevDraft.model;
        if (resolvedModel !== prevDraft.model) {
          diagnosticSeqRef.current += 1;
          connectivityControllerRef.current?.abort();
          connectivityControllerRef.current = null;
          setTesting(false);
          setVisionProbe(null);
          const updatedDraft: ByokConfig = { ...prevDraft, model: resolvedModel };
          draftRef.current = updatedDraft;
          setDraft(updatedDraft);
        }
        setProbeResult({
          status: 'success',
          message: t('byok.modal.fetchedModelsCount', { count: list.length }),
        });
      } catch (err) {
        if (
          controller.signal.aborted ||
          myEpoch !== requestEpochRef.current ||
          mySeq !== manualFetchSeqRef.current
        ) {
          return;
        }
        setProbeResult({ status: 'error', ...describeDiagnosticError(err, 'byok.modal.fetchModelsFailed') });
      } finally {
        if (manualFetchControllerRef.current === controller) {
          manualFetchControllerRef.current = null;
          setFetchingModels(false);
        }
      }
    },
    [describeDiagnosticError, t]
  );

  // Auto-fetch available models shortly after user finishes entering a valid Base URL + API Key (or local Ollama)
  useEffect(() => {
    if (!isOpen) return;
    const base = draft.baseUrl.trim();
    const key = draft.apiKey.trim();
    const protocol = normalizeByokProtocol(draft.protocol);
    const myTargetIdentity = resolveModalTargetIdentity(protocol, base);
    const canAutoFetch =
      Boolean(myTargetIdentity) &&
      (key.length >= 12 || protocol === 'ollama-chat' || isLocalOrPrivateUrl(base));
    if (!canAutoFetch) return;
    const myEpoch = requestEpochRef.current;
    const controller = new AbortController();
    autoFetchControllerRef.current = controller;
    const timer = setTimeout(() => {
      void fetchAvailableByokModels(
        {
          protocol,
          baseUrl: base,
          apiKey: key,
          allowCloudProxyFallback: Boolean(draft.allowCloudProxyFallback),
        },
        fetch,
        controller.signal
      )
        .then((list) => {
          const currentIdentity = resolveModalTargetIdentity(
            draftRef.current.protocol,
            draftRef.current.baseUrl
          );
          if (
            !controller.signal.aborted &&
            myEpoch === requestEpochRef.current &&
            currentIdentity === myTargetIdentity &&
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
  }, [isOpen, draft.protocol, draft.baseUrl, draft.apiKey, draft.allowCloudProxyFallback]);

  const handlePresetChange = (presetId: string) => {
    const preset = PROVIDER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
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
  };

  const handleCloudProxyFallbackChange = (allowed: boolean) => {
    if (allowed) invalidateDiagnostics();
    else abortAllPendingRequests();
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
    const canOptInProxy =
      canonicalProtocol !== 'ollama-chat' &&
      !isLocalOrPrivateUrl(cleanUrl) &&
      !isVerifiedOfficialPublicPresetEndpoint(canonicalProtocol, cleanUrl);
    onSave({
      ...draft,
      protocol: canonicalProtocol,
      baseUrl: cleanUrl,
      model: cleanModel,
      allowCloudProxyFallback: canOptInProxy ? Boolean(draft.allowCloudProxyFallback) : false,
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
        description={t('byok.modal.description')}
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
              {t('byok.modal.cloudProxyLabel')}
            </Checkbox>
            <p className="ps-5 text-caption-1-regular text-text-secondary">
              {t('byok.modal.cloudProxyHint')}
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
            onClick={() =>
              handleFetchModels({
                protocol: canonicalProtocol,
                baseUrl: draft.baseUrl,
                apiKey: draft.apiKey,
                allowCloudProxyFallback: Boolean(draft.allowCloudProxyFallback),
              })
            }
          >
            {fetchingModels ? t('byok.modal.fetchingModels') : t('byok.modal.fetchModels')}
          </Button>
        </div>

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
              ? t('byok.modal.visionHintAuto')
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
