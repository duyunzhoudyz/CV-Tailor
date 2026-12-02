// @vitest-environment node

import { generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clientLicensePublicKey } from '../../vite.config';
import {
  DEFAULT_BYOK_CONFIG, fetchAvailableByokModels, invokeByokModel, invokeByokModelStream,
  type ByokConfig, type StructuredLlmRequest,
} from '../byok/byokClient';
import { extractBalancedJsonObject } from '../byok/jsonExtractor';
import { translateResumeIncrementalWithByok } from '../core/bilingualTranslator';
import { refineResumeWithByokParser } from '../core/documentParser/aiResumeMapper';
import { mapRawTextToResumeByRules } from '../core/documentParser/ruleResumeMapper';
import { createResumePrivacyRedactor, maskDocumentForPrivacy } from '../core/importExport';
import { redeemSingleUseLicense, transferLicenseToCurrentDevice } from '../core/licenseService';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';

const gateway: ByokConfig = {
  ...DEFAULT_BYOK_CONFIG, baseUrl: 'https://gateway.example/v1', apiKey: 'fixture-key', model: 'fixture-model',
};
const deepSeek = { ...gateway, baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-flash' };
const request: StructuredLlmRequest = {
  systemPrompt: 'system', userPrompt: 'user', deterministicSeedInput: 'wave-1', jsonMode: true,
};
const chatReply = (content = '{"ok":true}') => ({ choices: [{ message: { content }, finish_reason: 'stop' }] });
const denied = (message: string, fields?: { code: string; param: string }) =>
  Response.json({ error: { message, ...fields } }, { status: 400 });
const requestBody = (init?: RequestInit) => JSON.parse(String(init?.body)) as Record<string, unknown>;
const maxResponseBytes = 4 * 1024 * 1024;

function streamResponse(chunks: Uint8Array[], headers: HeadersInit = {}) {
  const cancel = vi.fn();
  const stream = new ReadableStream({
    pull(controller) {
      const chunk = chunks.shift();
      if (chunk) controller.enqueue(chunk);
      else controller.close();
    },
    cancel,
  });
  return { cancel, response: new Response(stream, { headers }) };
}

describe('BYOK compatibility and response limits', () => {
  it.each([
    ['kimi-k2.5', 'https://api.moonshot.cn/v1'],
    ['deepseek-r1', gateway.baseUrl],
    ['qwen/qwq-32b', gateway.baseUrl],
  ])('omits sampling controls for %s', async (model, baseUrl) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(chatReply()));
    await invokeByokModel({ ...gateway, baseUrl, model }, request, fetcher);
    const payload = requestBody(fetcher.mock.calls[0][1]);
    expect(payload).toMatchObject({ model, max_tokens: 4096 });
    for (const field of ['temperature', 'top_p', 'seed']) expect(payload).not.toHaveProperty(field);
  });

  it('drops a list of unsupported fields together and retries subsequent reported fields', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(denied('Unsupported parameters: ["temperature", "top_p", "messages"]'))
      .mockResolvedValueOnce(denied('The request parameter is unavailable.', { code: 'unsupported_parameter', param: 'seed' }))
      .mockResolvedValueOnce(denied('The `response_format` option is not allowed.'))
      .mockResolvedValueOnce(Response.json(chatReply()));
    await expect(invokeByokModel(gateway, request, fetcher)).resolves.toMatchObject({ rawText: '{"ok":true}' });
    const [initial, second, third, fourth] = fetcher.mock.calls.map(([, init]) => requestBody(init));
    const { temperature, top_p, seed, response_format, ...required } = initial;
    expect([temperature, top_p]).toEqual([0, 1]);
    expect(second).toEqual({ ...required, seed, response_format });
    expect(third).toEqual({ ...required, response_format });
    expect(fourth).toEqual(required);
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it.each([
    ['Unsupported parameters: ["responseMimeType", "topP"]', { maxOutputTokens: 4096, temperature: 0 }],
    ['Unknown name "generation_config.response_mime_type"', { maxOutputTokens: 4096, temperature: 0, topP: 1 }],
    ['This endpoint does not support JSON mode.', { maxOutputTokens: 4096, temperature: 0, topP: 1 }],
  ])('retries Gemini once without the rejected JSON setting for %s', async (message, generationConfig) => {
    const config = {
      ...gateway, protocol: 'gemini-generate-content' as const, model: 'gemini-flash',
    };
    const reply = { candidates: [{ content: { parts: [{ text: '{"ok":true}' }] }, finishReason: 'STOP' }] };
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(denied(message))
      .mockResolvedValueOnce(Response.json(reply));

    await expect(invokeByokModel(config, request, fetcher)).resolves.toMatchObject({ rawText: '{"ok":true}' });
    expect(fetcher).toHaveBeenCalledTimes(2);
    const [initial, retry] = fetcher.mock.calls.map(([, init]) => requestBody(init));
    expect(initial.generationConfig).toEqual({
      maxOutputTokens: 4096, temperature: 0, topP: 1, responseMimeType: 'application/json',
    });
    expect(retry).toEqual({ ...initial, generationConfig });
  });

  it('stops after three retries and preserves the final 400 diagnostic', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(denied('Unknown parameter: seed.'))
      .mockResolvedValueOnce(denied('`temperature` and `top_p` are not supported.'))
      .mockResolvedValueOnce(denied('Thinking is not supported.'))
      .mockResolvedValueOnce(denied('Unsupported format: response_format.'));
    await expect(invokeByokModel(deepSeek, request, fetcher)).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR', actionableFix: 'Unsupported format: response_format.',
    });
    expect(fetcher).toHaveBeenCalledTimes(4);
    const payload = requestBody(fetcher.mock.calls[3][1]);
    expect(payload).toHaveProperty('response_format');
    for (const field of ['seed', 'temperature', 'top_p', 'thinking']) expect(payload).not.toHaveProperty(field);
  });

  it('sets Anthropic temperature to zero except when thinking is requested', async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () =>
      Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'reply' }] }));
    const anthropic = { ...gateway, protocol: 'anthropic-messages' as const };
    await invokeByokModel(anthropic, request, fetcher);
    await invokeByokModel(anthropic, { ...request, disableThinking: false }, fetcher);
    expect(requestBody(fetcher.mock.calls[0][1])).toHaveProperty('temperature', 0);
    expect(requestBody(fetcher.mock.calls[1][1])).not.toHaveProperty('temperature');
  });

  it.each(['v1', 'v1beta'])('keeps a custom Gemini /%s version for list, generation and streaming', async (version) => {
    const baseUrl = `https://gateway.example/api/v1/gemini/${version}`;
    const config = { ...gateway, protocol: 'gemini-generate-content' as const, baseUrl: `${baseUrl}/`, model: 'gemini-flash' };
    const reply = { candidates: [{ content: { parts: [{ text: '{}' }] }, finishReason: 'STOP' }] };
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ models: [{ name: 'models/gemini-flash' }] }))
      .mockResolvedValueOnce(Response.json(reply))
      .mockResolvedValueOnce(new Response(`data: ${JSON.stringify(reply)}\n\n`, { headers: { 'content-type': 'text/event-stream' } }));
    await expect(fetchAvailableByokModels(config, fetcher)).resolves.toEqual(['gemini-flash']);
    await invokeByokModel(config, request, fetcher);
    await invokeByokModelStream(config, request, { onToken: vi.fn() }, fetcher);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      `${baseUrl}/models`, `${baseUrl}/models/gemini-flash:generateContent`,
      `${baseUrl}/models/gemini-flash:streamGenerateContent?alt=sse`,
    ]);
  });

  it('cancels a response whose declared size already exceeds the limit', async () => {
    const { cancel, response } = streamResponse([new Uint8Array(1), new Uint8Array(1)], {
      'content-length': String(maxResponseBytes + 1),
    });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);
    await expect(invokeByokModel(gateway, request, fetcher)).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR', message: expect.stringContaining('4 MiB'), details: { incompleteReason: 'response_too_large' },
    });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('counts actual response bytes before parsing JSON even with a misleading content length', async () => {
    const encoder = new TextEncoder();
    const bytes = encoder.encode(JSON.stringify(chatReply('界'.repeat(1_400_000))));
    const { cancel, response } = streamResponse([bytes.subarray(0, maxResponseBytes), bytes.subarray(maxResponseBytes), encoder.encode(' ')], {
      'content-type': 'application/json', 'content-length': '100',
    });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);
    await expect(invokeByokModel(gateway, request, fetcher)).rejects.toMatchObject({ details: { incompleteReason: 'response_too_large' } });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('counts bytes across SSE frames and cancels at the first over-limit chunk', async () => {
    const onToken = vi.fn();
    const encoder = new TextEncoder();
    const first = encoder.encode('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n');
    const { cancel, response } = streamResponse([
      first, new Uint8Array(maxResponseBytes).fill(32), encoder.encode('\n\ndata: [DONE]\n\n'),
    ], { 'content-type': 'text/event-stream' });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);
    await expect(invokeByokModelStream(gateway, request, { onToken }, fetcher)).rejects.toMatchObject({ details: { incompleteReason: 'response_too_large' } });
    expect(onToken).toHaveBeenCalledExactlyOnceWith('partial', 'partial');
    expect(cancel).toHaveBeenCalledOnce();
  });
});

