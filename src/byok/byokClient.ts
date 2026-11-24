import { ResumeDocument, computeDeterministicHash } from '../core/resumeSchema';

export type ProviderProtocol = 'openai-compatible' | 'ollama';

export type StoragePersistenceMode = 'session-only' | 'local-persistent';

export type VisionOverrideMode = 'auto' | 'supported' | 'text-only';

export interface ProviderPreset {
  id: string;
  name: string;
  vendorGroup: 'domestic' | 'gateway' | 'local';
  protocol: ProviderProtocol;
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
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek 深度求索',
    vendorGroup: 'domestic',
    protocol: 'openai-compatible',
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
    protocol: 'openai-compatible',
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
    protocol: 'openai-compatible',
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
    protocol: 'openai-compatible',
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
    protocol: 'openai-compatible',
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
    protocol: 'openai-compatible',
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
    id: 'openai-gateway',
    name: 'OpenAI 兼容网关',
    vendorGroup: 'gateway',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.1keyapi.com/v1',
    defaultModel: 'deepseek-v4.1-flash',
    modelSuggestions: ['deepseek-v4.1-flash', 'deepseek-v4-pro', 'qwen3.5-plus', 'kimi-k2.5'],
    keyPlaceholder: 'sk-…',
    docsHint: '支持国内外任意 OpenAI 兼容中转网关，自动出域代理绕过浏览器 CORS 拦截。',
  },
  {
    id: 'ollama',
    name: 'Ollama 本地模型',
    vendorGroup: 'local',
    protocol: 'ollama',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen3:14b',
    modelSuggestions: ['qwen3:14b', 'deepseek-r1:14b', 'llama3.3:8b'],
    keyPlaceholder: '本地免密可留空',
    docsHint: '本机离线推理（需配置环境变量 OLLAMA_ORIGINS=*）。',
  },
];

export const DEFAULT_BYOK_CONFIG: ByokConfig = {
  presetId: 'deepseek',
  protocol: 'openai-compatible',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-v4.1-flash',
  persistenceMode: 'session-only',
  visionOverride: 'auto',
};

const STORAGE_KEY_META = 'rmp_byok_meta_v1';
const STORAGE_KEY_SECRET = 'rmp_byok_secret_v1';
const STORAGE_KEY_VISION_CACHE = 'rmp_byok_vision_probe_v1';
const VISION_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const TINY_TRANSPARENT_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

function normalizeVisionOverride(raw: unknown): VisionOverrideMode {
  if (raw === 'supported' || raw === 'text-only') return raw;
  return 'auto';
}

export function loadByokConfig(): ByokConfig {
  try {
    const rawMeta = localStorage.getItem(STORAGE_KEY_META);
    const meta = rawMeta ? (JSON.parse(rawMeta) as Partial<ByokConfig>) : {};
    const mode: StoragePersistenceMode =
      meta.persistenceMode === 'local-persistent' ? 'local-persistent' : 'session-only';
    const secret =
      mode === 'local-persistent'
        ? localStorage.getItem(STORAGE_KEY_SECRET) || ''
        : sessionStorage.getItem(STORAGE_KEY_SECRET) || '';

    const normalizedPresetId = PROVIDER_PRESETS.some((p) => p.id === meta.presetId)
      ? meta.presetId!
      : DEFAULT_BYOK_CONFIG.presetId;
    const normalizedProtocol: ProviderProtocol =
      meta.protocol === 'ollama' ? 'ollama' : 'openai-compatible';
    const resolvedModel = (meta.model || DEFAULT_BYOK_CONFIG.model).trim();

    return {
      presetId: normalizedPresetId,
      protocol: normalizedProtocol,
      baseUrl: meta.baseUrl || DEFAULT_BYOK_CONFIG.baseUrl,
      model: resolvedModel,
      persistenceMode: mode,
      visionOverride: normalizeVisionOverride(meta.visionOverride),
      apiKey: secret,
    };
  } catch {
    return DEFAULT_BYOK_CONFIG;
  }
}

