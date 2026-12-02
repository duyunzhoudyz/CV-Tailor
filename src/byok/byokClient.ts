import { ResumeDocument, computeDeterministicHash } from '../core/resumeSchema';
import { buildModelPayload, getModelReply, hasVisionProbeStop, type ProviderReply } from './byokProtocols';
import { extractBalancedJsonObject } from './jsonExtractor';

export const BYOK_PROTOCOL_METADATA = {
  'openai-chat-completions': { name: 'OpenAI Chat Completions', endpoint: '/chat/completions', auth: 'Authorization: Bearer' },
  'openai-responses': { name: 'OpenAI Responses API', endpoint: '/responses', auth: 'Authorization: Bearer' },
  'anthropic-messages': { name: 'Anthropic Messages API', endpoint: '/messages', auth: 'x-api-key + anthropic-version' },
  'ollama-chat': { name: 'Ollama Chat', endpoint: '/api/chat', auth: '本地免鉴权' },
  'gemini-generate-content': {
    name: 'Gemini GenerateContent', endpoint: '/models/{model}:generateContent', auth: 'x-goog-api-key',
  },
} as const;

export type CanonicalByokProtocol = keyof typeof BYOK_PROTOCOL_METADATA;
export type ByokProtocol = CanonicalByokProtocol | 'openai-compatible' | 'ollama';
export type ProviderProtocol = ByokProtocol;

export function normalizeByokProtocol(raw: unknown, fallback: CanonicalByokProtocol = 'openai-chat-completions'): CanonicalByokProtocol {
  if (raw === 'ollama') return 'ollama-chat';
  if (raw === 'openai-compatible') return 'openai-chat-completions';
  return typeof raw === 'string' && Object.hasOwn(BYOK_PROTOCOL_METADATA, raw)
    ? raw as CanonicalByokProtocol : fallback;
}

const DEEPSEEK_ORIGIN = 'https://api.deepseek.com';
const DEEPSEEK_BASE = `${DEEPSEEK_ORIGIN}/v1`;
const LEGACY_DEEPSEEK_FLASH_MODEL = 'deepseek-v4.1-flash';
const DEEPSEEK_FLASH_MODEL = 'deepseek-flash';
const OPENAI_BASE = 'https://api.openai.com/v1';
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const MAX_BYOK_RESPONSE_BYTES = 4 * 1024 * 1024; // Matches the cloud relay's response limit.
const CLAUDE_MODELS = ['claude-sonnet-4-6', 'claude-opus-4-6', 'claude-haiku-4-5'];

export type StoragePersistenceMode = 'session-only' | 'local-persistent';

export type VisionOverrideMode = 'auto' | 'supported' | 'text-only';

export interface ProviderPreset {
  id: string;
  name: string;
  vendorGroup: 'domestic' | 'gateway' | 'local';
  protocol: CanonicalByokProtocol;
  baseUrl: string;
  defaultModel: string;
  modelSuggestions: string[];
  keyPlaceholder: string;
  docsHint: string;
}

export interface ByokConfig {
  presetId: string;
  protocol: ProviderProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  persistenceMode: StoragePersistenceMode;
  visionOverride?: VisionOverrideMode;
  allowCloudProxyFallback?: boolean;
  deepSeekModelMigrated?: true;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek 深度求索',
    vendorGroup: 'domestic',
    protocol: 'openai-chat-completions',
    baseUrl: DEEPSEEK_BASE,
    defaultModel: DEEPSEEK_FLASH_MODEL,
    modelSuggestions: [DEEPSEEK_FLASH_MODEL, 'deepseek-v4-pro'],
    keyPlaceholder: 'sk-…',
    docsHint: 'deepseek-flash 支持图片输入。deepseek-v4-pro 支持文本输入。',
  },
  {
    id: 'qwen',
    name: '阿里云百炼 · 通义千问',
    vendorGroup: 'domestic',
    protocol: 'openai-chat-completions',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen3.5-plus',
    modelSuggestions: ['qwen3.5-plus', 'qwen3.6-plus', 'qwen3.7-plus', 'qwen-max'],
    keyPlaceholder: 'sk-…',
    docsHint: 'DashScope OpenAI 兼容端点，支持 Qwen3.5 / 3.7 全系。',
  },
  {
    id: 'moonshot',
    name: '月之暗面 · Kimi',
    vendorGroup: 'domestic',
    protocol: 'openai-chat-completions',
    baseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'kimi-k2.5',
    modelSuggestions: ['kimi-k2.5', 'kimi-k2.6', 'kimi-k2-0711-preview'],
    keyPlaceholder: 'sk-…',
    docsHint: '长文本 JD 抽取与中文履历润色表现稳定。',
  },
  {
    id: 'zhipu',
    name: '智谱清言 · GLM',
    vendorGroup: 'domestic',
    protocol: 'openai-chat-completions',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-5',
    modelSuggestions: ['glm-5', 'glm-5.2', 'glm-4.7'],
    keyPlaceholder: '填入智谱 API Key…',
    docsHint: '智谱开放平台 OpenAI 兼容接口。',
  },
  {
    id: 'minimax',
    name: 'MiniMax 稀宇科技',
    vendorGroup: 'domestic',
    protocol: 'openai-chat-completions',
    baseUrl: 'https://api.minimax.chat/v1',
    defaultModel: 'MiniMax-M2.5',
    modelSuggestions: ['MiniMax-M2.5', 'MiniMax-M2.7'],
    keyPlaceholder: '填入 MiniMax API Key…',
    docsHint: 'MiniMax M2.5 / M2.7 兼容接口。',
  },
  {
    id: 'siliconflow',
    name: '硅基流动 · SiliconFlow',
    vendorGroup: 'domestic',
    protocol: 'openai-chat-completions',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V4.1-Flash',
    modelSuggestions: [
      'deepseek-ai/DeepSeek-V4.1-Flash',
      'Qwen/Qwen3.5-72B-Instruct',
      'Pro/deepseek-ai/DeepSeek-V4-Pro',
    ],
    keyPlaceholder: 'sk-…',
    docsHint: '国内聚合推理平台，直连低延迟。',
  },
  {
    id: 'openai',
    name: 'OpenAI · Chat Completions',
    vendorGroup: 'gateway',
    protocol: 'openai-chat-completions',
    baseUrl: OPENAI_BASE,
    defaultModel: 'gpt-4.1-mini',
    modelSuggestions: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o'],
    keyPlaceholder: 'sk-…',
    docsHint: 'OpenAI 官方 Chat Completions 接口。',
  },
  {
    id: 'openai-responses',
    name: 'OpenAI · Responses API',
    vendorGroup: 'gateway',
    protocol: 'openai-responses',
    baseUrl: OPENAI_BASE,
    defaultModel: 'gpt-4.1-mini',
    modelSuggestions: ['gpt-4.1-mini', 'gpt-4.1', 'o4-mini'],
    keyPlaceholder: 'sk-…',
    docsHint: 'OpenAI 官方 Responses 接口，支持视觉和 JSON 输出。',
  },
  {
    id: 'anthropic',
    name: 'Anthropic · Claude',
    vendorGroup: 'gateway',
    protocol: 'anthropic-messages',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: CLAUDE_MODELS[0],
    modelSuggestions: CLAUDE_MODELS,
    keyPlaceholder: 'sk-ant-…',
    docsHint: 'Anthropic 官方 Messages 接口。',
  },
  {
    id: 'gemini',
    name: 'Google · Gemini',
    vendorGroup: 'gateway',
    protocol: 'gemini-generate-content',
    baseUrl: GEMINI_BASE,
    defaultModel: 'gemini-2.5-flash',
    modelSuggestions: ['gemini-2.5-flash', 'gemini-2.5-pro'],
    keyPlaceholder: '填入 Gemini API Key…',
    docsHint: 'Google Gemini 原生接口，支持视觉和 JSON 输出。',
  },
  {
    id: 'openai-gateway',
    name: '自定义 OpenAI 兼容网关',
    vendorGroup: 'gateway',
    protocol: 'openai-chat-completions',
    baseUrl: OPENAI_BASE,
    defaultModel: 'gpt-4.1-mini',
    modelSuggestions: ['gpt-4.1-mini', 'deepseek-chat'],
    keyPlaceholder: '填入网关 API Key…',
    docsHint: '填入你信任的兼容服务地址与密钥。',
  },
  {
    id: 'ollama',
    name: 'Ollama 本地模型',
    vendorGroup: 'local',
    protocol: 'ollama-chat',
    baseUrl: 'http://localhost:11434',
    defaultModel: 'qwen3:14b',
    modelSuggestions: ['qwen3:14b', 'deepseek-r1:14b', 'llama3.3:8b'],
    keyPlaceholder: '本地免密可留空',
    docsHint: '本机离线推理（需配置环境变量 OLLAMA_ORIGINS=*）。',
  },
];

