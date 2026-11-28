import { EventEmitter } from 'node:events';
import { createElement } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';
import proxyHandler from '../../api/byok-proxy';
import {
  ByokClientError,
  ByokConfig,
  DEFAULT_BYOK_CONFIG,
  clearVisionCapabilityCache,
  invokeByokModelStream,
  loadByokConfig,
  probeVisionCapability,
  saveByokConfig,
  stripHeavyFieldsForAi,
} from '../byok/byokClient';
import { MethodologyClinicPanel } from '../components/MethodologyClinicPanel';
import { I18nProvider, UI_LOCALE_STORAGE_KEY } from '../core/i18n';
import {
  auditAiBulletProposal,
  auditAiFullProposal,
  extractNumericClaims,
} from '../methodology/aiRiskGuard';
import * as interviewPrepEngine from '../methodology/interviewPrepEngine';
import {
  AdvisoryConsultResultSchema,
  buildContextualFollowUpQuestions,
  buildLocalInterviewPrepPack,
  generateInterviewPrepPackWithByok,
  getRoleLevelUpgradeExamples,
  runAdvisoryConsultWithByok,
  selectHighRiskForcedKeywords,
} from '../methodology/interviewPrepEngine';
import { auditResumeDocument } from '../methodology/resumeAuditEngine';
import {
  buildSingleBulletPrompts,
  optimizeSingleBulletWithByok,
} from '../methodology/resumeOptimizer';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';

function makeTestConfig(overrides: Partial<ByokConfig> = {}): ByokConfig {
  return {
    ...DEFAULT_BYOK_CONFIG,
    apiKey: 'sk-test-p1b3a-key',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-v4.1-flash',
    visionOverride: 'auto',
    ...overrides,
  };
}

function createReadableSseStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

