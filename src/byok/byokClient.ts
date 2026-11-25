import { ResumeDocument, computeDeterministicHash } from '../core/resumeSchema';
import { buildModelPayload, getModelReply, type ProviderReply } from './byokProtocols';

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

const OPENAI_BASE = 'https://api.openai.com/v1';
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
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
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek 深度求索',
    vendorGroup: 'domestic',
    protocol: 'openai-chat-completions',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-v4.1-flash',
    modelSuggestions: ['deepseek-v4.1-flash', 'deepseek-chat', 'deepseek-reasoner', 'deepseek-v4-pro'],
    keyPlaceholder: 'sk-…',
    docsHint: 'DeepSeek V4.1 Flash / V4 Pro，支持视觉直读与 1M 上下文。',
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
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-v4.1-flash',
  persistenceMode: 'session-only',
  visionOverride: 'auto',
  allowCloudProxyFallback: false,
};

const STORAGE_KEY_META = 'rmp_byok_meta_v1';
const STORAGE_KEY_SECRET = 'rmp_byok_secret_v1';
const STORAGE_KEY_VISION_CACHE = 'rmp_byok_vision_probe_v2';
const VISION_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const TINY_TRANSPARENT_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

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
    return {
      presetId: preset.id,
      protocol,
      baseUrl,
      model: typeof meta.model === 'string' && meta.model.trim() ? meta.model.trim() : preset.defaultModel,
      persistenceMode: mode,
      visionOverride: normalizeVisionOverride(meta.visionOverride),
      allowCloudProxyFallback: Boolean(currentTarget && meta.allowCloudProxyFallback === true && meta.cloudProxyFallbackTarget === currentTarget),
      apiKey: readBoundApiKey(storage.getItem(STORAGE_KEY_SECRET), currentTarget),
    };
  } catch {
    return DEFAULT_BYOK_CONFIG;
  }
}

export function saveByokConfig(config: ByokConfig): void {
  const { apiKey, ...restMeta } = config;
  const meta = {
    ...restMeta,
    protocol: normalizeByokProtocol(restMeta.protocol),
    visionOverride: normalizeVisionOverride(restMeta.visionOverride),
    allowCloudProxyFallback: restMeta.allowCloudProxyFallback === true,
  };
  const target = buildByokTargetIdentity(meta.protocol, meta.baseUrl);
  localStorage.setItem(STORAGE_KEY_META, JSON.stringify({
    ...meta,
    cloudProxyFallbackTarget: meta.allowCloudProxyFallback && target ? target : undefined,
  }));
  const persistent = config.persistenceMode === 'local-persistent';
  const storage = persistent ? localStorage : sessionStorage;
  const otherStorage = persistent ? sessionStorage : localStorage;
  otherStorage.removeItem(STORAGE_KEY_SECRET);
  if (apiKey && target) {
    storage.setItem(STORAGE_KEY_SECRET, JSON.stringify({ v: 1, target, apiKey }));
  } else {
    storage.removeItem(STORAGE_KEY_SECRET);
  }
}

export function clearStoredApiKey(): void {
  localStorage.removeItem(STORAGE_KEY_SECRET);
  sessionStorage.removeItem(STORAGE_KEY_SECRET);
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
  const model = config.model.toLowerCase();
  return /(qwen.*vl|vl|vision|qvq|glm-4v|glm-4\.5v|glm-5v|kimi-k2\.5|gpt-4o|gpt-4\.1|claude-3|claude-4|gemini|deepseek-v4\.1)/i.test(
    model
  );
}

export type VisionProbeSource = 'user-override' | 'cache' | 'live-probe' | 'heuristic-fallback';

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
  /(image_url|image\s+input|vision|multimodal|does\s+not\s+support\s+image|unsupported\s+(?:content|media|image)|invalid\s+(?:image|content\s+type)|not\s+a\s+multimodal|expected\s+a\s+string|content.*must\s+be\s+a\s+string|不支持(?:图片|图像|视觉|多模态))/i;

/**
 * Three-tier vision capability probe:
 * 1) Explicit user override (`visionOverride`: supported / text-only)
 * 2) 7-day local cache keyed by `baseUrl + model`
 * 3) Live probe with a 1x1 transparent PNG and `max_tokens: 1` (never negative-caches 429/5xx/network errors)
 * Falls back to `isLikelyVisionModel` regex heuristic when probe is inconclusive or offline.
 */
