import { afterEach, describe, expect, it, vi } from 'vitest';
import proxyHandler, { validateProxyTarget } from '../../api/byok-proxy';
import {
  BYOK_PROTOCOL_METADATA, buildByokTargetIdentity, fetchAvailableByokModels, invokeByokModel, invokeByokModelStream,
  isByokConfigUsable, isLocalOrPrivateUrl, isVerifiedOfficialPublicPresetEndpoint,
  loadByokConfig, normalizeByokProtocol, probeVisionCapability, saveByokConfig,
  type ByokConfig, type CanonicalByokProtocol, type StructuredLlmRequest,
} from '../byok/byokClient';

const relayRoot = 'https://gateway.example';
const metaKey = 'rmp_byok_meta_v1';
const secretKey = 'rmp_byok_secret_v1';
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

afterEach(() => {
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
    const mock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(entry.modelList))
      .mockResolvedValueOnce(Response.json(entry.output));
    expect(await fetchAvailableByokModels(configFor(entry), mock)).toEqual(['fixture-model']);
    expect(mock.mock.calls[0]).toEqual([entry.modelEndpoint, expect.objectContaining({ method: 'GET' })]);
    const probe = await probeVisionCapability(configFor(entry), mock, { bypassCache: true });
    expect(probe).toMatchObject({ supported: true, source: 'live-probe' });
    expect(mock.mock.calls[1][0]).toBe(entry.url);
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
    ['openai-chat-completions', { choices: [{ message: { content: 'partial' }, finish_reason: 'length' }] }, 'INCOMPLETE_RESPONSE', 'length'],
    ['openai-chat-completions', { choices: [{ message: { content: 'partial' }, finish_reason: 'unknown' }] }, 'INCOMPLETE_RESPONSE', 'unknown'],
    ['openai-responses', { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output_text: 'partial' }, 'INCOMPLETE_RESPONSE', 'max_output_tokens'],
    ['openai-responses', { status: 'failed', output_text: 'partial' }, 'INCOMPLETE_RESPONSE', 'failed'],
    ['openai-responses', { status: 'in_progress', output_text: 'partial' }, 'INCOMPLETE_RESPONSE', 'in_progress'],
    ['anthropic-messages', { stop_reason: 'max_tokens', content: [{ type: 'text', text: 'partial' }] }, 'INCOMPLETE_RESPONSE', 'max_tokens'],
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
    const mock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(protocols[0].output))
      .mockResolvedValueOnce(new Response('image input is unsupported', { status: 400 }));
    await expect(probeVisionCapability(config, mock)).resolves.toMatchObject({ supported: true, source: 'live-probe' });
    await expect(probeVisionCapability(config, mock)).resolves.toMatchObject({ supported: true, source: 'cache' });
    await expect(probeVisionCapability({ ...config, baseUrl: 'https://gateway.example/case/v1' }, mock))
      .resolves.toMatchObject({ supported: false, source: 'live-probe' });
    expect(mock.mock.calls.map(([url]) => url)).toEqual([
      'https://gateway.example/Case/v1/chat/completions', 'https://gateway.example/case/v1/chat/completions',
    ]);
  });

  it.each([false, true])('retries Responses 400 without JSON format (stream=%s)', async (stream) => {
    const entry = protocols.find((x) => x.protocol === 'openai-responses')!;
    const mock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({}, { status: 400 }))
      .mockResolvedValueOnce(Response.json({ status: 'completed', output_text: 'compatible response' }));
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
    const config = { ...configFor(entry), baseUrl: 'https://api.anthropic.com/v1' };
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
    const rejected = expect(fetching).rejects.toMatchObject({ code: 'CORS_OR_NETWORK', message: expect.stringContaining('超时或已取消') });
    (source === 'caller' ? caller : deadline).abort();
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
