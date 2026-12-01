import { inflateSync } from 'node:zlib';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import proxyHandler, { validateProxyTarget } from '../../api/byok-proxy';
import {
  BYOK_PROTOCOL_METADATA, DEFAULT_BYOK_CONFIG, PROVIDER_PRESETS, buildByokTargetIdentity, fetchAvailableByokModels, invokeByokModel, invokeByokModelStream,
  isByokConfigUsable, isLikelyVisionModel, isLocalOrPrivateUrl, isVerifiedOfficialPublicPresetEndpoint,
  loadByokConfig, normalizeByokProtocol, probeVisionCapability, saveByokConfig, testByokConnection,
  type ByokConfig, type CanonicalByokProtocol, type StructuredLlmRequest,
} from '../byok/byokClient';
import { extractBalancedJsonObject } from '../byok/jsonExtractor';
import { ByokSettingsModal } from '../components/ByokSettingsModal';

const relayRoot = 'https://gateway.example';
const metaKey = 'rmp_byok_meta_v1';
const secretKey = 'rmp_byok_secret_v1';
const visionCacheKey = 'rmp_byok_vision_probe_v3';
const dataUrl = 'data:image/png;base64,YWJj';
const request: StructuredLlmRequest = {
  systemPrompt: 'system', userPrompt: 'user', deterministicSeedInput: 'fixture', jsonMode: true,
  images: [{ mimeType: 'image/png', base64: 'YWJj' }],
};
const sse = (data: unknown) => `data: ${JSON.stringify(data)}\r\n\r\n`;

const protocols: Array<{
  protocol: CanonicalByokProtocol;
  baseUrl: string;
  url: string;
  streamUrl?: string;
  auth: Record<string, string>;
  payload: unknown;
  output: unknown;
  streamBody: string;
  modelList: unknown;
  modelEndpoint: string;
}> = [
  {
    protocol: 'openai-chat-completions', baseUrl: `${relayRoot}/v1`, url: `${relayRoot}/v1/chat/completions`,
    auth: { authorization: 'Bearer fixture' },
    payload: { model: 'fixture-model', max_tokens: 4096, seed: expect.any(Number), response_format: { type: 'json_object' }, messages: [
      { role: 'system', content: 'system' },
      { role: 'user', content: [{ type: 'text', text: 'user' }, { type: 'image_url', image_url: { url: dataUrl } }] },
    ] },
    output: { model: 'provider-model', choices: [{ message: { content: '你好世界' }, finish_reason: 'stop' }] },
    streamBody: sse({ model: 'provider-model', choices: [{ delta: { content: '你好', reasoning_content: '思考' } }] }) +
      sse({ choices: [{ delta: { content: '世界' } }] }) + 'data: [DONE]\n\n',
    modelList: { data: [{ id: 'fixture-model' }] }, modelEndpoint: `${relayRoot}/v1/models`,
  },
  {
    protocol: 'openai-responses', baseUrl: `${relayRoot}/v1`, url: `${relayRoot}/v1/responses`,
    auth: { authorization: 'Bearer fixture' },
    payload: { model: 'fixture-model', instructions: 'system', text: { format: { type: 'json_object' } }, store: false, input: [
      { role: 'user', content: [{ type: 'input_text', text: 'user' }, { type: 'input_image', image_url: dataUrl, detail: 'auto' }] },
    ] },
    output: { model: 'provider-model', status: 'completed', output: [{ content: [{ type: 'output_text', text: '你好' }, { type: 'output_text', text: '世界' }] }] },
    streamBody: sse({ type: 'response.output_text.delta', delta: '你好' }) +
      sse({ type: 'response.output_text.delta', delta: '世界' }) +
      sse({ type: 'response.completed', response: { model: 'provider-model', status: 'completed', output_text: '你好世界' } }),
    modelList: { data: [{ id: 'fixture-model' }] }, modelEndpoint: `${relayRoot}/v1/models`,
  },
  {
    protocol: 'anthropic-messages', baseUrl: `${relayRoot}/v1`, url: `${relayRoot}/v1/messages`,
    auth: { 'x-api-key': 'fixture', 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    payload: { model: 'fixture-model', system: 'system', max_tokens: 4096, messages: [
      { role: 'user', content: [{ type: 'text', text: 'user' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'YWJj' } }] },
    ] },
    output: { model: 'provider-model', stop_reason: 'end_turn', content: [{ type: 'text', text: '你好世界' }] },
    streamBody: sse({ type: 'message_start', message: { model: 'provider-model' } }) +
      'event: content_block_delta\n' + sse({ delta: { type: 'text_delta', text: '你好' } }) +
      sse({ type: 'content_block_delta', delta: { type: 'thinking_delta', text: 'not shown' } }) +
      sse({ type: 'content_block_delta', delta: { type: 'text_delta', text: '世界' } }) +
      sse({ type: 'message_delta', delta: { stop_reason: 'end_turn' } }) + sse({ type: 'message_stop' }),
    modelList: { data: [{ id: 'fixture-model' }] }, modelEndpoint: `${relayRoot}/v1/models`,
  },
  {
    protocol: 'ollama-chat', baseUrl: 'http://localhost:11434/v1/', url: 'http://localhost:11434/api/chat',
    auth: {},
    payload: { model: 'fixture-model', stream: false, format: 'json', options: { temperature: 0, top_p: 1, seed: expect.any(Number) }, messages: [
      { role: 'system', content: 'system' }, { role: 'user', content: 'user', images: ['YWJj'] },
    ] },
    output: { model: 'provider-model', message: { content: '你好世界' }, done: true },
    streamBody: '{"model":"provider-model","message":{"content":"你好"}}\r\n{"message":{"content":"世界"}}\n{"done":true}',
    modelList: { models: [{ name: 'fixture-model' }] }, modelEndpoint: 'http://localhost:11434/api/tags',
  },
  {
    protocol: 'gemini-generate-content', baseUrl: '',
    url: 'https://generativelanguage.googleapis.com/v1beta/models/fixture-model:generateContent',
    streamUrl: 'https://generativelanguage.googleapis.com/v1beta/models/fixture-model:streamGenerateContent?alt=sse',
    auth: { 'x-goog-api-key': 'fixture' },
    payload: { systemInstruction: { parts: [{ text: 'system' }] }, contents: [{ role: 'user', parts: [
      { text: 'user' }, { inlineData: { mimeType: 'image/png', data: 'YWJj' } },
    ] }], generationConfig: { temperature: 0, topP: 1, responseMimeType: 'application/json' } },
    output: { modelVersion: 'provider-model', candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '你好' }, { text: '世界' }] } }] },
    streamBody: 'data: {"modelVersion":"provider-model",\ndata: "candidates":[{"content":{"parts":[{"text":"你好"}]}}]}\n\n' +
      sse({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'private thinking', thought: true }, { text: '世界' }] } }] }),
    modelList: { models: [
      { name: 'models/fixture-model', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/embedding', supportedGenerationMethods: ['embedContent'] },
    ] }, modelEndpoint: 'https://generativelanguage.googleapis.com/v1beta/models',
  },
];

const configFor = (entry: (typeof protocols)[number]): ByokConfig => ({
  protocol: entry.protocol, presetId: 'fixture', baseUrl: entry.baseUrl,
  apiKey: entry.protocol === 'ollama-chat' ? '' : 'fixture', model: 'fixture-model', persistenceMode: 'session-only',
});

const visionAnswers = [{ left: 'red', right: 'blue' }, { left: 'blue', right: 'red' }, { left: 'unknown', right: 'unknown' }];