describe('JSON extraction and caller policy', () => {
  it('drops closed thinking blocks with valid drafts or unmatched braces and preserves literal tags in JSON strings', () => {
    const raw = '<think>{"draft":true} and then {"unclosed</think><thought>[{</thought>\n{"answer":"literal <think>tag</think>"}';
    expect(extractBalancedJsonObject(raw)).toEqual({ answer: 'literal <think>tag</think>' });
    expect(extractBalancedJsonObject('<think>{"draft":true}</think>')).toBeNull();
  });

  it.each(['```json', '```'])('extracts an embedded %s fence after prose with an unmatched brace', (fence) => {
    expect(extractBalancedJsonObject(`Here is my answer {\n${fence}\n{"ok":true}\n\`\`\`\nDone.`)).toEqual({ ok: true });
  });

  it('tries the text after an unclosed thinking tag and rejects two eligible fenced answers', () => {
    expect(extractBalancedJsonObject('<think>An unfinished paragraph\n{"ok":true}')).toEqual({ ok: true });
    expect(extractBalancedJsonObject('```json\n{"ok":true}\n```\n```\n{"ok":false}\n```')).toBeNull();
  });

  it.each(['think', 'thought'])('strips %s prefixes while preserving quoted closing tags', (tag) => {
    const closing = `</${tag}>`;
    const value = { answer: closing, quoted: `Escaped "${closing}" and a control token <|im_end|>` };
    const json = JSON.stringify(value);
    expect(extractBalancedJsonObject(json, { allowDeepSeekControlTokenStrip: true })).toEqual(value);
    expect(extractBalancedJsonObject(`<${tag}>Unfinished thought\n${json}`)).toEqual(value);
    expect(extractBalancedJsonObject(`Draft {"ok":false} mentions "${closing}".\n${closing}\n${json}`)).toEqual(value);
    expect(extractBalancedJsonObject(`<${tag}>Draft "${closing}" and {"ok":false}\n${closing}\n${json}`)).toEqual(value);
  });

  it('applies the official DeepSeek marker policy in translation and document mapping', async () => {
    const source = { rawText: 'Alice\n后端工程师', fileName: 'resume.txt', sourceFormat: 'text' as const };
    const ruleBaseline = mapRawTextToResumeByRules(source);
    const doc = structuredClone(ruleBaseline.document);
    doc.basics = { ...doc.basics, fullName: 'Alice', headline: '后端工程师', location: '', yearsOfExperience: '', summary: '' };
    const content = [
      '<think>{"draft":{</think>Final answer:', '```json',
      '{"basics":{"fullName":"Alice","headline":"Backend Engineer","location":"","yearsOfExperience":"","summary":""}}',
      '```', '<|endoftext|>',
    ].join('\n');
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json(chatReply(content)));
    await expect(translateResumeIncrementalWithByok({ doc, config: deepSeek, fetchImpl: fetcher })).resolves.toMatchObject({
      overlay: { basics: { headline: 'Backend Engineer' } },
    });
    await expect(translateResumeIncrementalWithByok({ doc, config: gateway, fetchImpl: fetcher })).resolves.toMatchObject({ interruptedBy: 'INVALID_JSON' });
    await expect(refineResumeWithByokParser({ ...source, ruleBaseline, config: deepSeek, fetchImpl: fetcher })).resolves.toMatchObject({ basics: { headline: 'Backend Engineer' } });
    await expect(refineResumeWithByokParser({ ...source, ruleBaseline, config: gateway, fetchImpl: fetcher })).rejects.toThrow();
  });
});

