import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_BYOK_CONFIG } from '../byok/byokClient';
import { parseResumeRawText } from '../core/documentParser';
import {
  cleanExtractedResumeLine,
  compactCjkSpaces,
  detectCmapGarbleRisk,
  splitInlineResumeLabels,
} from '../core/documentParser/textCleaner';

it.each(['ollama', 'ollama-chat'] as const)('refines pasted resumes with keyless %s over IPv6 loopback', async (protocol) => {
  const rawText = '姓名：王五\n工作经历：2022 年至今，负责开发维护内部前端工作台。';
  const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
    done: true, message: { content: JSON.stringify({ basics: { fullName: '王五' } }) },
  }));
  vi.stubGlobal('fetch', fetchImpl);
  try {
    const preview = await parseResumeRawText({ rawText, useAiRefinement: true, byokConfig: {
      ...DEFAULT_BYOK_CONFIG, model: 'fixture-model', protocol, baseUrl: 'http://[::1]:11434', apiKey: '',
    } });
    expect(preview.parserEngine).toBe('byok-text');
    expect(preview.document.basics.fullName).toBe('王五');
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith('http://[::1]:11434/api/chat', expect.objectContaining({ method: 'POST' }));
  } finally {
    vi.unstubAllGlobals();
  }
});

describe('P2-2 PDF parser hardening: textCleaner', () => {
  describe('compactCjkSpaces', () => {
    it('merges single spaces between CJK characters while keeping English word spacing intact', () => {
      expect(compactCjkSpaces('项 目 经 历')).toBe('项目经历');
      expect(compactCjkSpaces('高 级 后 端 工 程 师')).toBe('高级后端工程师');
      expect(compactCjkSpaces('Senior Software Engineer')).toBe('Senior Software Engineer');
      expect(compactCjkSpaces('TypeScript React Node.js')).toBe('TypeScript React Node.js');
    });

    it('repairs broken dates, phone numbers, and percentages without collapsing date ranges', () => {
      expect(compactCjkSpaces('202 3 . 09 - 202 5 . 10')).toBe('2023.09 - 2025.10');
      expect(compactCjkSpaces('1 3 8 - 1 2 3 4 - 5 6 7 8')).toBe('138-1234-5678');
      expect(compactCjkSpaces('9 9 . 9 %')).toBe('99.9%');
    });

    it('strictly preserves multi-space (>=2) column separators and tabs', () => {
      expect(compactCjkSpaces('项 目 经 历  202 3 . 09 - 202 5 . 10')).toBe(
        '项目经历  2023.09 - 2025.10'
      );
      expect(compactCjkSpaces('高 级 工 程 师   Senior Software Engineer')).toBe(
        '高级工程师   Senior Software Engineer'
      );
      expect(compactCjkSpaces('教 育 背 景\t清 华 大 学')).toBe('教育背景\t清华大学');
    });

    it('preserves ordered list numbering, date ranges, and word+version phrases untouched', () => {
      expect(compactCjkSpaces('1. 2024年负责核心重构')).toBe('1. 2024年负责核心重构');
      expect(compactCjkSpaces('2. 100万日活')).toBe('2. 100万日活');
      expect(compactCjkSpaces('10. 2024年主导系统升级')).toBe('10. 2024年主导系统升级');
      expect(compactCjkSpaces('2023.09 2025.10')).toBe('2023.09 2025.10');
      expect(compactCjkSpaces('React 18 2024')).toBe('React 18 2024');
      expect(compactCjkSpaces('2023. 09')).toBe('2023.09');
      expect(compactCjkSpaces('可用性99. 9%')).toBe('可用性99.9%');
    });
  });

  describe('splitInlineResumeLabels', () => {
    it('splits glued Chinese and English contact/profile labels with pipe separators', () => {
      expect(
        splitInlineResumeLabels('手机：13800001111邮箱：a@b.com求职意向：前端开发')
      ).toBe('手机：13800001111 | 邮箱：a@b.com | 求职意向：前端开发');

      expect(splitInlineResumeLabels('姓名：张三性别：男学历：本科微信：dev_zhang')).toBe(
        '姓名：张三 | 性别：男 | 学历：本科 | 微信：dev_zhang'
      );

      expect(splitInlineResumeLabels('Phone: 13800001111Email: a@b.com')).toBe(
        'Phone: 13800001111 | Email: a@b.com'
      );
    });

    it('protects https URLs and email addresses from erroneous splitting', () => {
      expect(
        splitInlineResumeLabels(
          'GitHub：https://github.com/user/repo邮箱：dev.user@example.com'
        )
      ).toBe('GitHub：https://github.com/user/repo | 邮箱：dev.user@example.com');

      expect(
        splitInlineResumeLabels('个人主页：https://github.com/user/repo/portfolio:v2')
      ).toBe('个人主页：https://github.com/user/repo/portfolio:v2');

      expect(splitInlineResumeLabels('Email: name@email.comPhone: 13800001111')).toBe(
        'Email: name@email.com | Phone: 13800001111'
      );
    });

    it('protects compound Chinese labels, ALL-CAPS English words, and literal NUL mask strings', () => {
      expect(splitInlineResumeLabels('本科专业：计算机')).toBe('本科专业：计算机');
      expect(splitInlineResumeLabels('公司邮箱：a@b.com')).toBe('公司邮箱：a@b.com');
      expect(splitInlineResumeLabels('备用手机：13900002222')).toBe('备用手机：13900002222');
      expect(splitInlineResumeLabels('工作地点：上海')).toBe('工作地点：上海');
      expect(splitInlineResumeLabels('户籍地址：北京')).toBe('户籍地址：北京');
      expect(splitInlineResumeLabels('个人邮箱：a@b.com')).toBe('个人邮箱：a@b.com');
      expect(splitInlineResumeLabels('联系手机：13800001111')).toBe('联系手机：13800001111');
      expect(splitInlineResumeLabels('联系方式：13800001111')).toBe('联系方式：13800001111');
      expect(
        splitInlineResumeLabels('姓名：张三公司邮箱：a@b.com本科专业：计算机工作地点：上海')
      ).toBe('姓名：张三 | 公司邮箱：a@b.com | 本科专业：计算机 | 工作地点：上海');
      expect(splitInlineResumeLabels('学历：本科专业：计算机')).toBe('学历：本科 | 专业：计算机');
      expect(splitInlineResumeLabels('FULLNAME: Alice')).toBe('FULLNAME: Alice');
      expect(splitInlineResumeLabels('邮箱：a@b.com 备注：\u0000M0\u0000')).toBe(
        '邮箱：a@b.com 备注：\u0000M0\u0000'
      );
    });

    it('cleans NBSP and zero-width characters in cleanExtractedResumeLine', () => {
      expect(
        cleanExtractedResumeLine('手\u200b 机\u00a0：\uFEFF1 3 8 - 1 2 3 4 - 5 6 7 8邮 箱：a@b.com')
      ).toBe('手机：138-1234-5678 | 邮箱：a@b.com');
    });
  });

  describe('detectCmapGarbleRisk', () => {
    it('does not flag normal bilingual resume content', () => {
      const normalResume = `
        张三 | 高级前端工程师
        手机：138-1234-5678 | 邮箱：zhangsan@example.com | GitHub：https://github.com/zhangsan
        工作经历
        2022.07 - 2025.10  某科技公司  Senior Frontend Engineer
        负责 TypeScript + React 18 核心编辑器架构重构，首屏 LCP 降低 42%，可用性达 99.9%。
      `;
      const risk = detectCmapGarbleRisk(normalResume);
      expect(risk.isGarbled).toBe(false);
      expect(risk.garbledRatio).toBe(0);
      expect(risk.cidArtifactCount).toBe(0);
      expect(risk.validCharRatio).toBeGreaterThan(0.5);
    });

    it('triggers circuit break when Unicode PUA (\\uE000-\\uF8FF) ratio exceeds 15%', () => {
      const puaChunk = '\uE001\uE002\uE003\uE004\uE005\uE006\uE007\uE008\uE009\uE00A';
      const normalPart = '张三高级前端工程师负责核心架构重构性能优化高可用系统建设工作经验五年';
      // 10 PUA chars + 32 normal chars => 10/42 ≈ 23.8% > 15%
      const risk = detectCmapGarbleRisk(normalPart + puaChunk);
      expect(risk.isGarbled).toBe(true);
      expect(risk.garbledRatio).toBeGreaterThan(0.15);
      expect(risk.reason).toBeTruthy();
    });

    it('triggers circuit break when (cid:N) artifacts appear 3 or more times', () => {
      const textWithCid =
        '张三 高级后端工程师 负责高并发支付清结算系统建设与稳定性保障 (cid:42) 核心交易链路延迟降低 (cid:42) 并完成异地多活容灾演练 (cid:108) 全年零故障运行。';
      const risk = detectCmapGarbleRisk(textWithCid);
      expect(risk.isGarbled).toBe(true);
      expect(risk.cidArtifactCount).toBe(3);
      expect(risk.reason).toContain('cid');
    });

    it('triggers circuit break on encrypted-font symbol gibberish with low valid char density', () => {
      const gibberish =
        '¤¥¦§¨©ª«¬®¯°±²³´µ¶·¸¹º»¼½¾¿×÷!@#$%^&*()_+-=[]{}|;:<>?/~`¤¥¦§¨©ª«¬®¯°±²³´µ¶·';
      const risk = detectCmapGarbleRisk(gibberish);
      expect(risk.isGarbled).toBe(true);
      expect(risk.validCharRatio).toBeLessThan(0.35);
      expect(risk.reason).toBeTruthy();
    });

    it('triggers circuit break when total non-space characters are below 30', () => {
      const risk = detectCmapGarbleRisk('张三 简历');
      expect(risk.isGarbled).toBe(true);
      expect(risk.reason).toBeTruthy();
    });
  });
});