function visionReply(protocol: CanonicalByokProtocol, answer: unknown): Response {
  const text = JSON.stringify(answer);
  switch (protocol) {
    case 'openai-chat-completions': return Response.json({ choices: [{ message: { content: text }, finish_reason: 'stop' }] });
    case 'openai-responses': return Response.json({ status: 'completed', output_text: text });
    case 'anthropic-messages': return Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });
    case 'ollama-chat': return Response.json({ done: true, done_reason: 'stop', message: { content: text } });
    case 'gemini-generate-content': return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] });
  }
}

function mockVisionAnswers(fetcher: ReturnType<typeof vi.fn<typeof fetch>>, protocol: CanonicalByokProtocol, answers: unknown[] = visionAnswers) {
  for (const answer of answers) fetcher.mockResolvedValueOnce(visionReply(protocol, answer));
  return fetcher;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe.each(protocols)('$protocol', (entry) => {
  it('uses the native non-streaming wire contract, including images and JSON mode', async () => {
    const mock = vi.fn<typeof fetch>().mockResolvedValue(Response.json(entry.output));
    const reply = await invokeByokModel(configFor(entry), request, mock);
    const [url, init] = mock.mock.calls[0];
    expect(url).toBe(entry.url);
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers)).toEqual(new Headers({ ...entry.auth, 'content-type': 'application/json' }));
    expect(JSON.parse(String(init?.body))).toMatchObject(entry.payload as object);
    expect(reply).toMatchObject({ rawText: '你好世界', modelUsed: 'provider-model' });
  });

  it('reads UTF-8 increments across chunk boundaries, using SSE or native NDJSON', async () => {
    const bytes = new TextEncoder().encode(entry.streamBody);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7));
        controller.close();
      },
    });
    const mock = vi.fn<typeof fetch>().mockResolvedValue(new Response(body, { headers: {
      'Content-Type': entry.protocol === 'ollama-chat' ? 'application/x-ndjson' : 'text/event-stream',
    } }));
    const onToken = vi.fn();
    const onDelta = vi.fn();
    const reply = await invokeByokModelStream(configFor(entry), request, { onToken, onDelta }, mock);
    expect(mock.mock.calls[0][0]).toBe(entry.streamUrl ?? entry.url);
    const sent = JSON.parse(String(mock.mock.calls[0][1]?.body));
    if (entry.protocol === 'gemini-generate-content') expect(sent).not.toHaveProperty('stream');
    else expect(sent.stream).toBe(true);
    expect(onToken.mock.calls).toEqual([['你好', '你好'], ['世界', '你好世界']]);
    expect(reply).toMatchObject({ rawText: '你好世界', modelUsed: 'provider-model' });
    if (entry.protocol === 'openai-chat-completions') {
      expect(onDelta).toHaveBeenCalledWith(expect.objectContaining({ reasoningContent: '思考' }));
    }
  });

  it('lists models at the correct GET endpoint and runs a native vision probe', async () => {
    const mock = mockVisionAnswers(vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(entry.modelList)), entry.protocol);
    expect(await fetchAvailableByokModels(configFor(entry), mock)).toEqual(['fixture-model']);
    expect(mock.mock.calls[0]).toEqual([entry.modelEndpoint, expect.objectContaining({ method: 'GET' })]);
    const probe = await probeVisionCapability(configFor(entry), mock, { bypassCache: true });
    expect(probe).toMatchObject({ supported: true, source: 'live-probe' });
    expect(mock.mock.calls.slice(1).map(([url]) => url)).toEqual([entry.url, entry.url, entry.url]);
  });
});