export function saveByokConfig(config: ByokConfig): void {
  const { apiKey, ...restMeta } = config;
  const meta = {
    ...restMeta,
    visionOverride: normalizeVisionOverride(restMeta.visionOverride),
  };
  localStorage.setItem(STORAGE_KEY_META, JSON.stringify(meta));
  if (config.persistenceMode === 'local-persistent') {
    sessionStorage.removeItem(STORAGE_KEY_SECRET);
    if (apiKey) {
      localStorage.setItem(STORAGE_KEY_SECRET, apiKey);
    } else {
      localStorage.removeItem(STORAGE_KEY_SECRET);
    }
  } else {
    localStorage.removeItem(STORAGE_KEY_SECRET);
    if (apiKey) {
      sessionStorage.setItem(STORAGE_KEY_SECRET, apiKey);
    } else {
      sessionStorage.removeItem(STORAGE_KEY_SECRET);
    }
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
}

interface VisionCacheEntry {
  supported: boolean;
  checkedAt: number;
  reason: string;
}

function buildVisionCacheKey(config: Pick<ByokConfig, 'baseUrl' | 'model'>): string {
  const normalizedBase = config.baseUrl.trim().replace(/\/+$/, '').toLowerCase();
  const normalizedModel = config.model.trim().toLowerCase();
  return `${normalizedBase}::${normalizedModel}`;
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
  if (!options?.bypassCache) {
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

  const baseUrl = config.baseUrl.trim().replace(/\/+$/, '');
  const trimmedKey = config.apiKey.trim();
  const isLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(baseUrl);

  if (!baseUrl || (!trimmedKey && !isLocalhost && config.protocol !== 'ollama')) {
    const heuristic = isLikelyVisionModel(config);
    return {
      supported: heuristic,
      source: 'heuristic-fallback',
      checkedAt: nowMs,
      cached: false,
      reason: '尚未配置可用 API Key，暂按模型名称启发式推断视觉能力',
    };
  }

  const timeoutController = new AbortController();
  const timer = setTimeout(() => timeoutController.abort(), 15000);
  const onExternalAbort = () => timeoutController.abort();
  options?.signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const probePayload = {
      model: config.model.trim(),
      max_tokens: 1,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'ok' },
            {
              type: 'image_url',
              image_url: { url: `data:image/png;base64,${TINY_TRANSPARENT_PNG_BASE64}` },
            },
          ],
        },
      ],
    };

    const response = await fetchWithCorsProxyFallback(
      {
        baseUrl,
        path: '/chat/completions',
        method: 'POST',
        apiKey: trimmedKey,
        payload: probePayload,
        signal: timeoutController.signal,
      },
      fetchImpl
    );

    if (response.ok) {
      const reason = '实测 1x1 PNG 探测通过，模型支持视觉多模态';
      writeVisionCacheEntry(cacheKey, { supported: true, checkedAt: nowMs, reason });
      return {
        supported: true,
        source: 'live-probe',
        checkedAt: nowMs,
        cached: true,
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
      if (VISION_UNSUPPORTED_ERROR_PATTERN.test(detail)) {
        const reason = `实测返回 HTTP ${response.status} 且提示不支持图片/多模态输入`;
        writeVisionCacheEntry(cacheKey, { supported: false, checkedAt: nowMs, reason });
        return {
          supported: false,
          source: 'live-probe',
          checkedAt: nowMs,
          cached: true,
          reason,
        };
      }
      return {
        supported: isLikelyVisionModel(config),
        source: 'heuristic-fallback',
        checkedAt: nowMs,
        cached: false,
        reason: `实测返回 HTTP ${response.status} 但未明确指向多模态限制，不写入负缓存`,
      };
    }

    // 429 / 5xx / 401 / 403 must never poison the 7-day cache
    return {
      supported: isLikelyVisionModel(config),
      source: 'heuristic-fallback',
      checkedAt: nowMs,
      cached: false,
      reason: `实测遇临时状态 HTTP ${response.status}，不写入负缓存，按默认启发式提示`,
    };
  } catch {
    return {
      supported: isLikelyVisionModel(config),
      source: 'heuristic-fallback',
      checkedAt: nowMs,
      cached: false,
      reason: '网络或超时导致视觉探测未完成，不写入负缓存，按默认启发式提示',
    };
  } finally {
    clearTimeout(timer);
    options?.signal?.removeEventListener('abort', onExternalAbort);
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

/**
 * Executes a direct browser fetch first; if an overseas/custom relay rejects CORS preflight
 * (TypeError / Failed to fetch), automatically retries through same-origin `/api/byok-proxy`
 * (zero-log stateless relay mounted in Vite dev/preview & Vercel Serverless).
 */
async function fetchWithCorsProxyFallback(
  params: {
    baseUrl: string;
    path: '/models' | '/chat/completions' | '/api/tags';
    method: 'GET' | 'POST';
    apiKey: string;
    payload?: unknown;
    signal?: AbortSignal;
    stream?: boolean;
  },
  fetchImpl: typeof fetch
): Promise<Response> {
  const isLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(params.baseUrl);
  const directHeaders: Record<string, string> = {};
  if (params.apiKey) directHeaders.Authorization = `Bearer ${params.apiKey}`;
  if (params.method === 'POST') directHeaders['Content-Type'] = 'application/json';
  if (params.stream) directHeaders.Accept = 'text/event-stream, application/json';

  const relay = () =>
    fetchImpl('/api/byok-proxy', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(params.stream ? { Accept: 'text/event-stream, application/json' } : {}),
      },
      signal: params.signal,
      body: JSON.stringify({
        baseUrl: params.baseUrl,
        path: params.path,
        method: params.method,
        apiKey: params.apiKey,
        payload: params.payload,
        stream: Boolean(params.stream),
      }),
    });

  try {
    const direct = await fetchImpl(`${params.baseUrl}${params.path}`, {
      method: params.method,
      headers: directHeaders,
      signal: params.signal,
      body: params.method === 'POST' ? JSON.stringify(params.payload ?? {}) : undefined,
    });
    // A CORS-stripped error response has status 0 and an opaque body. Treat it as a failed direct call.
    if (direct.type === 'opaque' || direct.status === 0) {
      if (isLocalhost || typeof window === 'undefined') return direct;
      return relay();
    }
    return direct;
  } catch (directErr) {
    const isAbort = directErr instanceof DOMException && directErr.name === 'AbortError';
    if (isAbort || isLocalhost || typeof window === 'undefined') {
      throw directErr;
    }
    return relay();
  }
}