export async function probeVisionCapability(
  config: ByokConfig,
  fetchImpl: typeof fetch = fetch,
  options?: { nowMs?: number; bypassCache?: boolean; signal?: AbortSignal }
): Promise<VisionCapabilityResult> {
  const nowMs = options?.nowMs ?? Date.now();
  const override = normalizeVisionOverride(config.visionOverride);

  if (override === 'supported') {
    return {
      supported: true,
      source: 'user-override',
      checkedAt: nowMs,
      cached: false,
      reason: '已按用户手动覆盖设为支持视觉多模态',
    };
  }
  if (override === 'text-only') {
    return {
      supported: false,
      source: 'user-override',
      checkedAt: nowMs,
      cached: false,
      reason: '已按用户手动覆盖设为纯文本模式',
    };
  }

  const cacheKey = buildVisionCacheKey(config);
  if (cacheKey && !options?.bypassCache) {
    const cached = readVisionCacheEntry(cacheKey, nowMs);
    if (cached) {
      return {
        supported: cached.supported,
        source: 'cache',
        checkedAt: cached.checkedAt,
        cached: true,
        reason: cached.reason,
      };
    }
  }

  try {
    const target = prepareTarget(config);
    const probe = {
      systemPrompt: '', userPrompt: 'ok', deterministicSeedInput: 'vision-probe', maxTokens: 1,
      images: [{ mimeType: 'image/png' as const, base64: TINY_TRANSPARENT_PNG_BASE64 }],
    };
    const signal = makeRequestSignal(AbortSignal.timeout(15_000), options?.signal);
    const response = await requestModel(target, config.model, probe, 0, false, signal, fetchImpl, false);

    if (response.ok) {
      const reason = '实测 1x1 PNG 探测通过，模型支持视觉多模态';
      if (cacheKey) writeVisionCacheEntry(cacheKey, { supported: true, checkedAt: nowMs, reason });
      return {
        supported: true,
        source: 'live-probe',
        checkedAt: nowMs,
        cached: Boolean(cacheKey),
        reason,
      };
    }

    if (response.status === 400 || response.status === 422) {
      let detail = '';
      try {
        detail = (await response.text()).slice(0, 600);
      } catch {
        detail = '';
      }
      signal.throwIfAborted();
      if (VISION_UNSUPPORTED_ERROR_PATTERN.test(detail)) {
        const reason = `实测返回 HTTP ${response.status} 且提示不支持图片/多模态输入`;
        if (cacheKey) writeVisionCacheEntry(cacheKey, { supported: false, checkedAt: nowMs, reason });
        return {
          supported: false,
          source: 'live-probe',
          checkedAt: nowMs,
          cached: Boolean(cacheKey),
          reason,
          httpStatus: response.status,
        };
      }
      return {
        supported: isLikelyVisionModel(config),
        source: 'heuristic-fallback',
        checkedAt: nowMs,
        cached: false,
        reason: `实测返回 HTTP ${response.status} 但未明确指向多模态限制，不写入负缓存`,
        httpStatus: response.status,
      };
    }

    // 429 / 5xx / 401 / 403 must never poison the 7-day cache
    return {
      supported: isLikelyVisionModel(config),
      source: 'heuristic-fallback',
      checkedAt: nowMs,
      cached: false,
      reason: `实测遇临时状态 HTTP ${response.status}，不写入负缓存，按默认启发式提示`,
      httpStatus: response.status,
    };
  } catch {
    return {
      supported: isLikelyVisionModel(config),
      source: 'heuristic-fallback',
      checkedAt: nowMs,
      cached: false,
      reason: '网络或超时导致视觉探测未完成，不写入负缓存，按默认启发式提示',
    };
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
      'HTTPS_REQUIRED' | 'INCOMPLETE_RESPONSE' | 'CONTENT_BLOCKED',
    message: string,
    public readonly actionableFix: string,
    public readonly details?: { incompleteReason?: string; blockedReason?: string },
  ) {
    super(message);
    this.name = 'ByokClientError';
  }
}