describe('BYOK protocol compatibility edges', () => {
  it.each([
    ['BLOCK_REASON_UNSPECIFIED', 'STOP', null],
    ['BLOCK_REASON_UNSPECIFIED', 'FINISH_REASON_UNSPECIFIED', 'INCOMPLETE_RESPONSE'],
    ...['SAFETY', 'RECITATION', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'OTHER'].map(
      (reason) => [reason, 'STOP', 'CONTENT_BLOCKED'] as const
    ),
  ] as const)('interprets Gemini block reason %s with finish reason %s', async (blockReason, finishReason, errorCode) => {
    const config = configFor(protocols.find((item) => item.protocol === 'gemini-generate-content')!);
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({
      promptFeedback: { blockReason },
      candidates: [{ finishReason, content: { parts: [{ text: 'result' }] } }],
    }));
    const result = invokeByokModel(config, request, fetchImpl);
    if (errorCode) await expect(result).rejects.toMatchObject({ code: errorCode });
    else await expect(result).resolves.toMatchObject({ rawText: 'result' });
  });

  it('rechecks custom proxy consent after an already-started direct request fails', async () => {
    const customConfig = { ...configFor(protocols[0]), allowCloudProxyFallback: true };
    let failDirect!: (error: Error) => void;
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(() => new Promise((_resolve, reject) => {
      failDirect = reject;
    }));
    const result = fetchAvailableByokModels(customConfig, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    customConfig.allowCloudProxyFallback = false;
    failDirect(new TypeError('Direct connection failed'));
    await expect(result).rejects.toMatchObject({ code: 'CORS_OR_NETWORK' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['openai-chat-completions', { choices: [{ delta: { content: 'partial' } }] }],
    ['openai-responses', { type: 'response.output_text.delta', delta: 'partial' }],
    ['anthropic-messages', { type: 'content_block_delta', delta: { type: 'text_delta', text: 'partial' } }],
    ['gemini-generate-content', { candidates: [{ content: { parts: [{ text: 'partial' }] } }] }],
    ['ollama-chat', { message: { content: 'partial' }, done: false }],
  ] as const)('rejects an unterminated %s stream while preserving emitted deltas', async (protocol, fragment) => {
    const ollama = protocol === 'ollama-chat';
    const entry = protocols.find((item) => item.protocol === protocol)!;
    const body = ollama ? JSON.stringify(fragment) : sse(fragment) + (protocol === 'anthropic-messages'
      ? sse({ type: 'message_delta', delta: { stop_reason: 'end_turn' } }) : '');
    const mock = vi.fn<typeof fetch>().mockResolvedValue(new Response(body, { headers: { 'content-type': ollama ? 'application/x-ndjson' : 'text/event-stream' } }));
    const onToken = vi.fn();
    await expect(invokeByokModelStream(configFor(entry), request, { onToken }, mock)).rejects.toMatchObject({
      code: 'INCOMPLETE_RESPONSE', details: { incompleteReason: 'missing_terminal' },
    });
    expect(onToken).toHaveBeenCalledExactlyOnceWith('partial', 'partial');
  });

  it('accepts a normal Chat stop without [DONE]', async () => {
    const mock = vi.fn<typeof fetch>().mockResolvedValue(new Response(sse({ choices: [{ delta: { content: 'finished' }, finish_reason: 'stop' }] }), {
      headers: { 'content-type': 'text/event-stream' },
    }));
    await expect(invokeByokModelStream(configFor(protocols[0]), request, { onToken: vi.fn() }, mock)).resolves.toMatchObject({ rawText: 'finished' });
  });

  it.each([
    ['openai-chat-completions', { choices: [{ message: { content: 'partial' } }] }],
    ['openai-responses', { type: 'response.completed', output_text: 'partial' }],
    ['anthropic-messages', { type: 'message_stop', content: [{ type: 'text', text: 'partial' }] }],
    ['gemini-generate-content', { candidates: [{ content: { parts: [{ text: 'partial' }] } }] }],
  ] as const)('rejects %s JSON without a valid terminal marker, including a JSON fallback from streaming', async (protocol, payload) => {
    const config = configFor(protocols.find((item) => item.protocol === protocol)!);
    const mock = vi.fn<typeof fetch>().mockImplementation(async () => Response.json(payload));
    const onToken = vi.fn();
    const error = { code: 'INCOMPLETE_RESPONSE', details: { incompleteReason: 'missing_terminal' } };
    await expect(invokeByokModel(config, request, mock)).rejects.toMatchObject(error);
    await expect(invokeByokModelStream(config, request, { onToken }, mock)).rejects.toMatchObject(error);
    expect(onToken).not.toHaveBeenCalled();
  });

  it.each([
    ['openai-chat-completions', { choices: [{ message: { content: 'finished' }, finish_reason: 'tool_calls' }] }],
    ['openai-chat-completions', { choices: [{ message: { content: 'finished' }, finish_reason: 'function_call' }] }],
    ['anthropic-messages', { content: [{ type: 'text', text: 'finished' }], stop_reason: 'tool_use' }],
    ['anthropic-messages', { content: [{ type: 'text', text: 'finished' }], stop_reason: 'stop_sequence' }],
  ] as const)('accepts alternate %s successful JSON terminal marker %#', async (protocol, payload) => {
    const config = configFor(protocols.find((item) => item.protocol === protocol)!);
    const mock = vi.fn<typeof fetch>().mockResolvedValue(Response.json(payload));
    await expect(invokeByokModel(config, request, mock)).resolves.toMatchObject({ rawText: 'finished' });
  });

  it.each([
    ['openai-chat-completions', { choices: [{ message: { content: 'partial' }, finish_reason: 'content_filter' }] }, 'CONTENT_BLOCKED', 'content_filter'],
    ['openai-chat-completions', { choices: [{ message: { content: 'partial' }, finish_reason: 'length' }] }, 'OUTPUT_TRUNCATED', 'length'],
    ['openai-chat-completions', { choices: [{ message: { content: 'partial' }, finish_reason: 'unknown' }] }, 'INCOMPLETE_RESPONSE', 'unknown'],
    ['openai-responses', { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output_text: 'partial' }, 'OUTPUT_TRUNCATED', 'max_output_tokens'],
    ['openai-responses', { status: 'failed', output_text: 'partial' }, 'INCOMPLETE_RESPONSE', 'failed'],
    ['openai-responses', { status: 'in_progress', output_text: 'partial' }, 'INCOMPLETE_RESPONSE', 'in_progress'],
    ['anthropic-messages', { stop_reason: 'max_tokens', content: [{ type: 'text', text: 'partial' }] }, 'OUTPUT_TRUNCATED', 'max_tokens'],
    ['anthropic-messages', { stop_reason: 'refusal', content: [{ type: 'text', text: 'partial' }] }, 'CONTENT_BLOCKED', 'refusal'],
    ['gemini-generate-content', { promptFeedback: { blockReason: 'SAFETY' } }, 'CONTENT_BLOCKED', 'SAFETY'],
    ['gemini-generate-content', { candidates: [{ finishReason: 'RECITATION' }] }, 'CONTENT_BLOCKED', 'RECITATION'],
    ['ollama-chat', { done: false, message: { content: 'partial' } }, 'INCOMPLETE_RESPONSE', 'missing_done'],
  ] as const)('maps %s terminal failures to %s', async (protocol, payload, code, reason) => {
    const entry = protocols.find((item) => item.protocol === protocol)!;
    const mock = vi.fn<typeof fetch>().mockResolvedValue(Response.json(payload));
    await expect(invokeByokModel(configFor(entry), request, mock)).rejects.toMatchObject({
      code, details: { [code === 'CONTENT_BLOCKED' ? 'blockedReason' : 'incompleteReason']: reason },
    });
  });

  it.each(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST'])('rejects Gemini stream finish reason %s after partial text', async (finishReason) => {
    const entry = protocols.find((item) => item.protocol === 'gemini-generate-content')!;
    const mock = vi.fn<typeof fetch>().mockResolvedValue(new Response(sse({ candidates: [{ content: { parts: [{ text: 'partial' }] } }] }) +
      sse({ candidates: [{ finishReason }] }), { headers: { 'content-type': 'text/event-stream' } }));
    const onToken = vi.fn();
    await expect(invokeByokModelStream(configFor(entry), request, { onToken }, mock)).rejects.toMatchObject({ code: 'CONTENT_BLOCKED', details: { blockedReason: finishReason } });
    expect(onToken).toHaveBeenCalledExactlyOnceWith('partial', 'partial');
  });

  it.each(['openai-compatible', 'ollama'] as const)('normalizes legacy protocol %s without trusting its unbound key', (legacy) => {
    const protocol = normalizeByokProtocol(legacy);
    const meta = { presetId: 'ollama', baseUrl: 'http://localhost:11434/v1', model: 'legacy-model', protocol: legacy };
    localStorage.setItem(metaKey, JSON.stringify(meta));
    sessionStorage.setItem(secretKey, 'existing-secret');
    expect(loadByokConfig()).toMatchObject({ ...meta, protocol, apiKey: '', allowCloudProxyFallback: false });
    saveByokConfig({ ...loadByokConfig(), apiKey: 'newly-entered-key' });
    expect(loadByokConfig()).toMatchObject({ ...meta, protocol, apiKey: 'newly-entered-key' });
    expect(JSON.parse(localStorage.getItem(metaKey) ?? '')).toMatchObject({ protocol });
    expect(localStorage.getItem(metaKey)).not.toContain('newly-entered-key');
  });

  it('round trips all canonical protocols with target-bound key storage', () => {
    expect(Object.keys(BYOK_PROTOCOL_METADATA)).toHaveLength(5);
    for (const entry of protocols) {
      const config = { ...configFor(entry), baseUrl: entry.baseUrl || 'https://generativelanguage.googleapis.com/v1beta', persistenceMode: 'local-persistent' as const };
      saveByokConfig(config);
      expect(loadByokConfig()).toMatchObject({ protocol: config.protocol, apiKey: config.apiKey, baseUrl: config.baseUrl });
      if (config.apiKey) expect(JSON.parse(localStorage.getItem(secretKey) ?? '')).toEqual({
        v: 1, target: buildByokTargetIdentity(config.protocol, config.baseUrl), apiKey: config.apiKey,
      });
    }
  });

  it.each(['bound', 'legacy'])('rejects a different tab’s %s session key after the shared endpoint changes origin', (format) => {
    const config = configFor(protocols[0]);
    const tabA = { ...config, baseUrl: 'https://tab-a.example/v1', apiKey: 'key-a' };
    const tabB = { ...config, baseUrl: 'https://tab-b.example/v1', apiKey: 'key-b' };
    saveByokConfig(tabA);
    expect(loadByokConfig().apiKey).toBe('key-a');
    const tabASession = format === 'bound' ? sessionStorage.getItem(secretKey)! : tabA.apiKey;
    saveByokConfig(tabB);
    expect(loadByokConfig()).toMatchObject({ baseUrl: tabB.baseUrl, apiKey: 'key-b' });
    // Return to tab A: the session slot is tab-local; metadata retains tab B's last write.
    sessionStorage.setItem(secretKey, tabASession);
    expect(loadByokConfig()).toMatchObject({ baseUrl: tabB.baseUrl, apiKey: '' });
  });

  it.each(['session-only', 'local-persistent'] as const)('keeps case-sensitive endpoint paths separate in %s mode', (persistenceMode) => {
    const protocol = 'openai-chat-completions';
    const baseUrl = 'HTTPS://GATEWAY.example:443//Case/v1///';
    const target = buildByokTargetIdentity('openai-compatible', baseUrl);
    expect(target).toBe(buildByokTargetIdentity(protocol, 'https://gateway.example/Case/v1'));
    for (const other of ['https://gateway.example/case/v1', 'https://gateway.example:8443/Case/v1']) {
      expect(buildByokTargetIdentity(protocol, other)).not.toBe(target);
    }
    expect(buildByokTargetIdentity('openai-responses', baseUrl)).not.toBe(target);
    for (const invalid of ['', '/v1', 'ftp://gateway.example/v1', 'https://user@gateway.example/v1', 'https://gateway.example/v1?x=1']) {
      expect(buildByokTargetIdentity(protocol, invalid)).toBe('');
    }
    saveByokConfig({ ...configFor(protocols[0]), baseUrl, persistenceMode, allowCloudProxyFallback: true });
    expect(loadByokConfig()).toMatchObject({ apiKey: 'fixture', allowCloudProxyFallback: true });
    const meta = JSON.parse(localStorage.getItem(metaKey) ?? '');
    localStorage.setItem(metaKey, JSON.stringify({ ...meta, baseUrl: 'https://gateway.example/case/v1' }));
    expect(loadByokConfig()).toMatchObject({ apiKey: '', allowCloudProxyFallback: false });
  });

  it('does not reuse a vision result across case-sensitive paths', async () => {
    const config = { ...configFor(protocols[0]), baseUrl: 'https://gateway.example//Case/v1/' };
    const mock = mockVisionAnswers(vi.fn<typeof fetch>(), protocols[0].protocol)
      .mockResolvedValueOnce(new Response('image input is unsupported', { status: 400 }));
    await expect(probeVisionCapability(config, mock)).resolves.toMatchObject({ supported: true, source: 'live-probe' });
    await expect(probeVisionCapability(config, mock)).resolves.toMatchObject({ supported: true, source: 'cache' });
    await expect(probeVisionCapability({ ...config, baseUrl: 'https://gateway.example/case/v1' }, mock))
      .resolves.toMatchObject({ supported: false, source: 'live-probe' });
    expect(mock.mock.calls.map(([url]) => url)).toEqual([
      ...Array(3).fill('https://gateway.example/Case/v1/chat/completions'), 'https://gateway.example/case/v1/chat/completions',
    ]);
  });

  it.each([false, true])('retries Responses only when the 400 rejects JSON format (stream=%s)', async (stream) => {
    const entry = protocols.find((x) => x.protocol === 'openai-responses')!;
    const mock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({
      error: { param: 'text.format', message: 'Unsupported value: json_object.' },
    }, { status: 400 })).mockResolvedValueOnce(Response.json({ status: 'completed', output_text: 'compatible response' }));
    const output = stream
      ? await invokeByokModelStream(configFor(entry), request, { onToken: vi.fn() }, mock)
      : await invokeByokModel(configFor(entry), request, mock);
    const [before, after] = mock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    const { text, ...expected } = before;
    expect(text).toEqual({ format: { type: 'json_object' } });
    expect(after).toEqual(expected);
    expect(output.rawText).toBe('compatible response');
  });

  it('rejects Responses SSE error events before treating partial text as complete', async () => {
    const entry = protocols.find((x) => x.protocol === 'openai-responses')!;
    const mock = vi.fn<typeof fetch>().mockResolvedValue(new Response(sse({ type: 'error', message: 'upstream fixture' }), {
      headers: { 'content-type': 'text/event-stream' },
    }));
    await expect(invokeByokModelStream(configFor(entry), request, { onToken: vi.fn() }, mock)).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' });
  });

  it.each(['deepseek-reasoner', 'o3-mini', 'gpt-5'])('omits unsupported chat sampling parameters for %s', async (model) => {
    const entry = protocols[0];
    const mock = vi.fn<typeof fetch>().mockResolvedValue(Response.json(entry.output));
    await invokeByokModel({ ...configFor(entry), model }, request, mock);
    const payload = JSON.parse(String(mock.mock.calls[0][1]?.body));
    for (const key of ['temperature', 'top_p', 'seed', 'response_format']) expect(payload).not.toHaveProperty(key);
    expect(payload[model === 'deepseek-reasoner' ? 'max_tokens' : 'max_completion_tokens']).toBe(4096);
  });

  it('relays Anthropic only on CORS failure and falls back to recommendations for unsupported /models', async () => {
    const entry = protocols.find((x) => x.protocol === 'anthropic-messages')!;
    const config = { ...configFor(entry), baseUrl: 'https://api.anthropic.com/v1', allowCloudProxyFallback: true };
    const mock = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('CORS')).mockResolvedValueOnce(Response.json(entry.output));
    expect((await invokeByokModel(config, request, mock)).rawText).toBe('你好世界');
    const [, relayed] = mock.mock.calls;
    expect(relayed[0]).toBe('/api/byok-proxy');
    const envelope = JSON.parse(String(relayed[1]?.body));
    expect(envelope).toMatchObject({ path: '/messages', method: 'POST', headers: { 'x-api-key': 'fixture', 'anthropic-version': '2023-06-01' } });
    expect(envelope.headers).not.toHaveProperty('anthropic-dangerous-direct-browser-access');
    mock.mockResolvedValueOnce(Response.json({}, { status: 404 }));
    expect(await fetchAvailableByokModels(config, mock)).toEqual(expect.arrayContaining([expect.stringMatching(/^claude-/)]));
    mock.mockResolvedValueOnce(Response.json({}, { status: 401 }));
    await expect(fetchAvailableByokModels(config, mock)).rejects.toMatchObject({ code: 'AUTH_FAILED' });
  });

  it('keeps local Ollama local and gives explicit CORS repair guidance', async () => {
    const entry = protocols.find((x) => x.protocol === 'ollama-chat')!;
    const mock = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('CORS'));
    await expect(fetchAvailableByokModels({ ...configFor(entry), allowCloudProxyFallback: true }, mock)).rejects.toMatchObject({ actionableFix: expect.stringContaining('OLLAMA_ORIGINS=*') });
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it('recognizes local and private DNS names, IPv4 ranges and IPv6 literals', () => {
    for (const host of ['localhost', '127.0.0.1', '[::1]', '0.0.0.0', 'model.local.', '10.0.0.1', '172.16.0.1', '172.31.255.1',
      '192.168.3.1', '169.254.0.1', '[fc00::1]', '[fd00::1]', '[fe80::1]', '[febf::1]']) {
      expect(isLocalOrPrivateUrl(`http://${host}:11434`), host).toBe(true);
    }
    for (const host of ['localhost.example', '172.32.0.1', '[fec0::1]', 'models.example']) {
      expect(isLocalOrPrivateUrl(`https://${host}`), host).toBe(false);
    }
  });

  it.each(['ollama', 'ollama-chat'] as const)('allows keyless %s on IPv6 and never relays the protocol', async (protocol) => {
    const config = { ...configFor(protocols[3]), protocol, baseUrl: 'http://[::1]:11434' };
    expect(isByokConfigUsable(config)).toBe(true);
    const opaque = { status: 0, type: 'opaque' } as Response;
    const mock = vi.fn<typeof fetch>().mockResolvedValueOnce(opaque).mockRejectedValueOnce(new TypeError('CORS'));
    await expect(fetchAvailableByokModels(config, mock)).rejects.toMatchObject({ actionableFix: expect.stringContaining('OLLAMA_ORIGINS=*') });
    await expect(invokeByokModel({ ...config, baseUrl: 'https://remote.example' }, request, mock)).rejects.toMatchObject({ code: 'CORS_OR_NETWORK' });
    expect(mock.mock.calls.map(([url]) => url)).toEqual(['http://[::1]:11434/api/tags', 'https://remote.example/api/chat']);
  });

  it('does not relay private endpoints on other protocols', async () => {
    const mock = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('CORS'));
    await expect(invokeByokModel({ ...configFor(protocols[0]), baseUrl: 'https://192.168.1.10/v1', allowCloudProxyFallback: true }, request, mock))
      .rejects.toMatchObject({ code: 'CORS_OR_NETWORK', actionableFix: expect.stringContaining('CORS') });
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it('recognizes an official endpoint only on the matching HTTPS origin, protocol and path segment', () => {
    const protocol = 'openai-compatible';
    expect(isVerifiedOfficialPublicPresetEndpoint(protocol, 'https://API.OPENAI.COM:443/v1/')).toBe(true);
    expect(isVerifiedOfficialPublicPresetEndpoint(protocol, 'https://api.openai.com/v1/child')).toBe(true);
    for (const url of ['http://api.openai.com/v1', 'https://api.openai.com:8443/v1', 'https://api.openai.com/v10',
      'https://api.openai.com/V1', 'https://api.openai.com.example/v1', 'https://api.anthropic.com/v1']) {
      expect(isVerifiedOfficialPublicPresetEndpoint(protocol, url), url).toBe(false);
    }
  });

  it.each([undefined, true])('uses cloud relay for a custom corporate DNS name only with explicit consent (%s)', async (allowCloudProxyFallback) => {
    const entry = protocols[0];
    const baseUrl = 'https://llm.corp.example/Case/v1';
    const config = { ...configFor(entry), baseUrl, allowCloudProxyFallback };
    saveByokConfig(config);
    const loaded = loadByokConfig();
    expect(loaded.allowCloudProxyFallback).toBe(allowCloudProxyFallback === true);
    const mock = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('CORS')).mockResolvedValueOnce(Response.json(entry.output));
    const reply = invokeByokModel(loaded, request, mock);
    if (allowCloudProxyFallback) {
      await expect(reply).resolves.toMatchObject({ rawText: '你好世界' });
      expect(mock).toHaveBeenCalledTimes(2);
      expect(mock.mock.calls[1][0]).toBe('/api/byok-proxy');
      expect(JSON.parse(String(mock.mock.calls[1][1]?.body))).toMatchObject({ baseUrl, path: '/chat/completions' });
    } else {
      await expect(reply).rejects.toMatchObject({ code: 'CORS_OR_NETWORK', actionableFix: expect.stringContaining('显式开启云中继') });
      expect(mock).toHaveBeenCalledTimes(1);
    }
    expect(mock.mock.calls[0][0]).toBe(`${baseUrl}/chat/completions`);
  });

  it('maps HTTPS_REQUIRED to a safety diagnostic without retrying the 400', async () => {
    const mock = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('CORS'))
      .mockResolvedValueOnce(Response.json({ code: 'HTTPS_REQUIRED' }, { status: 400 }));
    const config = { ...configFor(protocols[0]), allowCloudProxyFallback: true };
    await expect(invokeByokModel(config, request, mock)).rejects.toMatchObject({ code: 'HTTPS_REQUIRED', actionableFix: expect.stringContaining('HTTPS') });
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it.each(['deadline', 'caller'] as const)('aborts model listing on %s without falling back', async (source) => {
    const deadline = new AbortController();
    const caller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
    const mock = vi.fn<typeof fetch>((_url, options) => new Promise((_resolve, reject) => {
      options?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    }));
    const fetching = fetchAvailableByokModels(configFor(protocols[0]), mock, source === 'caller' ? caller.signal : undefined);
    const rejected = expect(fetching).rejects.toMatchObject({ code: source === 'caller' ? 'CANCELLED' : 'TIMEOUT' });
    if (source === 'caller') caller.abort();
    else deadline.abort(new DOMException('Timed out', 'TimeoutError'));
    await rejected;
    expect(timeout).toHaveBeenCalledExactlyOnceWith(15_000);
    expect(mock).toHaveBeenCalledTimes(1);
  });
});

describe('BYOK relay protocol boundary', () => {
  it('allows only declared paths and the exact Gemini streaming query', () => {
    for (const path of ['/models', '/chat/completions', '/responses', '/messages', '/api/tags', '/api/chat', '/api/generate',
      '/v1beta/models', '/v1beta/models/gemini-2.5-flash:generateContent', '/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse']) {
      expect(validateProxyTarget(relayRoot, path), path).toMatchObject({ ok: true });
    }
    for (const path of ['/models?', '/models?alt=sse', '/responses#', '/api/chat?stream=true', '/messages?beta=yes',
      '/v1beta/models/not/safe:generateContent', '/v1beta/models/not%2Fsafe:generateContent',
      '/v1beta/models/safe:generateContent?alt=sse', '/v1beta/models/safe:streamGenerateContent?alt=sse&extra=yes',
      '/v1beta/models/safe:streamGenerateContent?alt=sse#', '/v1beta/models/safe:streamGenerateContent?al%74=sse']) {
      expect(validateProxyTarget(relayRoot, path), path).toMatchObject({ ok: false });
    }
    for (const baseUrl of [`${relayRoot}?`, `${relayRoot}#`, 'https://@gateway.example', `${relayRoot}/abc/%2e%2e`]) {
      expect(validateProxyTarget(baseUrl, '/models'), baseUrl).toMatchObject({ ok: false });
    }
  });

  it('streams NDJSON and forwards only declared provider headers', async () => {
    const headers = new Headers();
    const res = {
      setHeader: (key: string, value: string) => headers.set(key, value),
      status: vi.fn(), write: vi.fn(), end: vi.fn(),
    };
    const upstream = vi.fn<typeof fetch>().mockResolvedValue(new Response('{"message":{"content":"fixture"}}\n', {
      headers: { 'content-type': 'application/x-ndjson' },
    }));
    await proxyHandler({ method: 'POST', headers: { 'sec-fetch-site': 'same-origin' }, body: {
      baseUrl: relayRoot, path: '/api/chat', method: 'POST', stream: true, payload: { model: 'fixture', stream: true }, headers: {
        Authorization: 'Bearer fixture', 'X-Api-Key': 'fixture', 'X-Goog-Api-Key': 'fixture',
        'Anthropic-Version': '2023-06-01', 'Anthropic-Beta': 'fixture', 'X-Forwarded-Host': 'ignored',
        Cookie: 'ignored', 'Anthropic-Dangerous-Direct-Browser-Access': 'true',
      },
    } }, res, { fetchImpl: upstream, lookupImpl: async () => [{ address: '104.18.2.3', family: 4 }] });
    expect(new Headers(upstream.mock.calls[0][1]?.headers)).toEqual(new Headers({
      accept: 'text/event-stream, application/json', 'content-type': 'application/json',
      authorization: 'Bearer fixture', 'x-api-key': 'fixture', 'x-goog-api-key': 'fixture',
      'anthropic-version': '2023-06-01', 'anthropic-beta': 'fixture',
    }));
    expect(headers.get('content-type')).toContain('ndjson');
    expect(res.write.mock.calls[0][0].toString()).toContain('fixture');
    expect(res.end).toHaveBeenCalled();
  });
});

const deepSeekConfig = { ...DEFAULT_BYOK_CONFIG, apiKey: 'fixture' };
const legacyFlash = 'deepseek-v4.1-flash';

describe('DeepSeek preset and structured requests', () => {
  it('defaults to the two official DeepSeek model IDs with relay disabled', () => {
    expect(DEFAULT_BYOK_CONFIG).toMatchObject({ model: 'deepseek-flash', allowCloudProxyFallback: false });
    expect(PROVIDER_PRESETS.find(({ id }) => id === 'deepseek')).toMatchObject({
      defaultModel: 'deepseek-flash', modelSuggestions: ['deepseek-flash', 'deepseek-v4-pro'],
    });
  });

  it.each([
    ['https://api.deepseek.com', legacyFlash, 'deepseek-flash'],
    ['https://API.DEEPSEEK.COM:443/v1/', legacyFlash, 'deepseek-flash'],
    ['https://api.deepseek.com/v1/custom', legacyFlash, legacyFlash],
    ['https://api.deepseek.com:9443/v1', legacyFlash, legacyFlash],
    ['http://api.deepseek.com/v1', legacyFlash, legacyFlash],
    ['https://gateway.example/v1', legacyFlash, legacyFlash],
    ['https://api.deepseek.com/v1', 'deepseek-reasoner', 'deepseek-reasoner'],
    ['https://api.deepseek.com/v1', 'deepseek-v4-pro', 'deepseek-v4-pro'],
  ])('loads model %s / %s as %s without retargeting key or consent', (baseUrl, model, expected) => {
    saveByokConfig({ ...deepSeekConfig, baseUrl, model, allowCloudProxyFallback: true });
    const boundSecret = sessionStorage.getItem(secretKey);
    const config = loadByokConfig();
    expect(config).toMatchObject({ model: expected, baseUrl, apiKey: deepSeekConfig.apiKey, allowCloudProxyFallback: true });
    expect(config.deepSeekModelMigrated).toBe(expected !== model ? true : undefined);
    expect(JSON.parse(localStorage.getItem(metaKey) ?? '')).toMatchObject({ model: expected });
    expect(sessionStorage.getItem(secretKey)).toBe(boundSecret);
  });

  it.each(['deepseek-flash', 'deepseek-v4-pro'])('disables thinking for official %s including streamed requests', async (model) => {
    const entry = protocols[0];
    const mock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(entry.output))
      .mockResolvedValueOnce(new Response(entry.streamBody, { headers: { 'Content-Type': 'text/event-stream' } }));
    await invokeByokModel({ ...deepSeekConfig, model, baseUrl: 'https://api.deepseek.com' }, request, mock);
    await invokeByokModelStream({ ...deepSeekConfig, model }, request, { onToken: vi.fn() }, mock);
    expect(mock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).thinking)).toEqual([
      { type: 'disabled' }, { type: 'disabled' },
    ]);
  });

  it('accepts an explicit opt-in to thinking on the official model', async () => {
    const mock = vi.fn<typeof fetch>().mockResolvedValue(Response.json(protocols[0].output));
    await invokeByokModel(deepSeekConfig, { ...request, disableThinking: false }, mock);
    expect(JSON.parse(String(mock.mock.calls[0][1]?.body)).thinking).toEqual({ type: 'enabled' });
  });

  it.each([
    ['https://gateway.example/v1', 'deepseek-flash', 'openai-chat-completions'],
    ['https://api.deepseek.com.example/v1', 'deepseek-v4-pro', 'openai-chat-completions'],
    ['https://api.deepseek.com:8443/v1', 'deepseek-flash', 'openai-chat-completions'],
    ['http://api.deepseek.com/v1', 'deepseek-flash', 'openai-chat-completions'],
    ['https://api.deepseek.com/v1/custom', 'deepseek-flash', 'openai-chat-completions'],
    ['https://api.deepseek.com/v1', 'deepseek-reasoner', 'openai-chat-completions'],
    ['https://api.deepseek.com/v1', 'deepseek-flash-preview', 'openai-chat-completions'],
    ['https://api.deepseek.com/v1', 'deepseek-flash', 'openai-responses'],
  ] as const)('omits thinking for %s using %s over %s', async (baseUrl, model, protocol) => {
    const output = protocols.find((entry) => entry.protocol === protocol)?.output;
    const mock = vi.fn<typeof fetch>().mockResolvedValue(Response.json(output));
    await invokeByokModel({ ...deepSeekConfig, baseUrl, model, protocol }, { ...request, disableThinking: true }, mock);
    expect(JSON.parse(String(mock.mock.calls[0][1]?.body))).not.toHaveProperty('thinking');
  });

  it('does not retry an invalid model and redacts request IDs and credentials from the diagnostic', async () => {
    const apiKey = ['mock', 'account', 'credential'].join('-');
    const keyFragment = 'sk-' + 'mock••5678';
    const requestId = 'test-trace-001';
    const mock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ error: {
      message: `The model retired-model does not exist. <b>Check model ID.</b> (request_id="${requestId}") API key: ${apiKey}, ${keyFragment}`,
    } }, { status: 400 }));
    const error = await invokeByokModel({ ...deepSeekConfig, apiKey }, request, mock).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'MODEL_INVALID', actionableFix: expect.stringContaining('The model retired-model does not exist. Check model ID.') });
    for (const privateValue of [apiKey, keyFragment, requestId, 'request_id', '<b>']) {
      expect(JSON.stringify(error)).not.toContain(privateValue);
    }
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Unsupported parameter: seed.', 'seed'],
    ['The model does not support JSON_OBJECT.', 'response_format'],
    ['The model does not support response_format of type json_object.', 'response_format'],
    ['The `thinking` parameter is not accepted.', 'thinking'],
  ])('only removes the rejected optional field for a 400 containing %s', async (message, removed) => {
    const mock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ error: { message } }, { status: 400 }))
      .mockResolvedValueOnce(Response.json(protocols[0].output));
    await invokeByokModel(deepSeekConfig, request, mock);
    expect(mock).toHaveBeenCalledTimes(2);
    const [initial, retried] = mock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    expect(initial).toHaveProperty(removed);
    const { [removed]: _rejected, ...retained } = initial;
    expect(retried).toEqual(retained);
  });

  it('removes a different rejected optional field on each retry', async () => {
    const mock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ error: { message: 'Unsupported parameter: seed.' } }, { status: 400 }))
      .mockResolvedValueOnce(Response.json({ error: { message: 'Thinking is not supported.' } }, { status: 400 }))
      .mockResolvedValueOnce(Response.json(protocols[0].output));
    await expect(invokeByokModel(deepSeekConfig, request, mock)).resolves.toMatchObject({ rawText: '你好世界' });
    expect(mock).toHaveBeenCalledTimes(3);
    const [initial, firstRetry, secondRetry] = mock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    const { seed, ...withoutSeed } = initial;
    const { thinking, ...withoutThinking } = withoutSeed;
    expect(seed).toBeDefined();
    expect(thinking).toBeDefined();
    expect(firstRetry).toEqual(withoutSeed);
    expect(secondRetry).toEqual(withoutThinking);
  });

  it.each([400, 404, 422])('surfaces bounded JSON diagnostics for HTTP %s without an unrelated retry', async (status) => {
    const cancel = vi.fn();
    const message = 'Invalid credentials. The request included seed.';
    const stream = new ReadableStream({
      start: (controller) => controller.enqueue(new TextEncoder().encode(JSON.stringify({
        error: { message, detail: 'x'.repeat(1_000), lateField: 'never read' },
      }))),
      cancel,
    });
    const mock = vi.fn<typeof fetch>().mockResolvedValue(new Response(stream, { status }));
    await expect(invokeByokModel(deepSeekConfig, request, mock)).rejects.toMatchObject({ code: 'UPSTREAM_ERROR', actionableFix: message });
    expect(mock).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('proves connectivity only with a parsed JSON object and an affirmative value', async () => {
    const reply = (content: string) => Response.json({ model: 'deepseek-flash', choices: [{ message: { content }, finish_reason: 'stop' }] });
    const mock = vi.fn<typeof fetch>().mockResolvedValueOnce(reply('{"ok":true}<|endoftext|>'))
      .mockResolvedValueOnce(reply('{"ok":false}')).mockResolvedValueOnce(reply('The endpoint says OK.'))
      .mockResolvedValueOnce(reply('')).mockResolvedValueOnce(new Response('malformed wire JSON', { status: 200 }));
    await expect(testByokConnection(deepSeekConfig, mock)).resolves.toMatchObject({ ok: true, modelEcho: 'deepseek-flash' });
    expect(mock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(mock.mock.calls[0][1]?.body))).toMatchObject({ max_tokens: 96, response_format: { type: 'json_object' } });
    await expect(testByokConnection(deepSeekConfig, mock)).resolves.toMatchObject({ ok: false });
    await expect(testByokConnection(deepSeekConfig, mock)).rejects.toMatchObject({ code: 'INVALID_JSON' });
    await expect(testByokConnection(deepSeekConfig, mock)).rejects.toMatchObject({ code: 'EMPTY_RESPONSE' });
    await expect(testByokConnection(deepSeekConfig, mock)).rejects.toMatchObject({ code: 'INVALID_JSON' });
  });
});