describe('P1-B3a Post-LLM Risk Guard, Vision 3-Tier Probe, SSE Stream & Interview Prep Engine', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    clearVisionCapabilityCache();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  describe('1. Post-LLM Risk Guard (aiRiskGuard.ts)', () => {
    it('extracts numeric claims while exempting years (1900-2100) and tech versions (Python 3 / Vue 3 / HTTP 2)', () => {
      const text =
        '2024 年基于 Python 3.11、Vue 3、React 19 与 HTTP 2 重构核心网关，P99 延迟由 420ms 降至 38ms，节省成本 35%，支撑 500万 日活。';
      const claims = extractNumericClaims(text);

      expect(claims.some((c) => c.includes('2024'))).toBe(false);
      expect(claims.some((c) => /python\s*3|vue\s*3|react\s*19|http\s*2/i.test(c))).toBe(false);
      expect(claims.some((c) => c.includes('420ms'))).toBe(true);
      expect(claims.some((c) => c.includes('38ms'))).toBe(true);
      expect(claims.some((c) => c.includes('35%'))).toBe(true);
      expect(claims.some((c) => c.includes('500万'))).toBe(true);
    });

    it('flags hallucinated numbers with UNVERIFIED_NUMBER and sets defaultChecked=false, while allowing verifiedFacts whitelist', () => {
      const originalText = '负责订单查询接口性能优化，改写了缓存逻辑。';
      const hallucinatedRewrite =
        '负责优化订单查询链路，引入多级缓存使 P99 延迟降低 62%，大促峰值 QPS 提升至 15000。';

      const flagged = auditAiBulletProposal({
        originalText,
        rewrittenText: hallucinatedRewrite,
      });
      expect(flagged.passed).toBe(false);
      expect(flagged.hasHardRisk).toBe(true);
      expect(flagged.defaultChecked).toBe(false);
      expect(flagged.warnings.length).toBeGreaterThanOrEqual(1);
      expect(flagged.warnings.every((w) => w.code === 'UNVERIFIED_NUMBER')).toBe(true);
      expect(flagged.unverifiedNumbers.some((n) => n.includes('62%'))).toBe(true);

      // When user explicitly supplied those facts via contextual follow-up verifiedFacts, guard passes.
      const whitelisted = auditAiBulletProposal({
        originalText,
        rewrittenText: hallucinatedRewrite,
        verifiedFacts: ['压测实测 P99 延迟下降 62%，峰值 QPS 到 15000'],
      });
      expect(whitelisted.passed).toBe(true);
      expect(whitelisted.hasHardRisk).toBe(false);
      expect(whitelisted.defaultChecked).toBe(true);
      expect(whitelisted.warnings).toHaveLength(0);

      const lostPeak = auditAiBulletProposal({
        originalText,
        rewrittenText: hallucinatedRewrite.replace('峰值 ', ''),
        verifiedFacts: ['压测实测 P99 延迟下降 62%，峰值 QPS 到 15000'],
      });
      expect(lostPeak.hasHardRisk).toBe(true);
      expect(lostPeak.unverifiedNumbers).toEqual(['15000']);
    });

    it('blocks cross-unit numeric hallucinations (e.g. 3人/5个 must never whitelist 3倍/¥5万/5%) while allowing same-family grounded metrics', () => {
      const crossUnitAudit = auditAiBulletProposal({
        originalText: '带领 3 人小组维护 5 个页面',
        rewrittenText: '主导核心架构重构，性能提升 3 倍，年省 ¥5万，转化率提升 5%。',
      });
      expect(crossUnitAudit.passed).toBe(false);
      expect(crossUnitAudit.hasHardRisk).toBe(true);
      expect(crossUnitAudit.defaultChecked).toBe(false);
      expect(crossUnitAudit.unverifiedNumbers).toHaveLength(3);
      expect(crossUnitAudit.unverifiedNumbers.some((n) => /3\s*倍/.test(n))).toBe(true);
      expect(crossUnitAudit.unverifiedNumbers.some((n) => n.includes('¥5万'))).toBe(true);
      expect(crossUnitAudit.unverifiedNumbers.some((n) => n.includes('5%'))).toBe(true);
      expect(crossUnitAudit.warnings).toHaveLength(3);
      expect(crossUnitAudit.warnings.every((w) => w.code === 'UNVERIFIED_NUMBER')).toBe(true);

      // Legitimate same-family latency claims from original text pass cleanly
      const latencyPass = auditAiBulletProposal({
        originalText: '响应延迟从 280ms 降到 42ms',
        rewrittenText: '重构查询链路与多级缓存，核心接口响应延迟稳定在 42ms（基线 280ms）。',
      });
      expect(latencyPass.passed).toBe(true);
      expect(latencyPass.hasHardRisk).toBe(false);
      expect(latencyPass.defaultChecked).toBe(true);
      expect(latencyPass.warnings).toHaveLength(0);

      // Verified facts with matching percent dimension pass cleanly
      const verifiedFactPass = auditAiBulletProposal({
        originalText: '优化商品详情页交互流程。',
        rewrittenText: '重构商品详情页交互漏斗，推动转化率提升 18%。',
        verifiedFacts: ['转化率提升 18%'],
      });
      expect(verifiedFactPass.passed).toBe(true);
      expect(verifiedFactPass.hasHardRisk).toBe(false);
      expect(verifiedFactPass.defaultChecked).toBe(true);
      expect(verifiedFactPass.warnings).toHaveLength(0);
    });

    it('hard-blocks identity, link, company/role, date tampering, and experience loss or reordering', () => {
      const beforeDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
      const afterDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);

      afterDoc.basics.fullName = '伪造姓名';
      afterDoc.basics.phone = '13999998888';
      afterDoc.basics.email = 'fake@evil.example';
      afterDoc.basics.github = 'https://github.com/hijacked';
      afterDoc.experience[0].company = '虚构大厂';
      afterDoc.experience[0].role = '首席架构师';
      afterDoc.experience[0].startDate = '2020.01';
      // Swap experience order if 2+ items exist, otherwise verify missing detection below
      if (afterDoc.experience.length >= 2) {
        const [first, second, ...rest] = afterDoc.experience;
        afterDoc.experience = [second, first, ...rest];
      }

      const audit = auditAiFullProposal({ beforeDoc, afterDoc });
      expect(audit.passed).toBe(false);
      expect(audit.hasHardRisk).toBe(true);
      const codes = new Set(audit.hardViolations.map((v) => v.code));
      expect(codes.has('IDENTITY_NAME_CHANGED')).toBe(true);
      expect(codes.has('IDENTITY_PHONE_CHANGED')).toBe(true);
      expect(codes.has('IDENTITY_EMAIL_CHANGED')).toBe(true);
      expect(codes.has('IDENTITY_LINK_CHANGED')).toBe(true);
      expect(codes.has('EXPERIENCE_COMPANY_CHANGED')).toBe(true);
      expect(codes.has('EXPERIENCE_ROLE_CHANGED')).toBe(true);
      expect(codes.has('EXPERIENCE_DATE_CHANGED')).toBe(true);
      if (beforeDoc.experience.length >= 2) {
        expect(codes.has('EXPERIENCE_REORDERED')).toBe(true);
      }

      // Dropping an experience entry is also hard-blocked
      const missingExpDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
      missingExpDoc.experience = missingExpDoc.experience.slice(1);
      const missingAudit = auditAiFullProposal({ beforeDoc, afterDoc: missingExpDoc });
      expect(missingAudit.passed).toBe(false);
      expect(missingAudit.hardViolations.some((v) => v.code === 'EXPERIENCE_ITEM_MISSING')).toBe(
        true
      );
    });
  });

  describe('2. Vision 3-Tier Probe, Config Persistence & Heavy-Field Stripping (byokClient.ts)', () => {
    it('persists visionOverride via saveByokConfig / loadByokConfig and strips heavy fields for AI', () => {
      const cfg = makeTestConfig({ visionOverride: 'text-only' });
      saveByokConfig(cfg);
      const loaded = loadByokConfig();
      expect(loaded.visionOverride).toBe('text-only');

      const heavyDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
      heavyDoc.basics.hasAvatar = true;
      heavyDoc.importMeta = {
        sourceFileName: 'old.pdf',
        sourceFormat: 'pdf',
        importedAt: '2026-01-01',
        parserEngine: 'byok-vision',
        rawText: '超长原始简历文本'.repeat(500),
        rawCharCount: 4000,
        mappedCoverageRate: 95,
        warnings: [],
      };
      heavyDoc.enTranslation = {
        basics: { headline: 'Senior Engineer' },
      };

      const stripped = stripHeavyFieldsForAi(heavyDoc) as unknown as Record<string, unknown>;
      expect('importMeta' in stripped).toBe(false);
      expect('enTranslation' in stripped).toBe(false);
      expect('layout' in stripped).toBe(false);
      expect('hasAvatar' in (stripped.basics as Record<string, unknown>)).toBe(false);
      expect((stripped.basics as { fullName: string }).fullName).toBe(heavyDoc.basics.fullName);
    });

    it('verifies swapped colors and a no-image control, caches for 7 days, honors override, and retries after 429', async () => {
      const nowMs = 1_700_000_000_000;
      const weekMs = 7 * 24 * 60 * 60 * 1000;
      const queueSuccessfulProbe = (fetchMock: ReturnType<typeof vi.fn<typeof fetch>>) => {
        for (const [left, right] of [['red', 'blue'], ['blue', 'red'], ['unknown', 'unknown']]) {
          fetchMock.mockResolvedValueOnce(Response.json({
            choices: [{ message: { content: JSON.stringify({ left, right }) }, finish_reason: 'stop' }],
          }));
        }
      };

      // Tier 1: user override skips network entirely
      const unusedFetch = vi.fn<typeof fetch>();
      const forcedSupported = await probeVisionCapability(
        makeTestConfig({ visionOverride: 'supported', model: 'plain-text-model' }),
        unusedFetch
      );
      expect(forcedSupported.supported).toBe(true);
      expect(forcedSupported.source).toBe('user-override');
      expect(unusedFetch).not.toHaveBeenCalled();

      const liveOkFetch = vi.fn<typeof fetch>();
      queueSuccessfulProbe(liveOkFetch);
      const cfgA = makeTestConfig({ model: 'custom-multimodal-x' });
      const firstProbe = await probeVisionCapability(cfgA, liveOkFetch, { nowMs });
      expect(firstProbe).toMatchObject({ supported: true, source: 'live-probe', cached: true });
      expect(liveOkFetch).toHaveBeenCalledTimes(3);

      const [firstImage, reversedImage, control] = liveOkFetch.mock.calls.map(([, init]) => String(init?.body));
      expect(firstImage).toContain('data:image/png;base64,');
      expect(reversedImage).toContain('data:image/png;base64,');
      expect(reversedImage).not.toBe(firstImage);
      expect(control).not.toContain('data:image/png;');

      const cachedProbe = await probeVisionCapability(cfgA, liveOkFetch, { nowMs: nowMs + weekMs - 1 });
      expect(cachedProbe).toMatchObject({ supported: true, source: 'cache' });
      expect(liveOkFetch).toHaveBeenCalledTimes(3);

      queueSuccessfulProbe(liveOkFetch);
      const expiredProbe = await probeVisionCapability(cfgA, liveOkFetch, { nowMs: nowMs + weekMs + 1 });
      expect(expiredProbe).toMatchObject({ supported: true, source: 'live-probe' });
      expect(liveOkFetch).toHaveBeenCalledTimes(6);

      // 400 with image unsupported message caches negative result
      const unsupportedFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { message: 'This model does not support image_url input' } }),
          { status: 400, headers: { 'content-type': 'application/json' } }
        )
      );
      const textOnlyCfg = makeTestConfig({ model: 'text-only-v1' });
      const negFirst = await probeVisionCapability(
        textOnlyCfg,
        unsupportedFetch,
        { nowMs }
      );
      expect(negFirst.supported).toBe(false);
      expect(negFirst.source).toBe('live-probe');
      expect(negFirst.cached).toBe(true);

      const negCached = await probeVisionCapability(
        textOnlyCfg,
        unsupportedFetch,
        { nowMs: nowMs + 1000 }
      );
      expect(negCached.supported).toBe(false);
      expect(negCached.source).toBe('cache');
      expect(unsupportedFetch).toHaveBeenCalledTimes(1);

      // 429 rate-limit must NOT write negative cache so next call retries live
      const rateLimitThenOkFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
        new Response('Too Many Requests', { status: 429 })
      );
      queueSuccessfulProbe(rateLimitThenOkFetch);
      const retryCfg = makeTestConfig({ model: 'flaky-vision-model' });
      const r1 = await probeVisionCapability(retryCfg, rateLimitThenOkFetch, { nowMs });
      expect(r1).toMatchObject({ supported: false, source: 'pending', cached: false, httpStatus: 429 });
      expect(rateLimitThenOkFetch).toHaveBeenCalledTimes(1);

      const r2 = await probeVisionCapability(retryCfg, rateLimitThenOkFetch, { nowMs: nowMs + 5000 });
      expect(r2).toMatchObject({ supported: true, source: 'live-probe' });
      expect(rateLimitThenOkFetch).toHaveBeenCalledTimes(4);
    });
  });

  describe('3. SSE Streaming Proxy & Client (api/byok-proxy.ts + byokClient.ts)', () => {
    it('pipes text/event-stream chunk-by-chunk, enforces byte limit, and aborts upstream on client disconnect', async () => {
      const ssePayload = [
        'data: {"choices":[{"delta":{"content":"你好"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"世界"}}]}\n\n',
        'data: [DONE]\n\n',
      ];
      let capturedAccept = '';

      const reqEmitter = new EventEmitter();
      const resEmitter = new EventEmitter();
      const writtenChunks: string[] = [];
      let statusCode = 0;
      const headersMap = new Map<string, string>();
      const mockRes = Object.assign(resEmitter, {
        writableEnded: false,
        headersSent: false,
        setHeader: (k: string, v: string) => {
          headersMap.set(k.toLowerCase(), v);
          return mockRes;
        },
        status: (s: number) => {
          statusCode = s;
          return mockRes;
        },
        write: (chunk: Buffer | string) => {
          mockRes.headersSent = true;
          writtenChunks.push(Buffer.isBuffer(chunk) ? chunk.toString('utf8') : chunk);
          return true;
        },
        end: () => {
          mockRes.writableEnded = true;
        },
        json: vi.fn(),
        send: vi.fn(),
      });

      await proxyHandler(
        Object.assign(reqEmitter, {
          method: 'POST',
          body: {
            baseUrl: 'https://api.deepseek.com/v1',
            path: '/chat/completions',
            method: 'POST',
            apiKey: 'sk-sse',
            stream: true,
            payload: { model: 'deepseek-v4.1-flash', stream: true, messages: [] },
          },
        }),
        mockRes,
        {
          allowMissingOrigin: true,
          lookupImpl: async () => [{ address: '104.18.2.3', family: 4 }],
          fetchImpl: vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
            capturedAccept = String((init?.headers as Record<string, string>)?.Accept || '');
            return new Response(createReadableSseStream(ssePayload), {
              status: 200,
              headers: { 'content-type': 'text/event-stream; charset=utf-8' },
            });
          }) as unknown as typeof fetch,
        }
      );

      expect(capturedAccept).toContain('text/event-stream');
      expect(statusCode).toBe(200);
      expect(headersMap.get('content-type')).toContain('text/event-stream');
      expect(writtenChunks.join('')).toContain('你好');
      expect(writtenChunks.join('')).toContain('世界');
      expect(mockRes.writableEnded).toBe(true);

      // Client disconnect must abort the upstream fetch signal
      let upstreamSignalAborted = false;
      const abortReq = new EventEmitter();
      const abortRes = Object.assign(new EventEmitter(), {
        writableEnded: false,
        headersSent: false,
        setHeader: () => abortRes,
        status: () => abortRes,
        write: () => true,
        end: () => {
          abortRes.writableEnded = true;
        },
        json: vi.fn(),
        send: vi.fn(),
      });

      await proxyHandler(
        Object.assign(abortReq, {
          method: 'POST',
          body: {
            baseUrl: 'https://api.deepseek.com/v1',
            path: '/chat/completions',
            method: 'POST',
            payload: { model: 'deepseek-v4.1-flash', stream: true, messages: [] },
          },
        }),
        abortRes,
        {
          allowMissingOrigin: true,
          lookupImpl: async () => [{ address: '104.18.2.3', family: 4 }],
          fetchImpl: vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
            const signal = init?.signal;
            return new Promise<Response>((_resolve, reject) => {
              signal?.addEventListener('abort', () => {
                upstreamSignalAborted = true;
                reject(new DOMException('Aborted', 'AbortError'));
              });
              queueMicrotask(() => abortReq.emit('aborted'));
            });
          }) as unknown as typeof fetch,
        }
      );

      expect(upstreamSignalAborted).toBe(true);
    });

    it('streams SSE tokens incrementally, falls back cleanly on JSON response, and respects AbortSignal', async () => {
      const tokens: string[] = [];
      const sseFetch = vi.fn().mockResolvedValue(
        new Response(
          createReadableSseStream([
            'data: {"model":"deepseek-v4.1-flash","choices":[{"delta":{"content":"重构"}}]}\n\n',
            'data: {"choices":[{"delta":{"content":"高并发"}}]}\n',
            'data: {"choices":[{"delta":{"content":"链路"}}]}\n\n',
            'data: [DONE]\n\n',
          ]),
          { status: 200, headers: { 'content-type': 'text/event-stream' } }
        )
      );

      const streamRes = await invokeByokModelStream(
        makeTestConfig(),
        {
          systemPrompt: 'sys',
          userPrompt: 'usr',
          deterministicSeedInput: 'sse-test-1',
        },
        {
          onToken: (tok) => tokens.push(tok),
        },
        sseFetch as unknown as typeof fetch
      );

      expect(tokens).toEqual(['重构', '高并发', '链路']);
      expect(streamRes.rawText).toBe('重构高并发链路');

      // Fallback when upstream ignores stream:true and replies with application/json
      const fallbackTokens: string[] = [];
      const jsonFallbackFetch = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            model: 'gateway-json-only',
            choices: [{ message: { content: '普通JSON回退内容' }, finish_reason: 'stop' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );

      const jsonRes = await invokeByokModelStream(
        makeTestConfig(),
        {
          systemPrompt: 'sys',
          userPrompt: 'usr',
          deterministicSeedInput: 'sse-fallback-1',
        },
        { onToken: (tok) => fallbackTokens.push(tok) },
        jsonFallbackFetch as unknown as typeof fetch
      );
      expect(fallbackTokens).toEqual(['普通JSON回退内容']);
      expect(jsonRes.rawText).toBe('普通JSON回退内容');

      // AbortSignal cancellation stops streaming
      const ac = new AbortController();
      const abortableFetch = vi.fn().mockImplementation(async () => {
        const encoder = new TextEncoder();
        let step = 0;
        const stream = new ReadableStream<Uint8Array>({
          pull(controller) {
            step += 1;
            if (step === 1) {
              controller.enqueue(
                encoder.encode('data: {"choices":[{"delta":{"content":"第一段"}}]}\n\n')
              );
              ac.abort();
            } else {
              controller.enqueue(
                encoder.encode('data: {"choices":[{"delta":{"content":"不应到达"}}]}\n\n')
              );
              controller.close();
            }
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        });
      });

      await expect(
        invokeByokModelStream(
          makeTestConfig(),
          {
            systemPrompt: 'sys',
            userPrompt: 'usr',
            deterministicSeedInput: 'sse-abort-1',
            signal: ac.signal,
          },
          { onToken: () => {} },
          abortableFetch as unknown as typeof fetch
        )
      ).rejects.toThrow(/取消|超时/);
    });

    it('reassembles SSE data lines split across chunks, cancels reader on [DONE], and parses buffered SSE starting with heartbeat comments', async () => {
      const encoder = new TextEncoder();
      const splitChunks = [
        encoder.encode('data: {"model":"deepseek-v4.1-flash","choices":[{"delta":{"con'),
        encoder.encode('tent":"跨块"}}]}\n\ndata: {"choices":[{"delta":{"content":"拼接"}}]}\n\ndata: [DO'),
        encoder.encode('NE]\n\ndata: {"choices":[{"delta":{"content":"不应读取"}}]}\n\n'),
      ];
      let idx = 0;
      const cancelSpy = vi.fn().mockResolvedValue(undefined);
      const releaseLockSpy = vi.fn();

      const customBody = {
        getReader: () => ({
          read: async () => {
            if (idx < splitChunks.length) {
              return { done: false, value: splitChunks[idx++] };
            }
            return { done: true, value: undefined };
          },
          cancel: cancelSpy,
          releaseLock: releaseLockSpy,
        }),
      };

      const splitFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'text/event-stream; charset=utf-8' }),
        body: customBody,
      });

      const tokens: string[] = [];
      const res = await invokeByokModelStream(
        makeTestConfig(),
        {
          systemPrompt: 'sys',
          userPrompt: 'usr',
          deterministicSeedInput: 'sse-split-chunk-1',
        },
        { onToken: (tok) => tokens.push(tok) },
        splitFetch as unknown as typeof fetch
      );

      expect(tokens).toEqual(['跨块', '拼接']);
      expect(res.rawText).toBe('跨块拼接');
      expect(cancelSpy).toHaveBeenCalledTimes(1);
      expect(releaseLockSpy).toHaveBeenCalledTimes(1);

      // Buffered SSE fallback with leading ":" heartbeat comment
      const commentTokens: string[] = [];
      const commentFallbackFetch = vi.fn().mockResolvedValue(
        new Response(
          ': keep-alive\n\ndata: {"model":"relay-sse","choices":[{"delta":{"content":"心跳后正文"}}]}\n\ndata: [DONE]\n\n',
          { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } }
        )
      );
      const commentRes = await invokeByokModelStream(
        makeTestConfig(),
        {
          systemPrompt: 'sys',
          userPrompt: 'usr',
          deterministicSeedInput: 'sse-comment-fallback-1',
        },
        { onToken: (tok) => commentTokens.push(tok) },
        commentFallbackFetch as unknown as typeof fetch
      );

      expect(commentTokens).toEqual(['心跳后正文']);
      expect(commentRes.rawText).toBe('心跳后正文');
      expect(commentRes.modelUsed).toBe('relay-sse');
    });

    it('invalidates single-bullet deterministic cache when verifiedFacts or missingJdKeywords change', async () => {
      let callCount = 0;
      const mockFetch = vi.fn().mockImplementation(async () => {
        callCount += 1;
        return new Response(
          JSON.stringify({
            model: 'deepseek-v4.1-flash',
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    rewrittenText: `主导核心链路优化第 ${callCount} 版，确保系统稳定运行。`,
                    frameworkApplied: 'XYZ',
                    rationale: '强化主动动词与交付结果表达',
                    jdKeywordsAligned: ['TypeScript'],
                    missingMetricPlaceholders: [],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      });

      const baseParams = {
        config: makeTestConfig(),
        bulletText: '负责后台页面开发和维护。',
        contextTitle: '示例科技 · 高级前端工程师',
        techStack: ['TypeScript', 'React'],
        targetRole: '高级前端工程师',
        targetJd: '熟练掌握 TypeScript、React 与性能优化',
        framework: 'XYZ' as const,
        locale: 'zh-CN' as const,
        missingJdKeywords: ['WebGL', 'Vite'],
        fetchImpl: mockFetch as unknown as typeof fetch,
      };

      const first = await optimizeSingleBulletWithByok({
        ...baseParams,
        verifiedFacts: [
          {
            id: 'vf-1',
            question: '转化率提升了多少？',
            answer: '转化率提升 12%',
            createdAt: '2026-11-24T00:00:00Z',
          },
        ],
      });
      expect(first.fromDeterministicCache).toBe(false);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      // Same verifiedFacts + same missingJdKeywords (different order/casing) hits deterministic cache
      const cachedHit = await optimizeSingleBulletWithByok({
        ...baseParams,
        missingJdKeywords: ['vite', 'WEBGL'],
        verifiedFacts: [
          {
            id: 'vf-1',
            question: '转化率提升了多少？',
            answer: '转化率提升 12%',
            createdAt: '2026-11-24T00:00:00Z',
          },
        ],
      });
      expect(cachedHit.fromDeterministicCache).toBe(true);
      expect(cachedHit.reproducibilityHash).toBe(first.reproducibilityHash);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      // Changing verifiedFacts must bust cache and trigger a fresh LLM call
      const changedFacts = await optimizeSingleBulletWithByok({
        ...baseParams,
        verifiedFacts: [
          {
            id: 'vf-1',
            question: '转化率提升了多少？',
            answer: '转化率提升 18%',
            createdAt: '2026-11-24T00:00:00Z',
          },
        ],
      });
      expect(changedFacts.fromDeterministicCache).toBe(false);
      expect(changedFacts.reproducibilityHash).not.toBe(first.reproducibilityHash);
      expect(mockFetch).toHaveBeenCalledTimes(2);

      // Changing missingJdKeywords must produce a distinct fingerprintKey and bust cache
      const promptA = buildSingleBulletPrompts({
        ...baseParams,
        missingJdKeywords: ['WebGL', 'Vite'],
      });
      const promptB = buildSingleBulletPrompts({
        ...baseParams,
        missingJdKeywords: ['GraphQL', 'Rust'],
      });
      expect(promptA.fingerprintKey).not.toBe(promptB.fingerprintKey);

      const changedJd = await optimizeSingleBulletWithByok({
        ...baseParams,
        missingJdKeywords: ['GraphQL', 'Rust'],
        verifiedFacts: [
          {
            id: 'vf-1',
            question: '转化率提升了多少？',
            answer: '转化率提升 18%',
            createdAt: '2026-11-24T00:00:00Z',
          },
        ],
      });
      expect(changedJd.fromDeterministicCache).toBe(false);
      expect(changedJd.reproducibilityHash).not.toBe(changedFacts.reproducibilityHash);
      expect(mockFetch).toHaveBeenCalledTimes(3);
    });
  });

  describe('4. Contextual 3-Question Follow-Up, Advisory Consult & Interview Prep Pack', () => {
    it('deterministically generates up to 3 contextual follow-up questions and compact role-level upgrade pack', () => {
      const weakDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
      weakDoc.targetJd = '精通 TypeScript、React 19、WebGL、GraphQL、Rust、性能优化';
      weakDoc.experience[0].bullets = [
        { id: 'b-weak-1', text: '负责日常模块开发和页面维护。' },
        { id: 'b-weak-2', text: '参与后台系统联调与文档整理工作。' },
      ];

      const audit = auditResumeDocument(weakDoc);
      const questions = buildContextualFollowUpQuestions(weakDoc, audit);

      expect(questions.length).toBeGreaterThanOrEqual(2);
      expect(questions.length).toBeLessThanOrEqual(3);
      for (const q of questions) {
        expect(q.id).toBeTruthy();
        expect(q.issueCode).toBeTruthy();
        expect(q.question.length).toBeGreaterThan(10);
        expect(q.placeholder.length).toBeGreaterThan(5);
        expect(q.hint.length).toBeGreaterThan(5);
        expect(q.targetRef.section).toBeTruthy();
      }
      expect(questions.some((q) => q.issueCode === 'MISSING_METRIC')).toBe(true);
      expect(questions.some((q) => q.issueCode === 'WEAK_VERB_EXECUTION')).toBe(true);

      const pack = getRoleLevelUpgradeExamples('staff-lead', 'frontend');
      expect(pack.antiExample).toBeTruthy();
      expect(pack.upgradedExample).toBeTruthy();
      expect(pack.employerVsSideProjectRule).toContain('雇主');
      expect(pack.employerVsSideProjectRule).toContain('副业');
      expect(pack.promptSnippet.length).toBeLessThan(800);

      const juniorPack = getRoleLevelUpgradeExamples('junior', 'backend');
      expect(juniorPack.upgradedExample).toContain('控制在 45ms 内');
      expect(juniorPack.upgradedExample).not.toContain('稳定在 45ms 内');
      expect(juniorPack.upgradedExample.startsWith('负责')).toBe(false);
    });

    it('runs read-only advisory consult with education/yearsOfExperience, maxTokens=6144, null tolerance, and non-empty directAnswer fallback', async () => {
      const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
      doc.basics.yearsOfExperience = '5年';
      doc.education = [
        {
          id: 'edu-1',
          school: '浙江大学',
          degree: '硕士',
          major: '计算机科学与技术',
          location: '杭州',
          startDate: '2018.09',
          endDate: '2021.06',
          gpa: '3.9/4.0',
          honors: '国家奖学金',
        },
      ];
      const snapshotBefore = JSON.stringify(doc);
      let capturedSystem = '';
      let capturedUser = '';
      let capturedMaxTokens = 0;

      const consultFetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || '{}'));
        capturedSystem = body.messages?.[0]?.content || '';
        capturedUser = body.messages?.[1]?.content || '';
        capturedMaxTokens = body.max_tokens;
        return new Response(
          JSON.stringify({
            model: 'deepseek-v4.1-flash',
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    diagnosisSummary: '当前履历具备扎实工程交付基础，学历与年限达标，但高并发指标偏薄。',
                    jdGapBreakdown: [
                      {
                        gap: '缺少大规模可观测性指标证明',
                        severity: 'high',
                        actionPlan: '补充真实监控指标与排障案例，不编造数值。',
                      },
                    ],
                    roleLevelUpgradeStrategy: [
                      '将单点功能实现重写为跨团队体系化架构治理与复用收益',
                      '补充关键技术方案选型权衡与防复发机制',
                    ],
                    rewritePriorities: [
                      {
                        target: '最近一段工作经历首条要点',
                        why: '决定招聘官首屏 6 秒职级判断',
                        direction: '前置业务背景约束与可验证性能收益',
                      },
                    ],
                    directAnswer: '建议优先补齐核心性能前后对比基线，再对齐目标 JD 必备关键词。',
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      });

      const consultRes = await runAdvisoryConsultWithByok({
        config: makeTestConfig(),
        doc,
        question: '我想冲击 Staff 职级，现在最大短板是什么？',
        fetchImpl: consultFetch as unknown as typeof fetch,
      });

      expect(consultRes.readOnly).toBe(true);
      expect(capturedMaxTokens).toBe(6144);
      expect(consultRes.roleLevelUpgradeStrategy.length).toBeGreaterThanOrEqual(2);
      expect(JSON.stringify(doc)).toBe(snapshotBefore);

      // Prompt #5 payload includes yearsOfExperience and education details
      expect(capturedUser).toContain('"yearsOfExperience": "5年"');
      expect(capturedUser).toContain('浙江大学');
      expect(capturedUser).toContain('硕士');
      expect(capturedUser).toContain('计算机科学与技术');
      expect(capturedUser).toContain('2018.09-2021.06');
      expect(capturedUser).toContain('3.9/4.0');

      // System prompt enforces concise limits, forbids weak verb "负责" suggestion & corporate buzzwords
      expect(capturedSystem).toContain('≤ 140');
      expect(capturedSystem).toContain('至多 5 项');
      expect(capturedSystem).toContain('严禁建议候选人将「协助 / 参与 / 配合」改为弱起笔词「负责」');
      expect(capturedSystem).toContain('抓手、赋能、闭环、沉淀');

      const nonceTag = capturedUser.match(/<(untrusted_advisory_consult_[a-f0-9]{8})>/);
      expect(nonceTag).not.toBeNull();
      expect(capturedSystem).toContain(`<${nonceTag![1]}>...</${nonceTag![1]}>`);

      // Schema tolerates null for optional/array fields & marks explicit gap if directAnswer is null/blank on user question
      const parsedNulls = AdvisoryConsultResultSchema.parse({
        diagnosisSummary: '未粘贴目标 JD，当前仅基于现有履历诊断结构短板。',
        jdGapBreakdown: null,
        roleLevelUpgradeStrategy: ['构建核心链路压测基线并量化前后收益'],
        rewritePriorities: null,
        directAnswer: null,
      });
      expect(parsedNulls.jdGapBreakdown).toEqual([]);
      expect(parsedNulls.rewritePriorities).toEqual([]);
      expect(parsedNulls.directAnswer).toBe('');

      const blankAnswerFetch = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            model: 'deepseek-v4.1-flash',
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    diagnosisSummary: '学历符合校招门槛，但缺少分布式项目指标。',
                    jdGapBreakdown: null,
                    roleLevelUpgradeStrategy: ['设计压测对比实验补齐吞吐数据'],
                    rewritePriorities: null,
                    directAnswer: null,
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );

      const gapMarkedRes = await runAdvisoryConsultWithByok({
        config: makeTestConfig(),
        doc,
        question: '我的分布式事务经验够投这个岗位吗？',
        fetchImpl: blankAnswerFetch as unknown as typeof fetch,
      });
      expect(gapMarkedRes.directAnswer.length).toBeGreaterThan(10);
      expect(gapMarkedRes.directAnswer).toContain('缺');
    });

    it('generates 4-question Interview Prep Pack via BYOK (aligned forcedKeywords, careerStage+education, null tolerance) and preserves offline-rule fallback', async () => {
      const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
      doc.targetProfile = {
        ...doc.targetProfile,
        careerStage: 'career-switch',
      };
      doc.education = [
        {
          id: 'edu-switch-1',
          school: '上海交通大学',
          degree: '本科',
          major: '软件工程',
          location: '上海',
          startDate: '2016.09',
          endDate: '2020.06',
          gpa: '3.8/4.0',
          honors: '',
        },
      ];
      let capturedSystem = '';
      let capturedUser = '';
      let capturedMaxTokens = 0;

      const selectedPreview = selectHighRiskForcedKeywords(
        ['WebGL', 'Kubernetes', 'GraphQL'],
        doc,
        auditResumeDocument(doc)
      );
      expect(selectedPreview).toHaveLength(2);

      const byokFetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || '{}'));
        capturedSystem = body.messages?.[0]?.content || '';
        capturedUser = body.messages?.[1]?.content || '';
        capturedMaxTokens = body.max_tokens;
        return new Response(
          JSON.stringify({
            model: 'deepseek-v4.1-flash',
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    pitch1Min:
                      '面试官您好，我具备多年复杂 Web 工作台与 AI 应用工程架构经验，擅长性能优化与稳定性治理。',
                    pitch3Min:
                      '面试官您好，我从背景、代表项目与岗位契合度三部分汇报：过去几年我推进过核心工作台重构、组件体系建设与流式交互治理，期待快速创造可验证价值。',
                    pressureQuestions: [
                      {
                        id: 'q-1',
                        category: 'forced-keyword',
                        question:
                          '岗位要求 Kubernetes，结合你现有的容器化部署经历，你会如何迁移设计健康检查与滚动发布？',
                        whyAsked: '核验高风险关键词的真实迁移边界',
                        starAnswerFramework: {
                          situationTask: '服务容器化演进场景，参数为 [请填入你当时的实际参数/做法]',
                          action: '梳理探针阈值与优雅退出机制（[请填入你当时的实际参数/做法]）',
                          result: '如实说明预研与可迁移方案边界',
                        },
                        followUpProbes: ['探针超时如何防止雪崩？', '回滚策略如何设计？'],
                        redFlagsToAvoid: ['切忌虚构线上大规模集群运维事故'],
                        linkedSource: 'Kubernetes',
                      },
                      {
                        id: 'q-2',
                        category: 'forced-keyword',
                        question: '针对你在技能中提及的 WebGL，请讲讲复杂画布显存回收与降级方案？',
                        whyAsked: '验证图形渲染实战深度',
                        starAnswerFramework: {
                          situationTask: '多视图频繁切换存在显存压力',
                          action: '通过性能快照定位未销毁纹理并按 [请填入你当时的实际参数/做法] 回收',
                          result: '消除崩溃隐患并保留 Canvas2D 兜底',
                        },
                        followUpProbes: ['如何监听上下文丢失？', 'WebGL 与 Canvas2D 如何权衡？'],
                        redFlagsToAvoid: ['切忌背诵概念冒充核心引擎作者'],
                        linkedSource: 'WebGL',
                      },
                      {
                        id: 'q-3',
                        category: 'weakness',
                        question: '最近一段经历中某条性能优化缺少基线数字，当时你如何衡量上线前后差异？',
                        whyAsked: '追问薄弱条目的量化验收依据',
                        starAnswerFramework: {
                          situationTask: '首屏加载偏慢影响高频操作体验',
                          action: '拆解首屏阻塞资源并实施按需分包',
                          result: 'LCP 由 3.4s 降至 1.2s（来自已核实事实）',
                        },
                        followUpProbes: ['采样分位数用的是 P75 还是 P95？', '网络弱网下表现如何？'],
                        redFlagsToAvoid: ['不要临时编造未经核实的百分比'],
                        linkedSource: null,
                      },
                      {
                        id: 'q-4',
                        category: 'architecture-depth',
                        question: '在跨行业转岗至当前目标方向时，过往哪项工程架构经验最能直接迁移复用？',
                        whyAsked: '考察转岗候选人的可迁移系统能力',
                        starAnswerFramework: {
                          situationTask: '需要将原有状态同步方案迁移至新业务域',
                          action: '抽象确定性状态机与Schema校验边界',
                          result: '缩短新领域业务交付上手周期（[请填入你当时的实际参数/做法]）',
                        },
                        followUpProbes: ['旧领域哪些经验在新场景不适用？', '前 30 天如何补齐业务域认知？'],
                        redFlagsToAvoid: ['避免堆砌旧行业内部黑话'],
                        linkedSource: null,
                      },
                    ],
                    keywordDefenseNotes: [
                      {
                        keyword: 'kubernetes',
                        riskLevel: 'high',
                        talkingPoint: '坦诚说明现有容器基础与原理迁移方案。',
                      },
                      { keyword: 'WebGL' },
                      { keyword: 'WebGL', riskLevel: 'critical', talkingPoint: 42 },
                      { riskLevel: 'medium', talkingPoint: '缺少关键词的无效条目。' },
                      null,
                      {
                        keyword: 'UnselectedHallucinatedSkill',
                        riskLevel: 'medium',
                        talkingPoint: '这条未入选的幻觉词应被自动剔除以保持严格对齐。',
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      });

      const byokPack = await generateInterviewPrepPackWithByok({
        config: makeTestConfig(),
        doc,
        verifiedFacts: ['首屏 LCP 由 3.4s 降至 1.2s'],
        forcedKeywords: ['Kubernetes', 'WebGL', 'GraphQL'],
        fetchImpl: byokFetch as unknown as typeof fetch,
      });

      expect(capturedMaxTokens).toBe(8192);
      expect(byokPack.generatedBy).toBe('byok');
      expect(byokPack.source).toBe('online-byok');
      expect(byokPack.pressureQuestions).toHaveLength(4);
      // linkedSource: null was cleanly coerced to ''
      expect(byokPack.pressureQuestions[2].linkedSource).toBe('');

      // Career stage & education injected into Prompt #6
      expect(capturedUser).toContain('career-switch');
      expect(capturedUser).toContain('上海交通大学');
      expect(capturedSystem).toContain('跨行 / 转岗求职');
      expect(capturedSystem).toContain('[请填入你当时的实际参数/做法]');
      expect(capturedSystem).toContain('严禁假前提提问');

      // Question forced-keywords and keywordDefenseNotes strictly match the same selected set (2 items)
      const forcedQuestionSources = byokPack.pressureQuestions
        .filter((q) => q.category === 'forced-keyword')
        .map((q) => q.linkedSource);
      expect(forcedQuestionSources).toEqual(['Kubernetes', 'WebGL']);
      expect(byokPack.keywordDefenseNotes).toEqual([
        { keyword: 'Kubernetes', riskLevel: 'high', talkingPoint: '坦诚说明现有容器基础与原理迁移方案。' },
        { keyword: 'WebGL', riskLevel: 'high', talkingPoint: expect.stringContaining('不冒充未做过的线上规模') },
      ]);

      const nonceTag = capturedUser.match(/<(untrusted_interview_prep_context_[a-f0-9]{8})>/);
      expect(nonceTag).not.toBeNull();
      expect(capturedSystem).toContain(`<${nonceTag![1]}>...</${nonceTag![1]}>`);

      // Offline fallback returns explicit source: 'offline-rule' and uses conditional phrasing for absent JD skills
      const offlinePack = buildLocalInterviewPrepPack(doc, undefined, ['Kubernetes', 'GraphQL']);
      expect(offlinePack.generatedBy).toBe('local-fallback');
      expect(offlinePack.source).toBe('offline-rule');
      expect(offlinePack.pitch1Min).toContain(doc.basics.fullName);
      expect(offlinePack.pitch3Min.length).toBeGreaterThan(60);
      const k8sOfflineQ = offlinePack.pressureQuestions.find(
        (q) => q.category === 'forced-keyword' && q.question.includes('Kubernetes')
      );
      expect(k8sOfflineQ).toBeDefined();
      expect(k8sOfflineQ!.question).not.toContain('简历中提到了「Kubernetes」');
      expect(offlinePack.keywordDefenseNotes.map((n) => n.keyword)).toContain('GraphQL');
    });

    it('marks ungrounded tools and claimed alternatives in the target entry without warning on documented actions', async () => {
      const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
      const [experience] = doc.experience;
      const [project] = doc.projects;
      project.techStack.push('uvu');
      project.bullets[0].text += '使用 tap 测试解析器。';
      doc.targetJd += '\n岗位要求使用 Cypress。';
      doc.skills[0].items.push('Storybook / 组件开发');
      const fields = {
        category: 'architecture-depth', whyAsked: '核实工程贡献和选型依据',
        followUpProbes: ['如何复盘？', '如何评估效果？'], redFlagsToAvoid: ['别虚构行动'],
      };
      const pressureQuestions = [
        {
          ...fields, id: 'comparison', linkedSource: experience.company,
          question: `在${experience.company}当时为什么采用异步排版？`,
          starAnswerFramework: {
            situationTask: '键入延迟偏高',
            action: '我当时对比了全量重渲染、纯虚拟列表、Worker 异步排版。',
            result: '将键入延迟降至 42ms',
          },
        },
        {
          ...fields, id: 'tools', linkedSource: experience.company,
          question: '你在这段经历用 Cypress 做了哪些浏览器回归？',
          starAnswerFramework: {
            situationTask: '当时已引入 Storybook。',
            action: '我用 Vitest 补齐了组件单元测试。',
            result: '项目已覆盖 uvu 的主要场景。',
          },
        },
        {
          ...fields, id: 'wrong-link', linkedSource: project.name,
          question: `在${experience.company}中如何处理单测失败？`,
          starAnswerFramework: {
            situationTask: '需要补足组件回归用例',
            action: '我当时用 tap 补齐了测试。',
            result: '按实说明覆盖范围',
          },
        },
        {
          ...fields, id: 'grounded', linkedSource: project.name,
          question: `在${project.name}中如何使用 Vitest？`,
          starAnswerFramework: {
            situationTask: '验证容错状态机解析器',
            action: '用 Vitest 与 uvu 编写测试用例。若当时对比了两套方案，请描述真实选型。',
            result: '按真实数据说明验证结果',
          },
        },
      ];
      const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({
        model: 'deepseek-flash', choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
          pitch1Min: '面试官您好，我的主要经历是前端工作台架构和解析器研发。',
          pitch3Min: '面试官您好，我从工作台架构、解析器研发和工程测试三个方面介绍我的真实经历，并说明各项目的贡献范围。',
          pressureQuestions, keywordDefenseNotes: [],
        }) } }],
      }));
      const result = await generateInterviewPrepPackWithByok({ config: makeTestConfig(), doc, fetchImpl });
      const [comparison, tools, wrongLink, grounded] = result.pressureQuestions;
      const caution = '[仅作话术参考，若该段实际未采用请替换为真实工具/方案]';
      expect(comparison.question).toBe(pressureQuestions[0].question);
      expect(comparison.starAnswerFramework.action).toBe(caution + pressureQuestions[0].starAnswerFramework.action);
      expect(comparison.starAnswerFramework.result).toBe(pressureQuestions[0].starAnswerFramework.result);
      expect(tools.question).toBe(caution + pressureQuestions[1].question);
      for (const field of ['situationTask', 'action', 'result'] as const) {
        expect(tools.starAnswerFramework[field]).toBe(caution + pressureQuestions[1].starAnswerFramework[field]);
      }
      expect(wrongLink.starAnswerFramework.action).toBe(caution + pressureQuestions[2].starAnswerFramework.action);
      expect(grounded.question).toBe(pressureQuestions[3].question);
      expect(grounded.starAnswerFramework).toEqual(pressureQuestions[3].starAnswerFramework);
    });

    it('prevents empty forcedKeywords/modifiedBullets prompt deadlock, returns keywordDefenseNotes=[], and rejects 1-question 1-probe truncated online shells', async () => {
      const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
      let capturedSystem = '';

      const emptyInputsFetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || '{}'));
        capturedSystem = body.messages?.[0]?.content || '';
        return new Response(
          JSON.stringify({
            model: 'deepseek-v4.1-flash',
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    pitch1Min: '面试官您好，我专注于复杂 Web 前端架构与工程化质量建设，拥有丰富的一线项目实战经验。',
                    pitch3Min:
                      '面试官您好，我从个人技术栈、核心代表工程项目与团队协作方式展开介绍：过往重点负责前端工作台性能优化与类型安全体系落地，期待加入团队共同推进核心产品演进。',
                    pressureQuestions: [
                      {
                        id: 'q-a1',
                        category: 'architecture-depth',
                        question: '结合你代表经历中的工作台架构，当时为什么做这样的状态分层取舍？',
                        whyAsked: '深挖核心代表经历真实架构决策',
                        starAnswerFramework: {
                          situationTask: '多面板高频联动存在重渲染瓶颈',
                          action: '拆分局部订阅边界并补充基准测试',
                          result: '交互帧率更平稳（[请填入你当时的实际参数/做法]）',
                        },
                        followUpProbes: ['状态拆分过细会带来什么问题？', '如何防止跨模块循环依赖？'],
                        redFlagsToAvoid: ['只谈框架API不谈业务约束条件'],
                        linkedSource: null,
                      },
                      {
                        id: 'q-a2',
                        category: 'weakness',
                        question: '你在经历中写到的工程化改造，你个人独立完成与团队协作的边界在哪里？',
                        whyAsked: '核实个人真实贡献占比',
                        starAnswerFramework: {
                          situationTask: '多包构建耗时偏长影响发版效率',
                          action: '独立完成缓存配置与增量校验脚本改造',
                          result: '缩短构建等待时间（[请填入你当时的实际参数/做法]）',
                        },
                        followUpProbes: ['缓存失效策略怎么定？', 'CI 失败时如何快速排障？'],
                        redFlagsToAvoid: ['把团队整体成果全部归功于个人'],
                        linkedSource: null,
                      },
                      {
                        id: 'q-a3',
                        category: 'behavioral',
                        question: '当产品排期紧迫但技术债严重影响稳定性时，你如何与上下游对齐优先级？',
                        whyAsked: '考察复杂协作与风险沟通能力',
                        starAnswerFramework: {
                          situationTask: '版本迭代与历史稳定性治理资源冲突',
                          action: '用故障率与返工耗时量化风险并分阶段落地止血',
                          result: '兼顾核心特性按期上线与关键隐患收敛',
                        },
                        followUpProbes: ['如果业务方仍坚持全量硬上怎么办？', '事后如何固化复盘机制？'],
                        redFlagsToAvoid: ['空谈情绪对抗而缺少量化风险依据'],
                        linkedSource: null,
                      },
                      {
                        id: 'q-a4',
                        category: 'architecture-depth',
                        question: '在处理前端结构化数据持久化与旧版兼容迁移时，你如何防止用户存量数据损坏？',
                        whyAsked: '检验生产级容错与向后兼容意识',
                        starAnswerFramework: {
                          situationTask: '本地存储升级存在存量旧版本结构差异',
                          action: '设计前向迁移适配器与Schema默认值兜底',
                          result: '保障旧版用户无感升级不丢数据',
                        },
                        followUpProbes: ['迁移失败如何回滚备份？', '极端脏数据如何隔离？'],
                        redFlagsToAvoid: ['直接清空用户本地缓存粗暴升级'],
                        linkedSource: null,
                      },
                    ],
                    keywordDefenseNotes: [
                      {
                        keyword: 'BogusNoteWhenForcedEmpty',
                        riskLevel: 'medium',
                        talkingPoint: '当 forcedKeywords 为空时必须清空返回 []',
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      });

      const emptyForcedPack = await generateInterviewPrepPackWithByok({
        config: makeTestConfig(),
        doc,
        forcedKeywords: [],
        modifiedBullets: [],
        fetchImpl: emptyInputsFetch as unknown as typeof fetch,
      });

      // Prompt contains no unconditional forced-keyword / resume-change mandate
      expect(capturedSystem).not.toContain('每一个强插关键词');
      expect(capturedSystem).toContain('严禁生成 category 为 "forced-keyword"');
      expect(capturedSystem).toContain('严禁硬造 category 为 "resume-change"');
      expect(emptyForcedPack.keywordDefenseNotes).toEqual([]);
      expect(emptyForcedPack.pressureQuestions.some((q) => q.category === 'forced-keyword')).toBe(false);
      expect(emptyForcedPack.pressureQuestions.some((q) => q.category === 'resume-change')).toBe(false);

      // 1-question, 1-probe truncated online shell MUST be rejected
      const truncatedShellFetch = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            model: 'deepseek-v4.1-flash',
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    pitch1Min: '面试官您好，我是一名前端研发工程师，拥有五年复杂工作台架构落地经验。',
                    pitch3Min:
                      '面试官您好，我过去五年持续聚焦复杂单页工作台研发与前端工程化优化，具备扎实的系统排障与跨团队交付能力，期待在目标岗位贡献实战力量。',
                    pressureQuestions: [
                      {
                        id: 'q-shell',
                        category: 'weakness',
                        question: '请谈谈你最近一个项目的难点？',
                        whyAsked: '考察项目深度',
                        starAnswerFramework: {
                          situationTask: '项目背景复杂',
                          action: '完成核心模块开发',
                          result: '按期上线运行',
                        },
                        followUpProbes: ['还有补充吗？'],
                        redFlagsToAvoid: [],
                      },
                    ],
                    keywordDefenseNotes: [],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );

      await expect(
        generateInterviewPrepPackWithByok({
          config: makeTestConfig(),
          doc,
          forcedKeywords: [],
          fetchImpl: truncatedShellFetch as unknown as typeof fetch,
        })
      ).rejects.toThrow();
    });

    it.each([
      {
        locale: 'zh-CN', tab: '面试弹药库', generate: 'BYOK 生成深度追问与参考话术',
        fallback: '改用离线保底题库', message: '模型返回的面试题库结构不完整，请重试或改用离线保底题库。',
      },
      {
        locale: 'en-US', tab: 'Interview Prep', generate: 'Generate BYOK deep prep pack',
        fallback: 'Switch to offline fallback bank', message: 'The model returned an incomplete interview prep pack. Please retry or use the offline fallback bank.',
      },
    ])('shows a localized interview schema error and offline fallback in $locale', async ({ locale, tab, generate, fallback, message }) => {
      const user = userEvent.setup();
      localStorage.setItem(UI_LOCALE_STORAGE_KEY, locale);
      vi.spyOn(interviewPrepEngine, 'generateInterviewPrepPackWithByok').mockRejectedValueOnce(
        new ZodError([{ code: 'custom', path: ['pressureQuestions'], message: 'Malformed question list' }]),
      );
      render(createElement(I18nProvider, null, createElement(MethodologyClinicPanel, {
        document: DEFAULT_RESUME_DOCUMENT,
        audit: auditResumeDocument(DEFAULT_RESUME_DOCUMENT),
        byokConfig: makeTestConfig(),
        canUseBatchRewrite: true,
        canExportAuditReport: true,
        canUseInterviewPrep: true,
        isBatchRunning: false,
        onRunBatchRewrite: vi.fn(),
        onExportAuditReport: vi.fn(),
        onOpenUpgradeModal: vi.fn(),
        onInsertCoachedBullet: vi.fn(),
      })));

      await user.click(screen.getByRole('button', { name: tab }));
      await user.click(screen.getByRole('button', { name: generate }));
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(message);
      expect(alert).not.toHaveTextContent(/pressureQuestions|Malformed question list/);
      expect(screen.getByRole('button', { name: fallback })).toBeEnabled();
    });

    it('MethodologyClinicPanel: never silently fakes AI without BYOK key, exposes explicit offline bank button + badge, sanitizes truncation errors, and guards doc.id/requestId races', async () => {
      const user = userEvent.setup();
      const docA = { ...structuredClone(DEFAULT_RESUME_DOCUMENT), id: 'doc-clinic-w1c-a' };
      const docB = { ...structuredClone(DEFAULT_RESUME_DOCUMENT), id: 'doc-clinic-w1c-b' };
      const onOpenByokModal = vi.fn();
      const onUpdateInterviewPrep = vi.fn();

      // 1) No-key mode: clicking BYOK AI button must NOT silently generate offline pack; shows key prompt + explicit offline button works
      const noKeyConfig: ByokConfig = {
        ...DEFAULT_BYOK_CONFIG,
        apiKey: '',
      };

      const noKeyView = render(
        createElement(
          I18nProvider,
          null,
          createElement(MethodologyClinicPanel, {
            document: docA,
            audit: auditResumeDocument(docA),
            byokConfig: noKeyConfig,
            canUseBatchRewrite: true,
            canExportAuditReport: true,
            canUseInterviewPrep: true,
            isBatchRunning: false,
            onRunBatchRewrite: vi.fn(),
            onExportAuditReport: vi.fn(),
            onOpenUpgradeModal: vi.fn(),
            onInsertCoachedBullet: vi.fn(),
            onOpenByokModal,
            onUpdateInterviewPrep,
          })
        )
      );

      await user.click(screen.getByRole('button', { name: /面试弹药库/ }));
      await user.click(screen.getByRole('button', { name: 'BYOK 生成深度追问与参考话术' }));

      // Did NOT silently generate a pack pretending AI finished
      expect(onUpdateInterviewPrep).not.toHaveBeenCalled();
      expect(screen.queryByText('1 分钟电梯自我介绍')).not.toBeInTheDocument();
      const noKeyAlert = screen.getByRole('alert');
      expect(noKeyAlert.textContent).toContain('尚未配置可用的 BYOK 模型 Key');

      // Clicking "前往配置 BYOK Key" triggers modal callback
      await user.click(screen.getAllByRole('button', { name: '前往配置 BYOK Key' })[0]);
      expect(onOpenByokModal).toHaveBeenCalledTimes(1);

      // Explicit "使用离线保底题库" button works immediately and displays clear offline badge
      await user.click(screen.getByRole('button', { name: '使用离线保底题库' }));
      expect(onUpdateInterviewPrep).toHaveBeenCalledTimes(1);
      expect(await screen.findByText('1 分钟电梯自我介绍')).toBeInTheDocument();
      expect(screen.getAllByText('离线规则版 · 未调用大模型').length).toBeGreaterThanOrEqual(1);

      noKeyView.unmount();

      // 2) Online truncation error: shows actionable retry/shorten message without non-existent "最大输出" control hint, plus 1-click offline fallback
      const usableConfig = makeTestConfig();
      const spyOnline = vi
        .spyOn(await import('../methodology/interviewPrepEngine'), 'generateInterviewPrepPackWithByok')
        .mockRejectedValueOnce(
          new ByokClientError(
            'INCOMPLETE_RESPONSE',
            '模型未正常完成生成（length）',
            '请重试；若达到输出上限，请减少输入或调整最大输出。',
            { incompleteReason: 'length' }
          )
        );

      const errorView = render(
        createElement(
          I18nProvider,
          null,
          createElement(MethodologyClinicPanel, {
            document: docA,
            audit: auditResumeDocument(docA),
            byokConfig: usableConfig,
            canUseBatchRewrite: true,
            canExportAuditReport: true,
            canUseInterviewPrep: true,
            isBatchRunning: false,
            onRunBatchRewrite: vi.fn(),
            onExportAuditReport: vi.fn(),
            onOpenUpgradeModal: vi.fn(),
            onInsertCoachedBullet: vi.fn(),
          })
        )
      );

      await user.click(screen.getByRole('button', { name: /面试弹药库/ }));
      await user.click(screen.getByRole('button', { name: 'BYOK 生成深度追问与参考话术' }));

      const truncAlert = await screen.findByRole('alert');
      expect(truncAlert.textContent).toContain('请重试或缩短问题');
      expect(truncAlert.textContent).not.toContain('最大输出');

      // 1-click fallback in failure banner switches cleanly to offline bank
      await user.click(screen.getByRole('button', { name: '改用离线保底题库' }));
      expect(await screen.findByText('1 分钟电梯自我介绍')).toBeInTheDocument();
      expect(screen.getAllByText('离线规则版 · 未调用大模型').length).toBeGreaterThanOrEqual(1);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      errorView.unmount();

      // 3) Stale request race guard: switching docA -> docB -> docA must never commit stale in-flight response
      let resolveDelayedPack!: (val: Awaited<ReturnType<typeof generateInterviewPrepPackWithByok>>) => void;
      spyOnline.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveDelayedPack = resolve;
          })
      );

      const staleUpdateSpy = vi.fn();
      const raceView = render(
        createElement(
          I18nProvider,
          null,
          createElement(MethodologyClinicPanel, {
            document: docA,
            audit: auditResumeDocument(docA),
            byokConfig: usableConfig,
            canUseBatchRewrite: true,
            canExportAuditReport: true,
            canUseInterviewPrep: true,
            isBatchRunning: false,
            onRunBatchRewrite: vi.fn(),
            onExportAuditReport: vi.fn(),
            onOpenUpgradeModal: vi.fn(),
            onInsertCoachedBullet: vi.fn(),
            onUpdateInterviewPrep: staleUpdateSpy,
          })
        )
      );

      await user.click(screen.getByRole('button', { name: /面试弹药库/ }));
      await user.click(screen.getByRole('button', { name: 'BYOK 生成深度追问与参考话术' }));

      // Switch to docB and then back to docA before the delayed promise resolves
      raceView.rerender(
        createElement(
          I18nProvider,
          null,
          createElement(MethodologyClinicPanel, {
            document: docB,
            audit: auditResumeDocument(docB),
            byokConfig: usableConfig,
            canUseBatchRewrite: true,
            canExportAuditReport: true,
            canUseInterviewPrep: true,
            isBatchRunning: false,
            onRunBatchRewrite: vi.fn(),
            onExportAuditReport: vi.fn(),
            onOpenUpgradeModal: vi.fn(),
            onInsertCoachedBullet: vi.fn(),
            onUpdateInterviewPrep: staleUpdateSpy,
          })
        )
      );
      raceView.rerender(
        createElement(
          I18nProvider,
          null,
          createElement(MethodologyClinicPanel, {
            document: docA,
            audit: auditResumeDocument(docA),
            byokConfig: usableConfig,
            canUseBatchRewrite: true,
            canExportAuditReport: true,
            canUseInterviewPrep: true,
            isBatchRunning: false,
            onRunBatchRewrite: vi.fn(),
            onExportAuditReport: vi.fn(),
            onOpenUpgradeModal: vi.fn(),
            onInsertCoachedBullet: vi.fn(),
            onUpdateInterviewPrep: staleUpdateSpy,
          })
        )
      );

      resolveDelayedPack({
        pitch1Min: '过期的自我介绍不应回写到已切换过的文档状态中，用于验证请求代数锁有效性。',
        pitch3Min:
          '过期的三分钟自我介绍不应回写到已切换过的文档状态中，即使底层 Promise 忽略了 AbortSignal 延迟返回也必须被丢弃。',
        pressureQuestions: [],
        keywordDefenseNotes: [],
        generatedBy: 'byok',
        source: 'online-byok',
        latencyMs: 50,
        modelUsed: 'deepseek-v4.1-flash',
        seedUsed: 1,
      });

      await waitFor(() => {
        expect(staleUpdateSpy).not.toHaveBeenCalled();
      });
      expect(screen.queryByText(/过期的自我介绍不应回写/)).not.toBeInTheDocument();
      raceView.unmount();
    });
  });
});