describe('Résumé privacy redaction', () => {
  it('redacts complete English names and locations, preserving words that merely contain them', () => {
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.locale = 'en-US';
    doc.basics.location = 'Bay Area, Menlo Park / Open to Remote';
    const sample = doc.experience[0];
    doc.experience = ['Meta', 'Data', 'AI', 'On'].map((company, index) => ({ ...sample, id: `privacy-${index}`, company, location: '' }));
    doc.basics.summary = 'Meta, Data, AI, On. Bay Area. Menlo Park. Open to Remote. open-source metadata database email ongoing; Area and Park.';
    const expected = '[Redacted], [Redacted], [Redacted], [Redacted]. [Redacted]. [Redacted]. [Redacted]. open-source metadata database email ongoing; Area and Park.';
    expect(maskDocumentForPrivacy(doc).basics.summary).toBe(expected);
    expect(createResumePrivacyRedactor(doc)(expected)).toBe(expected);
  });

  it('redacts a Chinese city in prose while preserving its namesake schools', () => {
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.locale = 'zh-CN';
    doc.basics.location = '上海';
    const redact = createResumePrivacyRedactor(doc);
    expect(redact('居住在上海，就读上海交通大学，曾就读上海理工大学及上海中学。')).toBe('居住在[已脱敏]，就读上海交通大学，曾就读上海理工大学及上海中学。');
  });
});