describe('Vision probe with two images and a no-image control', () => {
  it('ignores old positive cache entries and only caches the verified three-call result', async () => {
    const target = buildByokTargetIdentity(deepSeekConfig.protocol, deepSeekConfig.baseUrl);
    localStorage.setItem('rmp_byok_vision_probe_v2', JSON.stringify({
      [`${target}::${deepSeekConfig.model}`]: { supported: true, checkedAt: Date.now(), reason: 'old' },
    }));
    const mock = mockVisionAnswers(vi.fn<typeof fetch>(), 'openai-chat-completions');
    await expect(probeVisionCapability(deepSeekConfig, mock)).resolves.toMatchObject({ supported: true, source: 'live-probe' });
    expect(mock).toHaveBeenCalledTimes(3);
    const prompts = mock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    for (const payload of prompts) expect(payload).toMatchObject({ max_tokens: 96, model: 'deepseek-flash', thinking: { type: 'disabled' } });
    const [first, reversed, control] = prompts.map(({ messages }) => messages.at(-1).content);
    expect(first[0].text).toBe(control);
    expect(reversed[0].text).toBe(control);
    for (const [image, expected] of [[first, [[255, 0, 0], [0, 0, 255]]], [reversed, [[0, 0, 255], [255, 0, 0]]]]) {
      const url = image[1].image_url.url as string;
      expect(url).toMatch(/^data:image\/png;base64,[\w+/=]+$/);
      const png = Buffer.from(url.split(',')[1], 'base64');
      expect(png.toString('ascii', 37, 41)).toBe('IDAT');
      const pixels = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
      const endOfRow = 1 + png.readUInt32BE(16) * 3;
      expect([Array.from(pixels.subarray(1, 4)), Array.from(pixels.subarray(endOfRow - 3, endOfRow))]).toEqual(expected);
    }
    expect(localStorage.getItem(visionCacheKey)).toContain('"supported":true');
    await expect(probeVisionCapability(deepSeekConfig, mock)).resolves.toMatchObject({ supported: true, source: 'cache' });
    expect(mock).toHaveBeenCalledTimes(3);
  });

  it('classifies official Pro as text only in auto mode and still honors explicit override', async () => {
    const mock = vi.fn<typeof fetch>();
    const config = { ...deepSeekConfig, model: 'deepseek-v4-pro' };
    expect(isLikelyVisionModel(config)).toBe(false);
    expect(isLikelyVisionModel(deepSeekConfig)).toBe(true);
    await expect(probeVisionCapability(config, mock)).resolves.toMatchObject({ supported: false, source: 'provider-capability' });
    await expect(probeVisionCapability({ ...config, visionOverride: 'supported' }, mock)).resolves.toMatchObject({ supported: true, source: 'user-override' });
    expect(mock).not.toHaveBeenCalled();
  });

  it.each([
    ['fixed image answer', [visionAnswers[0], visionAnswers[0], visionAnswers[2]]],
    ['null answer', [null, visionAnswers[1], visionAnswers[2]]],
    ['unknown colors with an image', [visionAnswers[2], visionAnswers[1], visionAnswers[2]]],
    ['hallucination in the no-image response', [visionAnswers[0], visionAnswers[1], visionAnswers[0]]],
  ])('writes a negative result for %s', async (_label, answers) => {
    const mock = mockVisionAnswers(vi.fn<typeof fetch>(), 'openai-chat-completions', answers as unknown[]);
    await expect(probeVisionCapability(deepSeekConfig, mock)).resolves.toMatchObject({ supported: false, source: 'live-probe' });
    await expect(probeVisionCapability(deepSeekConfig, mock)).resolves.toMatchObject({ supported: false, source: 'cache' });
    expect(mock).toHaveBeenCalledTimes(3);
  });

  it.each(['length', 'tool_calls', null])('cannot confirm vision with finish_reason %s', async (finish_reason) => {
    const mock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      choices: [{ message: { content: JSON.stringify(visionAnswers[0]) }, finish_reason }],
    }));
    await expect(probeVisionCapability(deepSeekConfig, mock)).resolves.toMatchObject({ supported: false, source: 'pending' });
    expect(localStorage.getItem(visionCacheKey)).toBeNull();
  });

  it.each(['network', 429, 503])('leaves vision pending and retries live after %s', async (failure) => {
    const mock = mockVisionAnswers(vi.fn<typeof fetch>(), 'openai-chat-completions', [visionAnswers[0]]);
    if (typeof failure === 'number') mock.mockResolvedValueOnce(new Response(null, { status: failure }));
    else mock.mockRejectedValueOnce(new TypeError('Network failure'));
    mockVisionAnswers(mock, 'openai-chat-completions');
    await expect(probeVisionCapability(deepSeekConfig, mock)).resolves.toMatchObject({ supported: false, source: 'pending', cached: false });
    expect(localStorage.getItem(visionCacheKey)).toBeNull();
    await expect(probeVisionCapability(deepSeekConfig, mock)).resolves.toMatchObject({ supported: true, source: 'live-probe' });
    expect(mock).toHaveBeenCalledTimes(5);
  });
});