/**
 * Fetches live available model IDs from an OpenAI-compatible `/models` endpoint
 * or Ollama native `/api/tags` endpoint so users never have to type model IDs by hand.
 */
export async function fetchAvailableByokModels(
  config: Pick<ByokConfig, 'protocol' | 'baseUrl' | 'apiKey'>,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<string[]> {
  const baseUrl = config.baseUrl.trim().replace(/\/+$/, '');
  const trimmedKey = config.apiKey.trim();
  const isLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(baseUrl);

  if (!baseUrl) {
    throw new ByokClientError(
      'CORS_OR_NETWORK',
      '请先填写 API Base URL',
      '选择上方厂商预设或填入兼容网关地址后再拉取模型列表。'
    );
  }
  if (!trimmedKey && !isLocalhost && config.protocol !== 'ollama') {
    throw new ByokClientError(
      'MISSING_KEY',
      '请先填写 API Key 再拉取可用模型列表',
      '输入对应厂商的 API Key 后点击「拉取模型」。'
    );
  }

  // Primary: OpenAI-compatible GET /models (with automatic same-origin CORS proxy fallback)
  try {
    const res = await fetchWithCorsProxyFallback(
      {
        baseUrl,
        path: '/models',
        method: 'GET',
        apiKey: trimmedKey,
        signal,
      },
      fetchImpl
    );
    if (res.ok) {
      const json = (await res.json()) as {
        data?: Array<{ id?: string }>;
        models?: Array<{ name?: string; model?: string }>;
      };
      const fromData = (json.data || []).map((m) => m?.id || '').filter(Boolean);
      const fromModels = (json.models || [])
        .map((m) => m?.name || m?.model || '')
        .filter(Boolean);
      const merged = Array.from(new Set([...fromData, ...fromModels])).sort();
      if (merged.length > 0) return merged;
    } else if (config.protocol !== 'ollama' && !isLocalhost) {
      await throwMappedHttpError(res);
    }
  } catch (err) {
    if (err instanceof ByokClientError) throw err;
    if (config.protocol !== 'ollama' && !isLocalhost) {
      throw new ByokClientError(
        'CORS_OR_NETWORK',
        `无法访问模型列表端点 (${baseUrl}/models)：${err instanceof Error ? err.message : String(err)}`,
        '请检查 Base URL 与网络连通性，或直接从列表选择模型。'
      );
    }
  }

  // Ollama native fallback: GET <origin>/api/tags
  const ollamaRoot = baseUrl.replace(/\/v1$/i, '');
  try {
    const tagRes = await fetchImpl(`${ollamaRoot}/api/tags`, { method: 'GET', signal });
    if (!tagRes.ok) {
      await throwMappedHttpError(tagRes);
    }
    const json = (await tagRes.json()) as { models?: Array<{ name?: string; model?: string }> };
    const names = Array.from(
      new Set((json.models || []).map((m) => m?.name || m?.model || '').filter(Boolean))
    ).sort();
    if (names.length === 0) {
      throw new ByokClientError(
        'UPSTREAM_ERROR',
        'Ollama 服务已连接，但尚未拉取任何本地模型',
        '请先在终端运行 `ollama pull qwen3:14b` 后再刷新模型列表。'
      );
    }
    return names;
  } catch (err) {
    if (err instanceof ByokClientError) throw err;
    throw new ByokClientError(
      'CORS_OR_NETWORK',
      `无法连接本地 Ollama (${ollamaRoot})`,
      '请确认 Ollama 已启动并配置了 OLLAMA_ORIGINS=*。'
    );
  }
}

function isReasoningModel(modelName: string): boolean {
  return /(deepseek-reasoner|^o1\b|^o3\b|^o4-mini)/i.test(modelName.trim().toLowerCase());
}

export class ByokClientError extends Error {
  public readonly code: 'MISSING_KEY' | 'AUTH_FAILED' | 'CORS_OR_NETWORK' | 'RATE_LIMIT' | 'UPSTREAM_ERROR';
  public readonly actionableFix: string;

  constructor(
    code: ByokClientError['code'],
    message: string,
    actionableFix: string
  ) {
    super(message);
    this.name = 'ByokClientError';
    this.code = code;
    this.actionableFix = actionableFix;
  }
}

export async function invokeByokModel(
  config: ByokConfig,
  req: StructuredLlmRequest,
  fetchImpl: typeof fetch = fetch
): Promise<StructuredLlmResponse> {
  const trimmedKey = config.apiKey.trim();
  const baseUrl = config.baseUrl.trim().replace(/\/+$/, '');
  const isLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(baseUrl);

  if (!trimmedKey && !isLocalhost && config.protocol !== 'ollama') {
    throw new ByokClientError(
      'MISSING_KEY',
      '尚未填写模型 API Key（BYOK 直连架构，不内置平台私钥）。',
      '请打开「模型配置」填入 API Key，或选择本地 Ollama。'
    );
  }

  const seed = computeDeterministicHash(req.deterministicSeedInput) % 2147483647;
  const startedAt = performance.now();
  const maxTokens = req.maxTokens ?? 4096;
  const timeoutMs = req.timeoutMs ?? 60000;
  const reasoning = isReasoningModel(config.model);

  const timeoutController = new AbortController();
  const timer = setTimeout(() => timeoutController.abort(), timeoutMs);
  const onExternalAbort = () => timeoutController.abort();
  req.signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const userContent =
      req.images && req.images.length > 0
        ? [
            { type: 'text', text: req.userPrompt },
            ...req.images.map((img) => ({
              type: 'image_url',
              image_url: { url: `data:${img.mimeType};base64,${img.base64}` },
            })),
          ]
        : req.userPrompt;

    const bodyPayload: Record<string, unknown> = {
      model: config.model.trim(),
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: req.systemPrompt },
        { role: 'user', content: userContent },
      ],
    };

    if (!reasoning) {
      bodyPayload.temperature = 0;
      bodyPayload.top_p = 1;
      bodyPayload.seed = seed;
    }
    if (req.jsonMode && !reasoning) {
      bodyPayload.response_format = { type: 'json_object' };
    }

    let response = await fetchWithCorsProxyFallback(
      {
        baseUrl,
        path: '/chat/completions',
        method: 'POST',
        apiKey: trimmedKey,
        payload: bodyPayload,
        signal: timeoutController.signal,
      },
      fetchImpl
    );

    // Some OpenAI-compatible gateways reject response_format or seed with HTTP 400; retry once cleanly without them
    if (
      response.status === 400 &&
      ('response_format' in bodyPayload || 'seed' in bodyPayload)
    ) {
      const fallbackPayload = { ...bodyPayload };
      delete fallbackPayload.response_format;
      delete fallbackPayload.seed;
      response = await fetchWithCorsProxyFallback(
        {
          baseUrl,
          path: '/chat/completions',
          method: 'POST',
          apiKey: trimmedKey,
          payload: fallbackPayload,
          signal: timeoutController.signal,
        },
        fetchImpl
      );
    }

    if (!response.ok) {
      await throwMappedHttpError(response);
    }

    const json = (await response.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = json.choices?.[0]?.message?.content || '';
    return {
      rawText: content,
      seedUsed: seed,
      latencyMs: Math.round(performance.now() - startedAt),
      modelUsed: json.model || config.model,
    };
  } catch (err) {
    if (err instanceof ByokClientError) {
      throw err;
    }
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    throw new ByokClientError(
      'CORS_OR_NETWORK',
      isAbort
        ? `模型请求超时或已取消（超过 ${Math.round(timeoutMs / 1000)} 秒）`
        : `模型请求未能到达端点 (${baseUrl})：${err instanceof Error ? err.message : String(err)}`,
      '请检查 Base URL 是否正确、网络是否可达，或确认网关/Ollama 已允许浏览器跨域访问。'
    );
  } finally {
    clearTimeout(timer);
    req.signal?.removeEventListener('abort', onExternalAbort);
  }
}