describe('Ed25519 licensing boundaries', () => {
  it('only reads statically named environment variables in edition pricing', () => {
    const source = readFileSync(new URL('../components/EditionPricingModal.tsx', import.meta.url), 'utf8');
    expect(source).not.toMatch(/\bimport\.meta\.env\b(?!\.[\w$])/);
    expect(source).toContain('import.meta.env.VITE_STATIC_MIRROR');
    expect(source).toContain('import.meta.env.VITE_DISABLE_LICENSE_API');
    expect(source).toContain('import.meta.env.VITE_OFFICIAL_SITE_URL');
  });

  beforeEach(() => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each([
    ['redeem', redeemSingleUseLicense], ['transfer', transferLicenseToCurrentDevice],
  ] as const)('reports a mismatched local key for %s and preserves the returned recovery code', async (action, submit) => {
    const signer = generateKeyPairSync('ed25519');
    const mismatched = generateKeyPairSync('ed25519');
    const params = { licenseKey: 'CVT-L-ABCD-2345-1234-ABCD', ownerAccount: 'test@example.test', recoveryCode: `RCV-${'AB'.repeat(16)}` };
    const returnedRecoveryCode = `RCV-${'CD'.repeat(16)}`;
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (_input, init) => {
      const body = requestBody(init);
      expect(body.action).toBe(action);
      const iat = Math.floor(Date.now() / 1000);
      const claims = Buffer.from(JSON.stringify({ code: body.licenseKey, deviceId: body.deviceId, iat, exp: iat + 600, alg: 'Ed25519' })).toString('base64url');
      const signature = sign(null, Buffer.from(claims), signer.privateKey).toString('base64url');
      return Response.json({ ok: true, deviceToken: `${claims}.${signature}`, recoveryCode: returnedRecoveryCode, message: 'Server recorded the operation.' });
    });
    vi.stubEnv('VITE_LICENSE_ED25519_PUBLIC_KEY', mismatched.publicKey.export({ type: 'spki', format: 'pem' }).toString());
    await expect(submit(params, fetcher)).resolves.toMatchObject({
      ok: false, code: 'LOCAL_DEVICE_TOKEN_INVALID', deviceToken: undefined,
      recoveryCode: returnedRecoveryCode, message: expect.stringContaining('保存恢复口令'),
    });
    vi.stubEnv('VITE_LICENSE_ED25519_PUBLIC_KEY', signer.publicKey.export({ type: 'spki', format: 'pem' }).toString());
    await expect(submit(params, fetcher)).resolves.toMatchObject({ ok: true, recoveryCode: returnedRecoveryCode });
  });

  it('accepts only Ed25519 SPKI public PEM from both build inputs', () => {
    const key = generateKeyPairSync('ed25519');
    const publicPem = key.publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const privatePem = key.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const otherPublicPem = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const expected = { 'import.meta.env.VITE_LICENSE_ED25519_PUBLIC_KEY': JSON.stringify(publicPem) };
    expect(clientLicensePublicKey({ VITE_LICENSE_ED25519_PUBLIC_KEY: publicPem.replaceAll('\n', '\\n') })).toEqual(expected);
    expect(clientLicensePublicKey({ LICENSE_ED25519_PUBLIC_KEY: publicPem })).toEqual(expected);
    for (const value of [privatePem, publicPem + privatePem, privatePem + publicPem, otherPublicPem, 'malformed-key']) {
      expect(() => clientLicensePublicKey({
        LICENSE_ED25519_PUBLIC_KEY: publicPem, VITE_LICENSE_ED25519_PUBLIC_KEY: value,
      })).toThrow('VITE_LICENSE_ED25519_PUBLIC_KEY');
      expect(() => clientLicensePublicKey({ LICENSE_ED25519_PUBLIC_KEY: value })).toThrow('LICENSE_ED25519_PUBLIC_KEY');
    }
  });
});