describe('Balanced JSON extraction', () => {
  it('reads JSON, a JSON fence and a unique balanced object with escaped quotes and braces', () => {
    const object = { value: '{"escaped"}', nested: [{ path: 'a\\b' }] };
    const json = JSON.stringify(object);
    const fenced = ['```json', json, '```'].join('\r\n');
    for (const text of [json, fenced, `Result:\n${json}\nFinished.`]) {
      expect(extractBalancedJsonObject(text)).toEqual(object);
    }
  });

  it('rejects truncated, non-object and ambiguous replies unless validation selects exactly one object', () => {
    for (const text of ['{"outer":{"ok":true}', '[{"ok":true}]', 'null', '{"ok":true} {"ok":false}']) {
      expect(extractBalancedJsonObject(text)).toBeNull();
    }
    const validate = (value: Record<string, unknown>) => value.ok === true;
    expect(extractBalancedJsonObject('{"ok":false}\n{"ok":true}', { validate })).toEqual({ ok: true });
    expect(extractBalancedJsonObject('{"ok":true}\n{"ok":true}', { validate })).toBeNull();
  });

  it('strips only configured control tokens at boundaries while preserving the same text inside JSON strings', () => {
    const options = { allowDeepSeekControlTokenStrip: true };
    const inner = 'quote"<|endoftext|> and <｜end▁of▁sentence｜>';
    const marked = `<|endoftext|>{"inner":${JSON.stringify(inner)},"status":<|endoftext|>null}<｜end▁of▁sentence｜>`;
    expect(extractBalancedJsonObject(marked)).toBeNull();
    expect(extractBalancedJsonObject(marked, options)).toEqual({ inner, status: null });
    expect(extractBalancedJsonObject(JSON.stringify({ inner }))).toEqual({ inner });
    for (const text of ['{"n":1<|endoftext|>2}', '{"ok":tr<|endoftext|>ue}', '{"n":<|not-a-control-token|>1}']) {
      expect(extractBalancedJsonObject(text, options)).toBeNull();
    }
  });
});