async function throwMappedHttpError(response: Response): Promise<never> {
  let detail = '';
  try {
    const text = await response.text();
    detail = text.slice(0, 240);
  } catch {
    detail = response.statusText;
  }

  if (response.status === 401 || response.status === 403) {
    throw new ByokClientError(
      'AUTH_FAILED',
      `模型鉴权失败 (HTTP ${response.status})`,
      '请检查 API Key 是否完整有效、账户是否有可用额度，以及协议类型是否与当前服务商匹配。'
    );
  }
  if (response.status === 429) {
    throw new ByokClientError(
      'RATE_LIMIT',
      '模型调用触发速率或配额限制 (HTTP 429)',
      '请稍候片刻重试，或在 BYOK 配置中切换至其他模型。'
    );
  }
  throw new ByokClientError(
    'UPSTREAM_ERROR',
    `上游模型服务返回异常 (HTTP ${response.status}): ${detail}`,
    '请确认模型名称（Model ID）拼写与当前服务商支持的列表一致。'
  );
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

function buildChatCompletionsPayload(
  config: ByokConfig,
  req: StructuredLlmRequest,
  seed: number,
  stream: boolean
): Record<string, unknown> {
  const maxTokens = req.maxTokens ?? 4096;
  const reasoning = isReasoningModel(config.model);

  const userContent =
    req.images && req.images.length > 0
      ? [
          { type: 'text', text: req.userPrompt },
          ...req.images.map((img) => ({
            type: 'image_url',
            image_url: { url: `data:${img.mimeType};base64,${img.base64}` },
          })),
        ]
      : req.userPrompt;

  const bodyPayload: Record<string, unknown> = {
    model: config.model.trim(),
    max_tokens: maxTokens,
    messages: [
      { role: 'system', content: req.systemPrompt },
      { role: 'user', content: userContent },
    ],
  };

  if (stream) {
    bodyPayload.stream = true;
  }
  if (!reasoning) {
    bodyPayload.temperature = 0;
    bodyPayload.top_p = 1;
    bodyPayload.seed = seed;
  }
  if (req.jsonMode && !reasoning) {
    bodyPayload.response_format = { type: 'json_object' };
  }
  return bodyPayload;
}

function parseSseDataPayload(
  dataStr: string,
  state: { accumulated: string; modelUsed: string },
  callbacks: StreamLlmCallbacks
): boolean {
  const trimmed = dataStr.trim();
  if (!trimmed) return false;
  if (trimmed === '[DONE]') return true;

  let parsed: {
    model?: string;
    choices?: Array<{
      delta?: { content?: string; reasoning_content?: string };
      message?: { content?: string; reasoning_content?: string };
    }>;
  };
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return false;
  }

  if (parsed.model) {
    state.modelUsed = parsed.model;
  }
  const choice = parsed.choices?.[0];
  const content = choice?.delta?.content ?? choice?.message?.content ?? '';
  const reasoningContent =
    choice?.delta?.reasoning_content ?? choice?.message?.reasoning_content ?? '';

  if (content) {
    state.accumulated += content;
    callbacks.onToken(content, state.accumulated);
  }
  if (content || reasoningContent) {
    callbacks.onDelta?.({
      content: content || undefined,
      reasoningContent: reasoningContent || undefined,
      raw: parsed,
    });
  }
  return false;
}