export const DEFAULT_BYOK_CONFIG: ByokConfig = {
  presetId: 'deepseek',
  protocol: 'openai-chat-completions',
  baseUrl: DEEPSEEK_BASE,
  apiKey: '',
  model: DEEPSEEK_FLASH_MODEL,
  persistenceMode: 'session-only',
  visionOverride: 'auto',
  allowCloudProxyFallback: false,
};

const STORAGE_KEY_META = 'rmp_byok_meta_v1';
const STORAGE_KEY_SECRET = 'rmp_byok_secret_v1';
export const BYOK_SECRET_REVISION_KEY = 'rmp_byok_secret_revision_v1';
const STORAGE_KEY_VISION_CACHE = 'rmp_byok_vision_probe_v3';
const VISION_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
// Each 64×64 PNG contains two solid halves and carries no descriptive metadata.
const VISION_PROBE_CASES = [
  {
    left: 'red', right: 'blue',
    base64: 'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAT0lEQVR42u3PsQkAAAzDsPz/dHpCp2wCzwalybTxvgEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA+Dq47PDiz8p6GQAAAABJRU5ErkJggg==',
  },
  {
    left: 'blue', right: 'red',
    base64: 'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAUElEQVR42u3PsQ0AAAzCMP5/mp7Qic1S9shJOq3jQQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPsABuOzw4gfKfHgAAAAASUVORK5CYII=',
  },
  { left: 'unknown', right: 'unknown', base64: undefined },
];
const VISION_PROBE_PROMPT = 'Inspect the attached image. Return only a JSON object with keys "left" and "right". Use a lowercase English color name for each half. If there is no image or a color cannot be determined, use "unknown" for that half.';

function normalizeVisionOverride(raw: unknown): VisionOverrideMode {
  if (raw === 'supported' || raw === 'text-only') return raw;
  return 'auto';
}