describe('Explicit cloud relay consent', () => {
  it.each([undefined, false, true])('requires opt-in for official DeepSeek (%s)', async (allowCloudProxyFallback) => {
    const mock = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('CORS'))
      .mockResolvedValueOnce(Response.json(protocols[0].output));
    const pending = invokeByokModel({ ...deepSeekConfig, allowCloudProxyFallback }, request, mock);
    if (allowCloudProxyFallback) {
      await expect(pending).resolves.toMatchObject({ rawText: '你好世界' });
      expect(mock).toHaveBeenCalledTimes(2);
      const [url, init] = mock.mock.calls[1];
      expect(url).toBe('/api/byok-proxy');
      expect(JSON.parse(String(init?.body))).toMatchObject({ baseUrl: deepSeekConfig.baseUrl, payload: { thinking: { type: 'disabled' } } });
    } else {
      await expect(pending).rejects.toMatchObject({ code: 'CORS_OR_NETWORK' });
      expect(mock).toHaveBeenCalledTimes(1);
    }
  });

  it('allows an explicitly opted-in public Ollama endpoint to use the relay', async () => {
    const entry = protocols[3];
    const config = { ...configFor(entry), baseUrl: 'https://ollama.example', allowCloudProxyFallback: true };
    const mock = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('CORS')).mockResolvedValueOnce(Response.json(entry.output));
    await expect(invokeByokModel(config, request, mock)).resolves.toMatchObject({ rawText: '你好世界' });
    expect(mock.mock.calls.map(([url]) => url)).toEqual(['https://ollama.example/api/chat', '/api/byok-proxy']);
  });

  it('does not carry consent across an in-flight target change', async () => {
    const config = { ...deepSeekConfig, allowCloudProxyFallback: true };
    const mock = vi.fn<typeof fetch>().mockImplementation(async () => {
      config.baseUrl = 'https://gateway.example/v1';
      throw new TypeError('CORS');
    });
    await expect(invokeByokModel(config, request, mock)).rejects.toMatchObject({ code: 'CORS_OR_NETWORK' });
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it('preserves the error envelope and request fields through the relay', async () => {
    const message = { error: { message: 'Model Not Exist', code: 'model_not_found' } };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json(message, { status: 400 }));
    const setHeader = vi.fn();
    const send = vi.fn();
    const status = vi.fn(() => ({ send }));
    const payload = { model: 'deepseek-flash', thinking: { type: 'disabled' }, response_format: { type: 'json_object' } };
    await proxyHandler({ method: 'POST', headers: { 'sec-fetch-site': 'same-origin' }, body: {
      baseUrl: deepSeekConfig.baseUrl, path: '/chat/completions', method: 'POST', payload,
    } }, { setHeader, status }, { fetchImpl, lookupImpl: async () => [{ address: '104.18.2.3', family: 4 }] });
    expect(JSON.parse(String(fetchImpl.mock.calls[0][1]?.body))).toEqual(payload);
    expect(status).toHaveBeenCalledExactlyOnceWith(400);
    expect(JSON.parse(String(send.mock.calls[0][0]))).toEqual(message);
  });
});