interface ByokTarget {
  protocol: CanonicalByokProtocol;
  baseUrl: string;
  directOnly: boolean;
  canUseCloudProxyFallback: () => boolean;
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
  const directOnly = protocol === 'ollama-chat' || isLocalOrPrivateUrl(url.href);
  const key = config.apiKey.trim();
  if (!key && !directOnly) {
    throw new ByokClientError('MISSING_KEY', '尚未填写模型 API Key', '请在模型配置中填入 API Key，或选择本地 Ollama。');
  }
  const officialPreset = isVerifiedOfficialPublicPresetEndpoint(protocol, raw);
  const optedIn = config.allowCloudProxyFallback === true;
  let baseUrl = `${url.origin}${normalizeByokBasePath(url.pathname)}`;
  if (protocol === 'ollama-chat') baseUrl = baseUrl.replace(/\/v1$/, '');
  if (protocol === 'gemini-generate-content') baseUrl = baseUrl.replace(/\/v1beta$/, '');

  const auth: Record<string, string> = {};
  if (protocol === 'anthropic-messages') {
    auth['anthropic-version'] = '2023-06-01';
    if (key) auth['x-api-key'] = key;
  } else if (protocol === 'gemini-generate-content') {
    if (key) auth['x-goog-api-key'] = key;
  } else if (key) {
    auth.authorization = `Bearer ${key}`;
  }
  const canUseCloudProxyFallback = () => !directOnly &&
    (officialPreset || (optedIn && config.allowCloudProxyFallback === true));
  return { protocol, baseUrl, directOnly, canUseCloudProxyFallback, auth };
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
    if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) throw err;
  }
  signal?.throwIfAborted();
  if (target.directOnly) throw networkError(target);
  if (target.baseUrl.startsWith('http:')) throw httpsRequiredError();
  if (!target.canUseCloudProxyFallback()) {
    throw new ByokClientError('CORS_OR_NETWORK', '无法直连自定义端点，云中继未启用。',
      '请检查 Base URL、网络及跨域设置；确认信任该端点后，可显式开启云中继。');
  }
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

function networkError(target: ByokTarget, cancelled = false): ByokClientError {
  const localHint = target.protocol === 'ollama-chat'
    ? '请确认 Ollama 地址和端口、服务已启动，并配置 OLLAMA_ORIGINS=*（建议仅允许本站来源）。'
    : '请检查本地地址、端口和跨域（CORS）配置。';
  return new ByokClientError(
    'CORS_OR_NETWORK',
    cancelled ? '模型请求超时或已取消' : target.directOnly ? `无法直连模型，不会回退云中继。${localHint}` : '未能完成模型请求',
    target.directOnly ? localHint : '请检查 Base URL、网络连通性及服务商的跨域设置。',
  );
}

function httpsRequiredError(): ByokClientError {
  return new ByokClientError('HTTPS_REQUIRED', '云中继仅允许 HTTPS 上游', '请填写可信的 HTTPS Base URL；本地 Ollama 请使用浏览器直连。');
}

async function rejectPlaintextRelay(response: Response): Promise<void> {
  if (response.status === 400 && response.headers?.get?.('content-type')?.includes('application/json')) {
    const error = await response.json().catch(() => null) as { code?: string } | null;
    if (error?.code === 'HTTPS_REQUIRED') throw httpsRequiredError();
  }
}

async function throwMappedHttpError(response: Response, target: ByokTarget): Promise<never> {
  await rejectPlaintextRelay(response);
  await response.body?.cancel?.().catch(() => {});
  if (response.status === 403 && target.directOnly) throw networkError(target);
  if (response.status === 401 || response.status === 403) {
    throw new ByokClientError('AUTH_FAILED', `模型鉴权失败 (HTTP ${response.status})`, '请检查 API Key、额度与协议。');
  }
  if (response.status === 429) {
    throw new ByokClientError('RATE_LIMIT', '模型调用触发速率或配额限制 (HTTP 429)', '请稍候片刻重试。');
  }
  throw new ByokClientError('UPSTREAM_ERROR', `上游模型服务返回异常 (HTTP ${response.status})`, '请核对协议、模型 ID 和服务商设置。');
}