function parseByokBaseUrl(baseUrl: string): URL | null {
  const raw = baseUrl.trim();
  if (!/^https?:\/\/[^/]/i.test(raw) || /[\s\\?#]/.test(raw) || /^https?:\/\/[^/]*@/i.test(raw)) return null;
  try {
    const url = new URL(raw);
    return url.username || url.password ? null : url;
  } catch {
    return null;
  }
}

function normalizeByokBasePath(pathname: string): string {
  return pathname.replace(/\/+/g, '/').replace(/\/$/, '');
}

export function isOfficialDeepSeekEndpoint(baseUrl: string): boolean {
  const url = parseByokBaseUrl(baseUrl);
  if (!url || url.origin !== DEEPSEEK_ORIGIN) return false;
  const path = normalizeByokBasePath(url.pathname);
  return path === '' || path === '/v1';
}

export function resolveDeepSeekModel(baseUrl: string, model: string): string {
  return model === LEGACY_DEEPSEEK_FLASH_MODEL && isOfficialDeepSeekEndpoint(baseUrl) ? DEEPSEEK_FLASH_MODEL : model;
}

export function buildByokTargetIdentity(protocol: ProviderProtocol, baseUrl: string): string {
  const url = parseByokBaseUrl(baseUrl);
  return url ? `${normalizeByokProtocol(protocol)}::${url.origin.toLowerCase()}${normalizeByokBasePath(url.pathname)}` : '';
}

export function isVerifiedOfficialPublicPresetEndpoint(protocol: ProviderProtocol, baseUrl: string): boolean {
  const target = buildByokTargetIdentity(protocol, baseUrl);
  if (!target) return false;
  return PROVIDER_PRESETS.some((preset) => {
    if (preset.vendorGroup === 'local' || preset.id === 'openai-gateway' || !preset.baseUrl.startsWith('https://')) return false;
    const official = buildByokTargetIdentity(preset.protocol, preset.baseUrl);
    return target === official || target.startsWith(`${official}/`);
  });
}

function readBoundApiKey(raw: string | null, currentTarget: string): string {
  if (!raw || !currentTarget) return '';
  try {
    const secret = JSON.parse(raw) as { v?: unknown; target?: unknown; apiKey?: unknown } | null;
    if (secret?.v === 1 && secret.target === currentTarget && typeof secret.apiKey === 'string') return secret.apiKey;
  } catch {
    // A legacy bare key cannot prove which target was selected in this tab.
  }
  return '';
}

export function loadByokConfig(): ByokConfig {
  try {
    const rawMeta = localStorage.getItem(STORAGE_KEY_META);
    const meta = rawMeta ? (JSON.parse(rawMeta) as Partial<ByokConfig> & { cloudProxyFallbackTarget?: unknown }) : {};
    const mode: StoragePersistenceMode =
      meta.persistenceMode === 'local-persistent' ? 'local-persistent' : 'session-only';
    const storage = mode === 'local-persistent' ? localStorage : sessionStorage;
    const preset = PROVIDER_PRESETS.find((p) => p.id === meta.presetId) ?? PROVIDER_PRESETS[0];
    const protocol = normalizeByokProtocol(meta.protocol, preset.protocol);
    const baseUrl = typeof meta.baseUrl === 'string' ? meta.baseUrl : preset.baseUrl;
    const currentTarget = buildByokTargetIdentity(protocol, baseUrl);
    const storedModel = (typeof meta.model === 'string' && meta.model.trim()) || preset.defaultModel;
    const model = resolveDeepSeekModel(baseUrl, storedModel);
    const apiKey = readBoundApiKey(storage.getItem(STORAGE_KEY_SECRET), currentTarget);
    const migrated = storedModel !== model;
    if (migrated) {
      try { localStorage.setItem(STORAGE_KEY_META, JSON.stringify({ ...meta, model })); }
      catch { /* The migrated value is still usable when storage is read-only. */ }
    }
    return {
      presetId: preset.id,
      protocol,
      baseUrl,
      model,
      ...(migrated ? { deepSeekModelMigrated: true } : {}),
      persistenceMode: mode,
      visionOverride: normalizeVisionOverride(meta.visionOverride),
      allowCloudProxyFallback: Boolean(currentTarget && meta.allowCloudProxyFallback === true && meta.cloudProxyFallbackTarget === currentTarget),
      apiKey,
    };
  } catch {
    return DEFAULT_BYOK_CONFIG;
  }
}

function writeByokStorageValue(storage: Storage, key: string, value: string | null): void {
  if (value === null) storage.removeItem(key);
  else storage.setItem(key, value);
}

function restoreByokStorageValue(storage: Storage, key: string, previous: string | null, written: string | null): void {
  try {
    if (storage.getItem(key) === written) writeByokStorageValue(storage, key, previous);
  } catch { /* Report the original error if the browser refuses rollback too. */ }
}

function notifyPersistentByokKeyChange(): void {
  try {
    const previous = Number(localStorage.getItem(BYOK_SECRET_REVISION_KEY));
    const revision = Number.isSafeInteger(previous) ? Math.max(Date.now(), previous + 1) : Date.now();
    localStorage.setItem(BYOK_SECRET_REVISION_KEY, String(revision));
  } catch { /* A full store can still deliver storage events for the committed change. */ }
}

export function saveByokConfig(config: ByokConfig): void {
  const { apiKey, deepSeekModelMigrated: _migrationNotice, ...restMeta } = config;
  const meta = {
    ...restMeta,
    protocol: normalizeByokProtocol(restMeta.protocol),
    visionOverride: normalizeVisionOverride(restMeta.visionOverride),
    allowCloudProxyFallback: restMeta.allowCloudProxyFallback === true,
  };
  const target = buildByokTargetIdentity(meta.protocol, meta.baseUrl);
  const nextMeta = JSON.stringify({
    ...meta,
    cloudProxyFallbackTarget: meta.allowCloudProxyFallback && target ? target : undefined,
  });
  const nextSecret = apiKey && target ? JSON.stringify({ v: 1, target, apiKey }) : null;

  try {
    const persistent = config.persistenceMode === 'local-persistent';
    const storage = persistent ? localStorage : sessionStorage;
    const otherStorage = persistent ? sessionStorage : localStorage;
    const previousMeta = localStorage.getItem(STORAGE_KEY_META);
    const previousSecret = storage.getItem(STORAGE_KEY_SECRET);
    const previousPersistent = persistent ? previousSecret : localStorage.getItem(STORAGE_KEY_SECRET);

    writeByokStorageValue(storage, STORAGE_KEY_SECRET, nextSecret);
    let wroteMeta = false;
    try {
      localStorage.setItem(STORAGE_KEY_META, nextMeta);
      wroteMeta = true;
      otherStorage.removeItem(STORAGE_KEY_SECRET);
    } catch (error) {
      if (wroteMeta) restoreByokStorageValue(localStorage, STORAGE_KEY_META, previousMeta, nextMeta);
      restoreByokStorageValue(storage, STORAGE_KEY_SECRET, previousSecret, nextSecret);
      throw error;
    }

    if (previousPersistent !== (persistent ? nextSecret : null)) notifyPersistentByokKeyChange();
  } catch (error) {
    throw new Error('无法保存 BYOK 配置，请检查浏览器存储后重试。', { cause: error });
  }
}

export function clearStoredApiKey(): void {
  const wasPersistent = localStorage.getItem(STORAGE_KEY_SECRET) !== null;
  localStorage.removeItem(STORAGE_KEY_SECRET);
  try {
    sessionStorage.removeItem(STORAGE_KEY_SECRET);
  } finally {
    if (wasPersistent) notifyPersistentByokKeyChange();
  }
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '未配置';
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 5)}••••${trimmed.slice(-4)}`;
}

export interface MultimodalImagePart {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  base64: string;
}

export interface StructuredLlmRequest {
  systemPrompt: string;
  userPrompt: string;
  deterministicSeedInput: string;
  maxTokens?: number;
  jsonMode?: boolean;
  disableThinking?: boolean;
  timeoutMs?: number;
  images?: MultimodalImagePart[];
  signal?: AbortSignal;
}

export interface StructuredLlmResponse {
  rawText: string;
  seedUsed: number;
  latencyMs: number;
  modelUsed: string;
}

export function isLikelyVisionModel(config: ByokConfig): boolean {
  const model = config.model.trim().toLowerCase();
  if (model === 'deepseek-v4-pro') return false;
  return model === DEEPSEEK_FLASH_MODEL ||
    /(qwen.*vl|vl|vision|qvq|glm-4v|glm-4\.5v|glm-5v|kimi-k2\.5|gpt-4o|gpt-4\.1|claude-3|claude-4|gemini|deepseek-v4\.1)/.test(model);
}

export type VisionProbeSource = 'user-override' | 'provider-capability' | 'cache' | 'live-probe' | 'pending';

export interface VisionCapabilityResult {
  supported: boolean;
  source: VisionProbeSource;
  checkedAt: number;
  cached: boolean;
  reason: string;
  httpStatus?: number;
}

interface VisionCacheEntry {
  supported: boolean;
  checkedAt: number;
  reason: string;
}

function buildVisionCacheKey(config: Pick<ByokConfig, 'baseUrl' | 'model' | 'protocol'>): string {
  const target = buildByokTargetIdentity(config.protocol, config.baseUrl);
  return target ? `${target}::${config.model.trim()}` : '';
}

function readVisionCacheEntry(cacheKey: string, nowMs: number): VisionCacheEntry | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(STORAGE_KEY_VISION_CACHE);
    if (!raw) return null;
    const store = JSON.parse(raw) as Record<string, VisionCacheEntry>;
    const hit = store[cacheKey];
    if (!hit || typeof hit.checkedAt !== 'number' || typeof hit.supported !== 'boolean') {
      return null;
    }
    if (nowMs - hit.checkedAt > VISION_CACHE_TTL_MS) {
      delete store[cacheKey];
      localStorage.setItem(STORAGE_KEY_VISION_CACHE, JSON.stringify(store));
      return null;
    }
    return hit;
  } catch {
    return null;
  }
}

function writeVisionCacheEntry(cacheKey: string, entry: VisionCacheEntry): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const raw = localStorage.getItem(STORAGE_KEY_VISION_CACHE);
    const store = raw ? (JSON.parse(raw) as Record<string, VisionCacheEntry>) : {};
    const keys = Object.keys(store);
    if (keys.length >= 60) {
      delete store[keys[0]];
    }
    store[cacheKey] = entry;
    localStorage.setItem(STORAGE_KEY_VISION_CACHE, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function clearVisionCapabilityCache(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_KEY_VISION_CACHE);
    }
  } catch {
    // ignore
  }
}

const VISION_UNSUPPORTED_ERROR_PATTERN =
  /(?:image(?:_url| input|s)?|vision|multimodal).{0,80}(?:unsupported|not (?:support|allowed))|(?:unsupported|invalid|does not support).{0,40}(?:image|vision|multimodal)|content.{0,48}(?:expected a string|must be a string)|不支持(?:图片|图像|视觉|多模态)/i;

export async function probeVisionCapability(
  config: ByokConfig,
  fetchImpl: typeof fetch = fetch,
  options?: { nowMs?: number; bypassCache?: boolean; signal?: AbortSignal }
): Promise<VisionCapabilityResult> {
  const nowMs = options?.nowMs ?? Date.now();
  const override = normalizeVisionOverride(config.visionOverride);
  if (override !== 'auto') {
    return {
      supported: override === 'supported', source: 'user-override', checkedAt: nowMs, cached: false,
      reason: override === 'supported' ? '已按用户手动覆盖设为支持视觉多模态' : '已按用户手动覆盖设为纯文本模式',
    };
  }
  if (config.model.trim() === 'deepseek-v4-pro' && isOfficialDeepSeekEndpoint(config.baseUrl)) {
    return {
      supported: false, source: 'provider-capability', checkedAt: nowMs, cached: false,
      reason: 'DeepSeek 官方模型能力表将 deepseek-v4-pro 列为纯文本模型。',
    };
  }

  const cacheKey = buildVisionCacheKey(config);
  const cached = cacheKey && !options?.bypassCache ? readVisionCacheEntry(cacheKey, nowMs) : null;
  if (cached) return { ...cached, source: 'cache', cached: true };

  const pending = (reason: string, httpStatus?: number): VisionCapabilityResult => ({
    supported: false, source: 'pending', checkedAt: nowMs, cached: false, reason, httpStatus,
  });
  const record = (supported: boolean, reason: string, httpStatus?: number): VisionCapabilityResult => {
    if (cacheKey) writeVisionCacheEntry(cacheKey, { supported, checkedAt: nowMs, reason });
    return { supported, reason, checkedAt: nowMs, source: 'live-probe', cached: Boolean(cacheKey), httpStatus };
  };

  try {
    const target = prepareTarget(config);
    const signal = makeRequestSignal(AbortSignal.timeout(15_000), options?.signal);
    let matched = true;
    for (const { left, right, base64 } of VISION_PROBE_CASES) {
      const probe: StructuredLlmRequest = {
        systemPrompt: '', userPrompt: VISION_PROBE_PROMPT,
        deterministicSeedInput: 'vision-probe', maxTokens: 96, jsonMode: true,
        images: base64 ? [{ mimeType: 'image/png', base64 }] : undefined,
      };
      const response = await requestModel(target, config.model, probe, 0, false, signal, fetchImpl, false);
      if (response.status !== 200) {
        if (base64 && (response.status === 400 || response.status === 422)) {
          const detail = await readErrorPrefix(response, signal);
          if (VISION_UNSUPPORTED_ERROR_PATTERN.test(detail)) {
            return record(false, `实测返回 HTTP ${response.status}，服务商拒绝图片输入。`, response.status);
          }
        } else {
          discardResponseBody(response);
        }
        return pending(`视觉探测返回 HTTP ${response.status}，可稍后重试。`, response.status);
      }
      const data = await readByokResponseJson(response, signal) as ProviderReply | null;
      signal.throwIfAborted();
      if (!data || !hasVisionProbeStop(target.protocol, data)) {
        return pending('模型未正常完成视觉探测，可稍后重试。');
      }
      const reply = getModelReply(target.protocol, data);
      if (reply.failed) return pending('模型未正常完成视觉探测，可稍后重试。');
      const answer = extractBalancedJsonObject(reply.text, {
        allowDeepSeekControlTokenStrip: isOfficialDeepSeekEndpoint(target.baseUrl),
      });
      matched &&= answer?.left === left && answer.right === right && Object.keys(answer).length === 2;
    }
    return matched
      ? record(true, '模型正确识别两张交换颜色的图片，并在无图时返回未知。')
      : record(false, '模型未通过双色图与无图对照测试。');
  } catch (error) {
    if (error instanceof ByokClientError && error.details?.incompleteReason === 'response_too_large') {
      return pending(error.message);
    }
    return pending('视觉探测未完成，可稍后重试。');
  }
}

export interface StrippedResumeForAi {
  id: string;
  title: string;
  locale: ResumeDocument['locale'];
  targetRole: string;
  targetJd: string;
  targetProfile: ResumeDocument['targetProfile'];
  basics: Omit<ResumeDocument['basics'], 'hasAvatar'>;
  experience: ResumeDocument['experience'];
  projects: ResumeDocument['projects'];
  skills: ResumeDocument['skills'];
  education: ResumeDocument['education'];
  certifications: ResumeDocument['certifications'];
  customSections: ResumeDocument['customSections'];
}

/**
 * Strips heavy non-semantic fields (`importMeta.rawText`, `enTranslation`, avatar markers,
 * and visual layout settings) before serializing a resume for LLM prompts to save tokens and prevent drift.
 */
export function stripHeavyFieldsForAi(doc: ResumeDocument): StrippedResumeForAi {
  const { hasAvatar: _ignoredAvatarFlag, ...cleanBasics } = doc.basics as ResumeDocument['basics'] & {
    avatarDataUrl?: string;
  };
  if ('avatarDataUrl' in cleanBasics) {
    delete (cleanBasics as Record<string, unknown>).avatarDataUrl;
  }

  return {
    id: doc.id,
    title: doc.title,
    locale: doc.locale,
    targetRole: doc.targetRole,
    targetJd: doc.targetJd,
    targetProfile: doc.targetProfile,
    basics: cleanBasics,
    experience: doc.experience,
    projects: doc.projects,
    skills: doc.skills,
    education: doc.education,
    certifications: doc.certifications,
    customSections: doc.customSections || [],
  };
}

export class ByokClientError extends Error {
  constructor(
    public readonly code: 'MISSING_KEY' | 'AUTH_FAILED' | 'CORS_OR_NETWORK' | 'RATE_LIMIT' | 'UPSTREAM_ERROR' |
      'HTTPS_REQUIRED' | 'INCOMPLETE_RESPONSE' | 'CONTENT_BLOCKED' | 'TIMEOUT' | 'CANCELLED' |
      'MODEL_INVALID' | 'OUTPUT_TRUNCATED' | 'EMPTY_RESPONSE' | 'INVALID_JSON',
    message: string,
    public readonly actionableFix: string,
    public readonly details?: { incompleteReason?: string; blockedReason?: string; upstreamMessage?: string },
  ) {
    super(message);
    this.name = 'ByokClientError';
  }
}

interface ByokTarget {
  protocol: CanonicalByokProtocol;
  baseUrl: string;
  modelsPath: string;
  directOnly: boolean;
  canUseCloudProxyFallback: () => boolean;
  apiKey: string;
  auth: Record<string, string>;
}

type ByokConnectionConfig = Pick<ByokConfig, 'protocol' | 'baseUrl' | 'apiKey' | 'allowCloudProxyFallback'>;

export function isLocalOrPrivateUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    const host = url.hostname.replace(/\.$/, '');
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
    if (/^\[(?:::1?\]|::ffff:|f[cd][\da-f]{2}:|fe[89ab][\da-f]:)/i.test(host)) return true;
    if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) return false;
    const [a, b] = host.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) ||
      (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127);
  } catch {
    return false;
  }
}

export function isByokConfigUsable(config: ByokConfig): boolean {
  if (!config.model.trim()) return false;
  try {
    prepareTarget(config);
    return true;
  } catch {
    return false;
  }
}

function prepareTarget(config: ByokConnectionConfig): ByokTarget {
  const protocol = normalizeByokProtocol(config.protocol);
  const raw = config.baseUrl.trim() || (protocol === 'gemini-generate-content' ? GEMINI_BASE : '');
  const url = parseByokBaseUrl(raw);
  if (!url) {
    throw new ByokClientError('CORS_OR_NETWORK', 'API Base URL 无效', '请填写不带凭据、查询参数或锚点的 HTTP(S) 地址。');
  }
  const directOnly = isLocalOrPrivateUrl(url.href);
  const key = config.apiKey.trim();
  if (!key && !directOnly && protocol !== 'ollama-chat') {
    throw new ByokClientError('MISSING_KEY', '尚未填写模型 API Key', '请在模型配置中填入 API Key，或选择本地 Ollama。');
  }
  const optedIn = config.allowCloudProxyFallback === true;
  const consentTarget = buildByokTargetIdentity(protocol, raw);
  const basePath = normalizeByokBasePath(url.pathname);
  let baseUrl = `${url.origin}${basePath}`;
  let modelsPath = '/models';
  if (protocol === 'ollama-chat') {
    modelsPath = '/api/tags';
    baseUrl = baseUrl.replace(/\/v1$/, '');
  } else if (protocol === 'gemini-generate-content') {
    // The cloud relay allowlists Gemini routes with /v1beta in the request path.
    if (basePath.endsWith('/v1beta')) {
      baseUrl = baseUrl.slice(0, -'/v1beta'.length);
      modelsPath = '/v1beta/models';
    } else if (!/\/v\d+(?:(?:alpha|beta)\d*)?(?:\/|$)/i.test(basePath)) {
      modelsPath = '/v1beta/models';
    }
  }

  const auth: Record<string, string> = {};
  if (protocol === 'anthropic-messages') {
    auth['anthropic-version'] = '2023-06-01';
    if (key) auth['x-api-key'] = key;
  } else if (protocol === 'gemini-generate-content') {
    if (key) auth['x-goog-api-key'] = key;
  } else if (key) {
    auth.authorization = `Bearer ${key}`;
  }
  const canUseCloudProxyFallback = () => !directOnly && optedIn && config.allowCloudProxyFallback === true &&
    consentTarget === buildByokTargetIdentity(config.protocol, config.baseUrl.trim() || (protocol === 'gemini-generate-content' ? GEMINI_BASE : ''));
  return { protocol, baseUrl, modelsPath, directOnly, canUseCloudProxyFallback, apiKey: key, auth };
}

async function fetchWithCorsProxyFallback(
  target: ByokTarget,
  path: string,
  fetchImpl: typeof fetch,
  { signal, payload, stream = false }: { signal?: AbortSignal; payload?: Record<string, unknown>; stream?: boolean } = {},
): Promise<Response> {
  const method = payload === undefined ? 'GET' : 'POST';
  const contentType = method === 'POST' ? { 'Content-Type': 'application/json' } : undefined;
  const accept = stream ? { Accept: 'text/event-stream, application/x-ndjson, application/json' } : undefined;
  const directBrowser = target.protocol === 'anthropic-messages' && typeof window !== 'undefined'
    ? { 'anthropic-dangerous-direct-browser-access': 'true' } : undefined;
  signal?.throwIfAborted();
  try {
    const direct = await fetchImpl(`${target.baseUrl}${path}`, {
      method, signal, redirect: 'error', credentials: 'omit',
      headers: { ...target.auth, ...contentType, ...accept, ...directBrowser },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    signal?.throwIfAborted();
    if (direct.type !== 'opaque' && direct.status !== 0) return direct;
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) throw err;
  }
  signal?.throwIfAborted();
  if (target.directOnly) throw networkError(target);
  if (!target.canUseCloudProxyFallback()) {
    throw new ByokClientError('CORS_OR_NETWORK', '无法直连模型端点，云中继未启用。',
      '请检查 Base URL、网络及跨域设置。确认信任该 HTTPS 端点后，可显式开启云中继。');
  }
  if (target.baseUrl.startsWith('http:')) throw httpsRequiredError();
  const relayed = await fetchImpl('/api/byok-proxy', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...accept }, signal,
    body: JSON.stringify({ baseUrl: target.baseUrl, path, method, headers: target.auth, payload, stream }),
  });
  signal?.throwIfAborted();
  return relayed;
}

function makeRequestSignal(timeout: AbortSignal, signal?: AbortSignal): AbortSignal {
  return signal ? AbortSignal.any([timeout, signal]) : timeout;
}

function errorName(error: unknown): unknown {
  return error && typeof error === 'object' && 'name' in error ? error.name : undefined;
}

function isAbortError(error: unknown): boolean {
  const name = errorName(error);
  return name === 'AbortError' || name === 'TimeoutError';
}

function networkError(target: ByokTarget, signal?: AbortSignal, cause?: unknown): ByokClientError {
  const interruption = signal?.aborted ? signal.reason as unknown : cause;
  if (errorName(interruption) === 'TimeoutError') {
    return new ByokClientError('TIMEOUT', '模型请求超时', '请稍后重试，或缩短输入内容。');
  }
  if (signal?.aborted || isAbortError(interruption)) {
    return new ByokClientError('CANCELLED', '模型请求已取消', '如需继续，请重新发起请求。');
  }
  const localHint = target.protocol === 'ollama-chat'
    ? '请确认 Ollama 地址和端口、服务已启动，并配置 OLLAMA_ORIGINS=*（建议仅允许本站来源）。'
    : '请检查本地地址、端口和跨域（CORS）配置。';
  return new ByokClientError(
    'CORS_OR_NETWORK',
    target.directOnly ? `无法直连模型。${localHint}` : '未能完成模型请求',
    target.directOnly ? localHint : '请检查 Base URL、网络连通性及服务商的跨域设置。',
  );
}

function httpsRequiredError(): ByokClientError {
  return new ByokClientError('HTTPS_REQUIRED', '云中继仅允许 HTTPS 上游', '请填写可信的 HTTPS Base URL。本地 Ollama 请使用浏览器直连。');
}

function discardResponseBody(response: Response): void {
  void response.body?.cancel?.().catch(() => {});
}

function responseTooLargeError(): ByokClientError {
  return new ByokClientError('UPSTREAM_ERROR', '模型响应超过 4 MiB，已停止读取', '请减少请求输出长度后重试。', {
    incompleteReason: 'response_too_large',
    upstreamMessage: 'The response exceeded 4 MiB. Reduce the requested output length and try again.',
  });
}

async function* readByokResponseChunks(response: Response, signal: AbortSignal): AsyncGenerator<Uint8Array> {
  if (Number(response.headers?.get?.('content-length')) > MAX_BYOK_RESPONSE_BYTES) {
    discardResponseBody(response);
    throw responseTooLargeError();
  }
  const reader = response.body?.getReader();
  if (!reader) return;
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  let totalBytes = 0;
  let eof = false;
  try {
    while (!eof) {
      signal.throwIfAborted();
      const chunk = await reader.read();
      signal.throwIfAborted();
      if (chunk.done) {
        eof = true;
        break;
      }
      totalBytes += chunk.value.byteLength;
      if (totalBytes > MAX_BYOK_RESPONSE_BYTES) throw responseTooLargeError();
      yield chunk.value;
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    if (!eof) cancel();
    reader.releaseLock();
  }
}

async function readByokResponseText(response: Response, signal: AbortSignal): Promise<string> {
  const decoder = new TextDecoder();
  let text = '';
  for await (const chunk of readByokResponseChunks(response, signal)) {
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

async function readByokResponseJson(response: Response, signal: AbortSignal): Promise<unknown> {
  // Legacy injected fetch implementations can supply pre-parsed data without a Fetch body.
  if (response.body === undefined) return response.json() as Promise<unknown>;
  return JSON.parse(await readByokResponseText(response, signal)) as unknown;
}

async function readErrorPrefix(response: Response, signal: AbortSignal): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const bytes = new Uint8Array(600);
  let size = 0;
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    while (size < bytes.length) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value.subarray(0, bytes.length - size);
      bytes.set(chunk, size);
      size += chunk.length;
    }
  } catch {
    signal.throwIfAborted();
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
  signal.throwIfAborted();
  return new TextDecoder().decode(bytes.subarray(0, size));
}

interface UpstreamDiagnostic { message: string; code?: string; param?: string }

function sanitizeUpstreamMessage(message: string, apiKey: string): string {
  const plain = message.replace(/[\p{Cf}]/gu, '');
  const text = apiKey ? plain.replaceAll(apiKey, '[已隐藏]') : plain;
  return text
    .replace(/["']?\brequest[ _-]*id\b["']?\s*[:=]?\s*(?:"[^"]*"|'[^']*'|[\w.:-]+)/gi, '')
    .replace(/\bBearer\s+[^\s,;"']+/gi, 'Bearer [已隐藏]')
    .replace(/\b(?:sk[-_]|gsk_|xai-|AIza)[\w.*…•=-]+/gi, '[已隐藏]')
    .replace(/\b(?:api[ _-]?key|access[ _-]?token|authorization)["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;)]+)/gi, '[凭据已隐藏]')
    .replace(/<[^<>]*>/g, '')
    .replace(/[\p{Cc}]/gu, ' ')
    .replace(/\(\s*\)|\[\s*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);
}

async function readUpstreamDiagnostic(response: Response, target: ByokTarget, signal: AbortSignal): Promise<UpstreamDiagnostic> {
  const prefix = await readErrorPrefix(response, signal);
  type ErrorEnvelope = { code?: unknown; error?: { message?: unknown; code?: unknown; param?: unknown } | string };
  let envelope: ErrorEnvelope | null = null;
  try { envelope = JSON.parse(prefix) as ErrorEnvelope | null; }
  catch { /* A bounded read can stop after the message but before the enclosing object. */ }
  const error = typeof envelope?.error === 'object' ? envelope.error : undefined;
  const code = error?.code ?? envelope?.code;
  let message: unknown = error?.message ?? (typeof envelope?.error === 'string' ? envelope.error : undefined);
  if (!envelope) {
    const completeMessage = /"error"\s*:\s*\{\s*"message"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(prefix)?.[1];
    if (completeMessage) {
      try { message = JSON.parse(completeMessage) as unknown; } catch { /* malformed JSON string */ }
    }
  }
  return {
    message: typeof message === 'string' ? sanitizeUpstreamMessage(message, target.apiKey) : '',
    code: typeof code === 'string' ? code : undefined,
    param: typeof error?.param === 'string' ? error.param : undefined,
  };
}

function isModelRejection(diagnostic: UpstreamDiagnostic): boolean {
  return diagnostic.param === 'model' || /^(?:model_not_(?:found|exist|supported)|invalid_model|unsupported_model)$/i.test(diagnostic.code ?? '') ||
    /\b(?:invalid|unknown|unsupported) model\b|\bmodel\b(?:\s+(?:id|name))?(?:\s+(?:["'`][^"'`]+["'`]|[\w./:-]+))?\s+(?:is\s+)?(?:invalid|not (?:found|supported|available|exist)|does not exist)\b|模型.{0,36}(?:无效|不存在)|不支持该?模型/i.test(diagnostic.message);
}