describe('BYOK settings model listing', () => {
  const renderSettings = (config: ByokConfig) => {
    const onSave = vi.fn();
    render(createElement(ByokSettingsModal, { isOpen: true, config, onSave, onClose: vi.fn() }));
    return onSave;
  };
  const listingConfig = { ...deepSeekConfig, apiKey: ['fixture', 'account', 'credential'].join('-') };
  const modelList = (...ids: string[]) => Response.json({ data: ids.map((id) => ({ id })) });
  const selectedModel = () => (screen.getByRole('combobox') as HTMLInputElement).value;

  it.each([
    [legacyFlash, ['deepseek-alternate', 'deepseek-flash'], 'deepseek-flash'],
    ['deepseek-flash', ['deepseek-v4-pro', legacyFlash], legacyFlash],
  ] as const)('swaps the unavailable preset value %s to an available model from %j', async (model, models, expected) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(modelList(...models));
    vi.stubGlobal('fetch', fetcher);
    renderSettings({ ...listingConfig, model });
    await screen.findByText(`原预设模型已不可用，已切换到 ${expected}。`, {}, { timeout: 2_000 });
    expect(selectedModel()).toBe(expected);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('keeps the official preset model and prompts manual selection when only Pro is listed', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(modelList('deepseek-v4-pro'));
    vi.stubGlobal('fetch', fetcher);
    renderSettings(listingConfig);
    await screen.findByText('未找到可用的 DeepSeek Flash 模型，已保留当前模型；请从列表手动选择。', {}, { timeout: 2_000 });
    expect(selectedModel()).toBe('deepseek-flash');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('keeps a model typed after the automatic request began', async () => {
    let complete: (response: Response) => void = () => {};
    const fetcher = vi.fn<typeof fetch>(() => new Promise((resolve) => { complete = resolve; }));
    vi.stubGlobal('fetch', fetcher);
    renderSettings({ ...listingConfig, model: legacyFlash });
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1), { timeout: 2_000 });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'manually-picked-model' } });
    await act(async () => complete(modelList('deepseek-flash')));
    expect(selectedModel()).toBe('manually-picked-model');
    expect(screen.queryByText(/原预设模型已不可用/)).toBeNull();
  });

  it('preserves a custom gateway model and discards a stale official listing after target and key changes', async () => {
    let resolveOfficial: (response: Response) => void = () => {};
    const fetcher = vi.fn<typeof fetch>().mockImplementationOnce(() => new Promise((resolve) => { resolveOfficial = resolve; }))
      .mockResolvedValueOnce(modelList('gateway-alternative'));
    vi.stubGlobal('fetch', fetcher);
    renderSettings({ ...listingConfig, model: 'deepseek-v4-pro' });
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1), { timeout: 2_000 });
    fireEvent.change(screen.getByLabelText(/API Base URL/), { target: { value: 'https://gateway.example/v1' } });
    const apiKeyInput = screen.getByLabelText('API Key') as HTMLInputElement;
    expect(apiKeyInput.value).toBe('');
    expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
    fireEvent.change(apiKeyInput, { target: { value: ['gateway', 'fixture', 'credential'].join('-') } });
    await act(async () => resolveOfficial(modelList('deepseek-flash')));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2), { timeout: 2_000 });
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(['https://api.deepseek.com/v1/models', 'https://gateway.example/v1/models']);
    expect(selectedModel()).toBe('deepseek-v4-pro');
    expect(screen.queryByText(/原预设模型已不可用/)).toBeNull();
  });

  it('keeps a saved user-selected model even when it is missing from the listing', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValueOnce(modelList('deepseek-flash')));
    renderSettings({ ...listingConfig, model: 'deepseek-v4-pro' });
    await screen.findByRole('combobox', { name: /已拉取|1 个/ }, { timeout: 2_000 });
    expect(selectedModel()).toBe('deepseek-v4-pro');
  });

  it('keeps the current model and gives an explicit retry hint after automatic listing fails', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('CORS')));
    renderSettings(listingConfig);
    await screen.findByText('自动拉取模型失败，请点击「拉取模型」重试。', {}, { timeout: 2_000 });
    expect(selectedModel()).toBe('deepseek-flash');
    expect((screen.getByRole('button', { name: '拉取模型' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('shows the relay option for the official preset and saves explicit consent', async () => {
    const onSave = renderSettings(DEFAULT_BYOK_CONFIG);
    const toggle = screen.getByRole('checkbox', { name: '直连受阻时允许经本站中继' }) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(screen.getByText(/本站服务器会收到 API Key 和请求内容/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(toggle);
      fireEvent.click(screen.getByRole('button', { name: '保存' }));
    });
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ allowCloudProxyFallback: true }));
  });
});