export async function fetchAvailableByokModels(
  config: ByokConnectionConfig,
  fetchImpl: typeof fetch = fetch,
  externalSignal?: AbortSignal,
): Promise<string[]> {
  const target = prepareTarget(config);
  const { protocol } = target;
  const signal = makeRequestSignal(AbortSignal.timeout(15_000), externalSignal);
  const path = protocol === 'ollama-chat' ? '/api/tags' : protocol === 'gemini-generate-content' ? '/v1beta/models' : '/models';
  try {
    const response = await fetchWithCorsProxyFallback(target, path, fetchImpl, { signal });
    signal.throwIfAborted();
    if (!response.ok) {
      if (protocol === 'anthropic-messages' && [404, 405, 501].includes(response.status)) {
        await response.body?.cancel?.().catch(() => {});
        return [...CLAUDE_MODELS];
      }
      await throwMappedHttpError(response, target);
    }
    const json = await response.json() as {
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
    if (err instanceof ByokClientError) throw err;
    throw networkError(target, signal.aborted);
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
      throw new ByokClientError('UPSTREAM_ERROR', 'Gemini 模型 ID 无效', '请选择可用模型或填入有效的模型 ID。');
    }
    path = `/v1beta/models/${model}:${stream ? 'streamGenerateContent?alt=sse' : 'generateContent'}`;
  }
  const payload = buildModelPayload(protocol, model, req, seed, stream);
  const retryFields = protocol === 'openai-chat-completions' ? ['response_format', 'seed'] : ['text'];
  const send = (body: Record<string, unknown>) => fetchWithCorsProxyFallback(target, path, fetchImpl, { signal, stream, payload: body });
  const response = await send(payload);
  if (retryBadRequest && response.status === 400 && retryFields.some((key) => Object.hasOwn(payload, key))) {
    await rejectPlaintextRelay(response);
    if (!response.bodyUsed) await response.body?.cancel?.().catch(() => {});
    const fallback = { ...payload };
    for (const key of retryFields) delete fallback[key];
    return send(fallback);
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

function providerStreamError(incompleteReason?: string, blockedReason?: string): ByokClientError {
  const safeReason = (reason: string, fallback: string) => /^[\w.-]{1,64}$/.test(reason) ? reason : fallback;
  if (blockedReason) {
    const reason = safeReason(blockedReason, 'blocked');
    return new ByokClientError('CONTENT_BLOCKED', `模型服务拦截了生成（${reason}）`, '请核对输入与服务商的内容政策。', { blockedReason: reason });
  }
  if (incompleteReason) {
    const reason = safeReason(incompleteReason, 'incomplete');
    return new ByokClientError('INCOMPLETE_RESPONSE', `模型未正常完成生成（${reason}）`, '请重试；若达到输出上限，请减少输入或调整最大输出。', { incompleteReason: reason });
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
    catch { throw providerStreamError('invalid_frame'); }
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
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const onLine = lineParser(ndjson);
    let buffer = '';
    let eof = false;
    const cancel = () => { void reader.cancel().catch(() => {}); };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      let done = false;
      while (!done) {
        signal.throwIfAborted();
        const chunk = await reader.read();
        signal.throwIfAborted();
        if (chunk.done) { eof = true; break; }
        buffer += decoder.decode(chunk.value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';
        done = lines.some(onLine);
      }
      if (!done && !onLine(buffer + decoder.decode())) frame();
    } catch (err) {
      if (err instanceof ByokClientError || signal.aborted) throw err;
      throw providerStreamError('stream_interrupted');
    } finally {
      signal.removeEventListener('abort', cancel);
      if (!eof && !signal.aborted) await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  } else if (typeof response.text !== 'function' || (!callbacks && !sse && !ndjson)) {
    emit(await response.json() as ProviderReply);
  } else {
    const text = (await response.text()).trim();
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
    if (!response.ok) await throwMappedHttpError(response, target);
    const reply = await readModelReply(response, target.protocol, config.model, signal, callbacks);
    signal.throwIfAborted();
    return { ...reply, seedUsed: seed, latencyMs: Math.round(performance.now() - startedAt) };
  } catch (err) {
    if (err instanceof ByokClientError) throw err;
    throw networkError(target, signal.aborted);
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
      signal,
    },
    fetchImpl
  );
  return {
    ok: res.rawText.length > 0,
    latencyMs: res.latencyMs,
    modelEcho: res.modelUsed,
  };
}