const OPTIONAL_FIELDS = ['response_format', 'responseMimeType', 'seed', 'thinking', 'temperature', 'top_p'] as const;
const MAX_OPTIONAL_FIELD_RETRIES = 3;

function rejectedOptionalFields(diagnostic: UpstreamDiagnostic, protocol: CanonicalByokProtocol): (typeof OPTIONAL_FIELDS)[number][] {
  if (diagnostic.code === 'HTTPS_REQUIRED' || isModelRejection(diagnostic)) return [];
  const rejected = 'unsupported|unknown|unrecognized|unexpected|invalid|not (?:supported|allowed|recognized|accepted|permitted)|extra inputs|不支持|不允许|无效|无法识别';
  const label = '(?:parameters?|arguments?|fields?|options?|values?|types?)';
  const name = '["\'`]?\\b[A-Za-z_]\\w*(?:\\.[A-Za-z_]\\w*)*["\'`]?';
  const separator = '(?:\\s*[,/，、]\\s*(?:(?:and|or)\\s+)?|\\s+(?:and|or)\\s+)';
  const list = `${name}(?:${separator}${name})*`;
  const before = `(?:${rejected}|does not support)\\s*(?:(?:the|this|of)\\s+)?(?:(?:request\\s+)?${label}\\b\\s*(?:(?:supplied|provided)\\s*)?)?[:=]?\\s*\\[?\\s*(${list})`;
  const after = `(${list})(?:\\s*\\])?(?:\\s+${label})?\\s+(?:(?:is|are|was|were)\\s+)?(?:${rejected})`;
  const names = Array.from(diagnostic.message.matchAll(new RegExp(`${before}|${after}`, 'gi')), (match) => match[1] ?? match[2]);
  if (diagnostic.param && new RegExp(rejected, 'i').test(`${diagnostic.message} ${diagnostic.code ?? ''}`.replace(/_/g, ' '))) {
    names.push(diagnostic.param);
  }
  return OPTIONAL_FIELDS.filter((field) => {
    if (field === 'responseMimeType') {
      return protocol === 'gemini-generate-content' &&
        /\b(?:responseMimeType|response_mime_type|json\s+mode)\b/i.test(`${diagnostic.param ?? ''} ${diagnostic.message}`);
    }
    let aliases: string = field;
    if (field === 'response_format') aliases = protocol === 'openai-responses' ? 'response_format|json_object|text\\.format' : 'response_format|json_object';
    if (field === 'top_p' && protocol === 'gemini-generate-content') aliases = 'top_p|topP';
    const pattern = new RegExp(`\\b(?:${aliases})\\b`, 'i');
    return names.some((param) => pattern.test(param));
  });
}