/**
 * OpenAI-compatible SSE streaming client with graceful fallback when an upstream gateway
 * ignores `stream: true` and replies with a standard JSON completion payload.
 */
export async function invokeByokModelStream(
  config: ByokConfig,
  req: StructuredLlmRequest,
  callbacks: StreamLlmCallbacks,
  fetchImpl: typeof fetch = fetch
): Promise<StructuredLlmResponse> {
  const trimmedKey = config.apiKey.trim();
  const baseUrl = config.baseUrl.trim().replace(/\/+$/, '');
  const isLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(baseUrl);

  if (!trimmedKey && !isLocalhost && config.protocol !== 'ollama') {
    throw new ByokClientError(
      'MISSING_KEY',
      '尚未填写模型 API Key（BYOK 直连架构，不内置平台私钥）。',
      '请打开「模型配置」填入 API Key，或选择本地 Ollama。'
    );
  }

  if (req.signal?.aborted) {
    throw new ByokClientError(
      'CORS_OR_NETWORK',
      '模型流式请求已取消',
      '如需继续生成，请重新发起请求。'
    );
  }

  const seed = computeDeterministicHash(req.deterministicSeedInput) % 2147483647;
  const startedAt = performance.now();
  const timeoutMs = req.timeoutMs ?? 90000;

  const timeoutController = new AbortController();
  const timer = setTimeout(() => timeoutController.abort(), timeoutMs);
  const onExternalAbort = () => timeoutController.abort();
  req.signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const bodyPayload = buildChatCompletionsPayload(config, req, seed, true);

    let response = await fetchWithCorsProxyFallback(
      {
        baseUrl,
        path: '/chat/completions',
        method: 'POST',
        apiKey: trimmedKey,
        payload: bodyPayload,
        signal: timeoutController.signal,
        stream: true,
      },
      fetchImpl
    );

    if (
      response.status === 400 &&
      ('response_format' in bodyPayload || 'seed' in bodyPayload)
    ) {
      const fallbackPayload = { ...bodyPayload };
      delete fallbackPayload.response_format;
      delete fallbackPayload.seed;
      response = await fetchWithCorsProxyFallback(
        {
          baseUrl,
          path: '/chat/completions',
          method: 'POST',
          apiKey: trimmedKey,
          payload: fallbackPayload,
          signal: timeoutController.signal,
          stream: true,
        },
        fetchImpl
      );
    }

    if (!response.ok) {
      await throwMappedHttpError(response);
    }

    const contentType = (response.headers?.get?.('content-type') || '').toLowerCase();
    const state = { accumulated: '', modelUsed: config.model };

    if (
      contentType.includes('text/event-stream') &&
      response.body &&
      typeof response.body.getReader === 'function'
    ) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let lineBuffer = '';
      let doneSignal = false;

      try {
        while (!doneSignal) {
          if (timeoutController.signal.aborted) {
            await reader.cancel().catch(() => {});
            throw new DOMException('Aborted', 'AbortError');
          }
          const { done, value } = await reader.read();
          if (done) break;
          lineBuffer += decoder.decode(value, { stream: true });
          const lines = lineBuffer.split(/\r?\n/);
          lineBuffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || line.startsWith(':')) continue;
            if (line.startsWith('data:')) {
              doneSignal = parseSseDataPayload(line.slice(5), state, callbacks);
              if (doneSignal) break;
            }
          }
        }

        const trailing = `${lineBuffer}${decoder.decode()}`.trim();
        if (!doneSignal && trailing) {
          for (const rawLine of trailing.split(/\r?\n/)) {
            const line = rawLine.trim();
            if (!line || line.startsWith(':')) continue;
            if (line.startsWith('data:')) {
              doneSignal = parseSseDataPayload(line.slice(5), state, callbacks);
              if (doneSignal) break;
            }
          }
        }

        if (doneSignal) {
          // Actively cancel upstream body once [DONE] arrives so keep-alive connections are released promptly.
          await reader.cancel().catch(() => {});
        }
      } finally {
        reader.releaseLock();
      }
    } else {
      // Smooth fallback when upstream replies with standard JSON or buffered SSE text (including ":" heartbeat comments)
      const rawBody =
        typeof response.text === 'function'
          ? await response.text()
          : JSON.stringify(await response.json());
      const trimmedBody = rawBody.trim();
      const isBufferedSse =
        trimmedBody.startsWith('data:') ||
        trimmedBody.startsWith(':') ||
        /^event\s*:/i.test(trimmedBody);
      if (isBufferedSse) {
        for (const rawLine of trimmedBody.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line || line.startsWith(':')) continue;
          if (line.startsWith('data:')) {
            if (parseSseDataPayload(line.slice(5), state, callbacks)) break;
          }
        }
      } else {
        const json = JSON.parse(trimmedBody) as {
          model?: string;
          choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
        };
        if (json.model) state.modelUsed = json.model;
        const content = json.choices?.[0]?.message?.content || '';
        const reasoningContent = json.choices?.[0]?.message?.reasoning_content || '';
        if (content) {
          state.accumulated = content;
          callbacks.onToken(content, content);
        }
        if (content || reasoningContent) {
          callbacks.onDelta?.({
            content: content || undefined,
            reasoningContent: reasoningContent || undefined,
            raw: json,
          });
        }
      }
    }

    return {
      rawText: state.accumulated,
      seedUsed: seed,
      latencyMs: Math.round(performance.now() - startedAt),
      modelUsed: state.modelUsed,
    };
  } catch (err) {
    if (err instanceof ByokClientError) {
      throw err;
    }
    const isAbort =
      (err instanceof DOMException && err.name === 'AbortError') ||
      (err instanceof Error && err.name === 'AbortError') ||
      Boolean(req.signal?.aborted);
    throw new ByokClientError(
      'CORS_OR_NETWORK',
      isAbort
        ? req.signal?.aborted
          ? '模型流式请求已由用户取消'
          : `模型流式请求超时（超过 ${Math.round(timeoutMs / 1000)} 秒）`
        : `模型流式请求失败 (${baseUrl})：${err instanceof Error ? err.message : String(err)}`,
      '请检查网络或重试；若网关不支持流式传输，系统将自动兼容普通 JSON 响应。'
    );
  } finally {
    clearTimeout(timer);
    req.signal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function testByokConnection(
  config: ByokConfig,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; latencyMs: number; modelEcho: string }> {
  const res = await invokeByokModel(
    config,
    {
      systemPrompt: 'You are a connectivity probe. Reply with exact JSON: {"ok":true}',
      userPrompt: 'Return {"ok":true}',
      deterministicSeedInput: 'connectivity-probe-v1',
    },
    fetchImpl
  );
  return {
    ok: res.rawText.length > 0,
    latencyMs: res.latencyMs,
    modelEcho: res.modelUsed,
  };
}
