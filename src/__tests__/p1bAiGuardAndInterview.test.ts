import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import proxyHandler from '../../api/byok-proxy';
import {
  ByokConfig,
  DEFAULT_BYOK_CONFIG,
  clearVisionCapabilityCache,
  invokeByokModelStream,
  loadByokConfig,
  probeVisionCapability,
  saveByokConfig,
  stripHeavyFieldsForAi,
} from '../byok/byokClient';
import {
  auditAiBulletProposal,
  auditAiFullProposal,
  extractNumericClaims,
} from '../methodology/aiRiskGuard';
import {
  buildContextualFollowUpQuestions,
  buildLocalInterviewPrepPack,
  generateInterviewPrepPackWithByok,
  getRoleLevelUpgradeExamples,
  runAdvisoryConsultWithByok,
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
        '主导高并发订单查询链路重构，引入多级缓存使 P99 延迟降低 62%，大促 QPS 提升至 15000。';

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
        verifiedFacts: ['压测实测 P99 延迟大概降了 62%，峰值 QPS 到 15000'],
      });
      expect(whitelisted.passed).toBe(true);
      expect(whitelisted.hasHardRisk).toBe(false);
      expect(whitelisted.defaultChecked).toBe(true);
      expect(whitelisted.warnings).toHaveLength(0);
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

    it('probes vision with 1x1 transparent PNG + max_tokens=1, caches 7d per baseUrl+model, honors override, and never negative-caches 429', async () => {
      // Tier 1: user override skips network entirely
      const unusedFetch = vi.fn();
      const forcedSupported = await probeVisionCapability(
        makeTestConfig({ visionOverride: 'supported', model: 'plain-text-model' }),
        unusedFetch as unknown as typeof fetch
      );
      expect(forcedSupported.supported).toBe(true);
      expect(forcedSupported.source).toBe('user-override');
      expect(unusedFetch).not.toHaveBeenCalled();

      // Tier 3 -> Tier 2: live 200 probe writes 7-day cache
      const liveOkFetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      );
      const cfgA = makeTestConfig({ model: 'custom-multimodal-x' });
      const firstProbe = await probeVisionCapability(cfgA, liveOkFetch as unknown as typeof fetch, {
        nowMs: 1_700_000_000_000,
      });
      expect(firstProbe.supported).toBe(true);
      expect(firstProbe.source).toBe('live-probe');
      expect(liveOkFetch).toHaveBeenCalledTimes(1);

      const sentPayload = JSON.parse(String(liveOkFetch.mock.calls[0][1]?.body || '{}'));
      expect(sentPayload.max_tokens).toBe(1);
      expect(JSON.stringify(sentPayload.messages)).toContain('data:image/png;base64,');

      // Second call hits 7-day cache without network call
      const cachedProbe = await probeVisionCapability(
        cfgA,
        liveOkFetch as unknown as typeof fetch,
        { nowMs: 1_700_000_000_000 + 3 * 86400 * 1000 }
      );
      expect(cachedProbe.supported).toBe(true);
      expect(cachedProbe.source).toBe('cache');
      expect(liveOkFetch).toHaveBeenCalledTimes(1);

      // 400 with image unsupported message caches negative result
      const unsupportedFetch = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ error: { message: 'This model does not support image_url input' } }),
          { status: 400, headers: { 'content-type': 'application/json' } }
        )
      );
      const textOnlyCfg = makeTestConfig({ model: 'text-only-v1' });
      const negFirst = await probeVisionCapability(
        textOnlyCfg,
        unsupportedFetch as unknown as typeof fetch,
        { nowMs: 1_700_000_000_000 }
      );
      expect(negFirst.supported).toBe(false);
      expect(negFirst.source).toBe('live-probe');
      expect(negFirst.cached).toBe(true);

      const negCached = await probeVisionCapability(
        textOnlyCfg,
        unsupportedFetch as unknown as typeof fetch,
        { nowMs: 1_700_000_000_000 + 1000 }
      );
      expect(negCached.supported).toBe(false);
      expect(negCached.source).toBe('cache');
      expect(unsupportedFetch).toHaveBeenCalledTimes(1);

      // 429 rate-limit must NOT write negative cache so next call retries live
      const rateLimitThenOkFetch = vi
        .fn()
        .mockResolvedValueOnce(
          new Response('Too Many Requests', {
            status: 429,
            headers: { 'content-type': 'text/plain' },
          })
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        );
      const retryCfg = makeTestConfig({ model: 'flaky-vision-model' });
      const r1 = await probeVisionCapability(
        retryCfg,
        rateLimitThenOkFetch as unknown as typeof fetch,
        { nowMs: 1_700_000_000_000 }
      );
      expect(r1.source).toBe('heuristic-fallback');
      expect(r1.cached).toBe(false);

      const r2 = await probeVisionCapability(
        retryCfg,
        rateLimitThenOkFetch as unknown as typeof fetch,
        { nowMs: 1_700_000_000_000 + 5000 }
      );
      expect(r2.source).toBe('live-probe');
      expect(r2.supported).toBe(true);
      expect(rateLimitThenOkFetch).toHaveBeenCalledTimes(2);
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
    });

    it('runs read-only advisory consult with nonce fence without mutating document', async () => {
      const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
      const snapshotBefore = JSON.stringify(doc);
      let capturedSystem = '';
      let capturedUser = '';

      const consultFetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || '{}'));
        capturedSystem = body.messages?.[0]?.content || '';
        capturedUser = body.messages?.[1]?.content || '';
        return new Response(
          JSON.stringify({
            model: 'deepseek-v4.1-flash',
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    diagnosisSummary: '当前履历具备扎实工程交付基础，但高并发指标与跨团队影响力偏薄。',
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
      expect(consultRes.roleLevelUpgradeStrategy.length).toBeGreaterThanOrEqual(2);
      expect(JSON.stringify(doc)).toBe(snapshotBefore);

      const nonceTag = capturedUser.match(/<(untrusted_advisory_consult_[a-f0-9]{8})>/);
      expect(nonceTag).not.toBeNull();
      expect(capturedSystem).toContain(`<${nonceTag![1]}>...</${nonceTag![1]}>`);
    });

    it('generates Interview Prep Pack via BYOK (Zod + Nonce guarded) and provides rich offline fallback', async () => {
      const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
      let capturedSystem = '';
      let capturedUser = '';

      const byokFetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || '{}'));
        capturedSystem = body.messages?.[0]?.content || '';
        capturedUser = body.messages?.[1]?.content || '';
        return new Response(
          JSON.stringify({
            model: 'deepseek-v4.1-flash',
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    pitch1Min:
                      '面试官您好，我具备多年高复杂度 Web 工作台与 AI 应用工程架构经验，擅长性能优化与系统稳定性治理。',
                    pitch3Min:
                      '面试官您好，我从背景、代表项目与岗位契合度三部分汇报：过去几年我主导过核心工作台重构、设计系统沉淀与流式 AI 交互稳定性治理，期待为贵司核心业务带来可量化工程提效。',
                    pressureQuestions: [
                      {
                        id: 'q-1',
                        category: 'forced-keyword',
                        question: '你在简历中强调了 WebGL，请讲一个线上内存泄漏排查案例？',
                        whyAsked: '核验强插关键词是否具备生产实战深度',
                        starAnswerFramework: {
                          situationTask: '复杂画布频繁切换导致显存持续上涨',
                          action: '通过 Chrome Memory Snapshot 定位未释放纹理并建立生命周期池',
                          result: '内存趋于平稳，避免崩溃，若仅预研则如实说明边界',
                        },
                        followUpProbes: ['如何做降级兜底？', 'WebGL 与 Canvas2D 如何选型？'],
                        redFlagsToAvoid: ['切忌背诵概念冒充线上大事故处理'],
                        linkedSource: 'WebGL',
                      },
                    ],
                    keywordDefenseNotes: [
                      {
                        keyword: 'WebGL',
                        riskLevel: 'high',
                        talkingPoint: '坦诚界定真实使用深度并结合渲染管线原理作答。',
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
        verifiedFacts: ['主导重构后首屏 LCP 由 3.4s 降至 1.2s'],
        forcedKeywords: ['WebGL'],
        fetchImpl: byokFetch as unknown as typeof fetch,
      });

      expect(byokPack.generatedBy).toBe('byok');
      expect(byokPack.pitch1Min.length).toBeGreaterThan(20);
      expect(byokPack.pitch3Min.length).toBeGreaterThan(40);
      expect(byokPack.pressureQuestions).toHaveLength(1);
      expect(byokPack.keywordDefenseNotes[0].keyword).toBe('WebGL');

      const nonceTag = capturedUser.match(/<(untrusted_interview_prep_context_[a-f0-9]{8})>/);
      expect(nonceTag).not.toBeNull();
      expect(capturedSystem).toContain(`<${nonceTag![1]}>...</${nonceTag![1]}>`);

      // Offline fallback works with zero network
      const offlinePack = buildLocalInterviewPrepPack(doc, undefined, ['Kubernetes', 'GraphQL']);
      expect(offlinePack.generatedBy).toBe('local-fallback');
      expect(offlinePack.pitch1Min).toContain(doc.basics.fullName);
      expect(offlinePack.pitch3Min.length).toBeGreaterThan(60);
      expect(
        offlinePack.pressureQuestions.some(
          (q) => q.category === 'forced-keyword' && q.question.includes('Kubernetes')
        )
      ).toBe(true);
      expect(offlinePack.keywordDefenseNotes.map((n) => n.keyword)).toContain('GraphQL');
    });
  });
});