function removeRejectedOptionalFields(payload: Record<string, unknown>, diagnostic: UpstreamDiagnostic, protocol: CanonicalByokProtocol): boolean {
  const sampler = (protocol === 'gemini-generate-content' ? payload.generationConfig
    : protocol === 'ollama-chat' ? payload.options : payload) as Record<string, unknown>;
  let removed = false;
  for (const field of rejectedOptionalFields(diagnostic, protocol)) {
    const options = field === 'temperature' || field === 'top_p' || field === 'seed' || field === 'responseMimeType'
      ? sampler : payload;
    const key = field === 'response_format' && protocol === 'openai-responses' ? 'text'
      : field === 'top_p' && protocol === 'gemini-generate-content' ? 'topP' : field;
    if (options && typeof options === 'object' && Object.hasOwn(options, key)) {
      delete options[key];
      removed = true;
    }
  }
  return removed;
}

async function throwMappedHttpError(
  response: Response, target: ByokTarget, signal: AbortSignal, knownDiagnostic?: UpstreamDiagnostic,
): Promise<never> {
  const { status } = response;
  const diagnostic = [400, 404, 422].includes(status)
    ? knownDiagnostic ?? await readUpstreamDiagnostic(response, target, signal)
    : undefined;
  if (!diagnostic) discardResponseBody(response);
  signal.throwIfAborted();
  if (diagnostic?.code === 'HTTPS_REQUIRED') throw httpsRequiredError();
  if (status === 403 && target.directOnly) throw networkError(target);
  if (status === 401 || status === 403) {
    throw new ByokClientError('AUTH_FAILED', `模型鉴权失败 (HTTP ${status})`, '请检查 API Key、额度与协议。');
  }
  if (status === 429) {
    throw new ByokClientError('RATE_LIMIT', '模型调用触发速率或配额限制 (HTTP 429)', '请稍候片刻重试。');
  }
  const upstreamMessage = diagnostic?.message;
  const details = upstreamMessage ? { upstreamMessage } : undefined;
  if (diagnostic && isModelRejection(diagnostic)) {
    throw new ByokClientError('MODEL_INVALID', `模型 ID 无效或不受支持 (HTTP ${status})`,
      upstreamMessage || '请拉取可用模型列表并核对模型 ID。', details);
  }
  throw new ByokClientError('UPSTREAM_ERROR', `上游模型服务返回异常 (HTTP ${status})`,
    upstreamMessage || '请核对协议、模型 ID 和服务商设置。', details);
}

export async function fetchAvailableByokModels(
  config: ByokConnectionConfig,
  fetchImpl: typeof fetch = fetch,
  externalSignal?: AbortSignal,
): Promise<string[]> {
  const target = prepareTarget(config);
  const { protocol } = target;
  const signal = makeRequestSignal(AbortSignal.timeout(15_000), externalSignal);
  try {
    const response = await fetchWithCorsProxyFallback(target, target.modelsPath, fetchImpl, { signal });
    signal.throwIfAborted();
    if (!response.ok) {
      if (protocol === 'anthropic-messages' && [404, 405, 501].includes(response.status)) {
        await response.body?.cancel?.().catch(() => {});
        return [...CLAUDE_MODELS];
      }
      await throwMappedHttpError(response, target, signal);
    }
    const json = await readByokResponseJson(response, signal) as {
      data?: Array<{ id?: string }>;
      models?: Array<{ name?: string; model?: string; supportedGenerationMethods?: string[] }>;
    };
    signal.throwIfAborted();
    const names = protocol === 'gemini-generate-content' || protocol === 'ollama-chat'
      ? (json.models ?? [])
          .filter((m) => protocol !== 'gemini-generate-content' || !m.supportedGenerationMethods || m.supportedGenerationMethods.includes('generateContent'))
          .map((m) => (m.name || m.model || '').replace(/^models\//, ''))
      : (json.data ?? []).map((m) => m.id || '');
    const unique = [...new Set(names.filter(Boolean))].sort();
    if (unique.length > 0) return unique;
    if (protocol === 'anthropic-messages') return [...CLAUDE_MODELS];
    throw new ByokClientError(
      'UPSTREAM_ERROR', '未读取到可用模型',
      protocol === 'ollama-chat' ? '请先使用 ollama pull 下载模型后再刷新列表。' : '请确认服务商返回了可用模型，或手动填入模型 ID。',
    );
  } catch (err) {
    if (signal.aborted) throw networkError(target, signal, err);
    if (err instanceof ByokClientError) throw err;
    if (errorName(err) === 'SyntaxError') throw invalidJsonError();
    throw networkError(target, signal, err);
  }
}

async function requestModel(
  target: ByokTarget, rawModel: string, req: StructuredLlmRequest, seed: number, stream: boolean,
  signal: AbortSignal, fetchImpl: typeof fetch, retryBadRequest = true,
): Promise<Response> {
  const { protocol } = target;
  let model = rawModel.trim();
  let path: string = BYOK_PROTOCOL_METADATA[protocol].endpoint;
  if (protocol === 'gemini-generate-content') {
    model = model.replace(/^models\//, '');
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(model)) {
      throw new ByokClientError('MODEL_INVALID', 'Gemini 模型 ID 无效', '请选择可用模型或填入有效的模型 ID。');
    }
    path = `${target.modelsPath}/${model}:${stream ? 'streamGenerateContent?alt=sse' : 'generateContent'}`;
  }
  const payload = buildModelPayload(protocol, model, req, seed, stream, isOfficialDeepSeekEndpoint(target.baseUrl));
  const send = (body: Record<string, unknown>) => fetchWithCorsProxyFallback(target, path, fetchImpl, { signal, stream, payload: body });
  let response = await send(payload);
  for (let retries = 0; retryBadRequest && response.status === 400; retries++) {
    const diagnostic = await readUpstreamDiagnostic(response, target, signal);
    if (retries >= MAX_OPTIONAL_FIELD_RETRIES || !removeRejectedOptionalFields(payload, diagnostic, protocol)) {
      return throwMappedHttpError(response, target, signal, diagnostic);
    }
    response = await send(payload);
  }
  return response;
}

export function invokeByokModel(
  config: ByokConfig,
  req: StructuredLlmRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<StructuredLlmResponse> {
  return runModel(config, req, fetchImpl);
}

export interface StreamLlmDelta {
  content?: string;
  reasoningContent?: string;
  raw?: unknown;
}

export interface StreamLlmCallbacks {
  onToken: (token: string, accumulated: string) => void;
  onDelta?: (delta: StreamLlmDelta) => void;
}

function invalidJsonError(incompleteReason?: string): ByokClientError {
  return new ByokClientError('INVALID_JSON', '模型返回的 JSON 无法解析', '请重试并确认模型支持 JSON 输出。',
    incompleteReason ? { incompleteReason } : undefined);
}

function providerStreamError(incompleteReason?: string, blockedReason?: string): ByokClientError {
  const safeReason = (reason: string, fallback: string) => /^[\w.-]{1,64}$/.test(reason) ? reason : fallback;
  if (blockedReason) {
    const reason = safeReason(blockedReason, 'blocked');
    return new ByokClientError('CONTENT_BLOCKED', `模型服务拦截了生成（${reason}）`, '请核对输入与服务商的内容政策。', { blockedReason: reason });
  }
  if (incompleteReason) {
    const reason = safeReason(incompleteReason, 'incomplete');
    const details = { incompleteReason: reason };
    if (['length', 'max_tokens', 'max_output_tokens', 'MAX_TOKENS'].includes(reason)) {
      return new ByokClientError('OUTPUT_TRUNCATED', '模型输出超出单次上限', '请重试或缩短输入内容。', details);
    }
    if (reason === 'empty_output') {
      return new ByokClientError('EMPTY_RESPONSE', '模型未返回正文', '请重试并检查模型是否支持当前请求。', details);
    }
    return new ByokClientError('INCOMPLETE_RESPONSE', `模型未正常完成生成（${reason}）`, '请重试并检查模型状态。', details);
  }
  return new ByokClientError('UPSTREAM_ERROR', '模型未完成生成', '请检查模型与账户状态后重试。');
}

async function readModelReply(
  response: Response, protocol: CanonicalByokProtocol, model: string, signal: AbortSignal,
  callbacks?: StreamLlmCallbacks,
): Promise<{ rawText: string; modelUsed: string }> {
  let rawText = '';
  let modelUsed = model;
  let completed = false;
  const emit = (data: ProviderReply, event = '', streaming = false) => {
    if (event === 'error') throw providerStreamError();
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw providerStreamError('invalid_reply');
    const reply = getModelReply(protocol, data, event, streaming);
    if (reply.failed) throw providerStreamError(reply.incompleteReason, reply.blockedReason);
    if (!streaming && !reply.done) throw providerStreamError('missing_terminal');
    if (reply.model) modelUsed = reply.model;
    let content = reply.text;
    if (protocol === 'openai-responses' && reply.done && rawText && content) {
      if (content.startsWith(rawText)) content = content.slice(rawText.length);
      else rawText = ''; // The terminal response is authoritative if it differs from the deltas.
    }
    if (content) {
      rawText += content;
      callbacks?.onToken(content, rawText);
    }
    if (content || reply.reasoning) {
      callbacks?.onDelta?.({ content: content || undefined, reasoningContent: reply.reasoning, raw: data });
    }
    completed ||= reply.done;
    return completed;
  };
  const finish = () => {
    if (!completed) throw providerStreamError('missing_terminal');
    if (!rawText.trim()) throw providerStreamError('empty_output');
    return { rawText, modelUsed };
  };
  const parse = (text: string): ProviderReply => {
    try { return JSON.parse(text) as ProviderReply; }
    catch { throw invalidJsonError('invalid_frame'); }
  };

  let event = '';
  let data: string[] = [];
  const frame = () => {
    const text = data.join('\n').trim();
    data = [];
    const name = event;
    event = '';
    if (name === 'error') throw providerStreamError();
    if (text === '[DONE]') {
      if (protocol !== 'openai-chat-completions') throw providerStreamError('missing_terminal');
      completed = true;
      return true;
    }
    if (!text) {
      return false;
    }
    return emit(parse(text), name, true);
  };
  const lineParser = (ndjson: boolean) => (line: string) => {
    const clean = line.trim();
    if (ndjson) return clean ? emit(parse(clean), '', true) : false;
    if (!clean) return frame();
    if (clean.startsWith('event:')) {
      if (data.length && frame()) return true;
      event = clean.slice(6).trim();
    } else if (clean.startsWith('data:')) {
      // Some compatible gateways delimit complete JSON events with a single newline.
      if (data.length) {
        let complete = false;
        try { JSON.parse(data.join('\n')); complete = true; } catch { /* SSE multiline frame. */ }
        complete ||= data.length === 1 && data[0] === '[DONE]';
        if (complete && frame()) return true;
      }
      data.push(clean.slice(5).trimStart());
    }
    return false;
  };

  const contentType = response.headers?.get?.('content-type') ?? '';
  const ndjson = protocol === 'ollama-chat' && /ndjson/i.test(contentType);
  const sse = /text\/event-stream/i.test(contentType);
  if ((ndjson || sse) && response.body?.getReader) {
    const decoder = new TextDecoder();
    const onLine = lineParser(ndjson);
    let buffer = '';
    try {
      let done = false;
      for await (const chunk of readByokResponseChunks(response, signal)) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';
        done = lines.some(onLine);
        if (done) break;
      }
      if (!done && !onLine(buffer + decoder.decode())) frame();
    } catch (err) {
      if (err instanceof ByokClientError || signal.aborted) throw err;
      throw providerStreamError('stream_interrupted');
    }
  } else if (response.body === undefined || (!callbacks && !sse && !ndjson)) {
    emit(await readByokResponseJson(response, signal) as ProviderReply);
  } else {
    const text = (await readByokResponseText(response, signal)).trim();
    if (sse || /^(data:|:|event:)/.test(text) || ndjson) {
      if (!text.split(/\r?\n/).some(lineParser(ndjson))) frame();
    } else {
      let json: ProviderReply | undefined;
      try { json = JSON.parse(text) as ProviderReply; } catch (err) {
        if (protocol !== 'ollama-chat') throw err;
        text.split(/\r?\n/).some(lineParser(true));
      }
      if (json !== undefined) emit(json);
    }
  }
  return finish();
}

async function runModel(
  config: ByokConfig, req: StructuredLlmRequest, fetchImpl: typeof fetch, callbacks?: StreamLlmCallbacks,
): Promise<StructuredLlmResponse> {
  const target = prepareTarget(config);
  const seed = computeDeterministicHash(req.deterministicSeedInput) % 2147483647;
  const startedAt = performance.now();
  const signal = makeRequestSignal(AbortSignal.timeout(req.timeoutMs ?? (callbacks ? 90_000 : 60_000)), req.signal);
  try {
    const response = await requestModel(target, config.model, req, seed, Boolean(callbacks), signal, fetchImpl);
    if (!response.ok) await throwMappedHttpError(response, target, signal);
    const reply = await readModelReply(response, target.protocol, config.model, signal, callbacks);
    signal.throwIfAborted();
    return { ...reply, seedUsed: seed, latencyMs: Math.round(performance.now() - startedAt) };
  } catch (err) {
    if (signal.aborted) throw networkError(target, signal, err);
    if (err instanceof ByokClientError) throw err;
    if (errorName(err) === 'SyntaxError') throw invalidJsonError();
    throw networkError(target, signal, err);
  }
}

export function invokeByokModelStream(
  config: ByokConfig,
  req: StructuredLlmRequest,
  callbacks: StreamLlmCallbacks,
  fetchImpl: typeof fetch = fetch,
): Promise<StructuredLlmResponse> {
  return runModel(config, req, fetchImpl, callbacks);
}

export async function testByokConnection(
  config: ByokConfig,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<{ ok: boolean; latencyMs: number; modelEcho: string }> {
  const res = await invokeByokModel(
    config,
    {
      systemPrompt: 'You are a connectivity probe. Reply with exact JSON: {"ok":true}',
      userPrompt: 'Return {"ok":true}',
      deterministicSeedInput: 'connectivity-probe-v1',
      jsonMode: true,
      maxTokens: 96,
      signal,
    },
    fetchImpl
  );
  const payload = extractBalancedJsonObject(res.rawText, {
    allowDeepSeekControlTokenStrip: isOfficialDeepSeekEndpoint(config.baseUrl),
  });
  if (!payload) throw invalidJsonError();
  return {
    ok: payload.ok === true,
    latencyMs: res.latencyMs,
    modelEcho: res.modelUsed,
  };
}
