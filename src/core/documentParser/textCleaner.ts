/**
 * Pure text normalization and CMap garble detection helpers for PDF resume extraction.
 * Keeps multi-space column/key-value separators (>= 2 spaces or tabs) and English word spacing intact.
 */

export interface CmapGarbleRiskResult {
  isGarbled: boolean;
  garbledRatio: number;
  cidArtifactCount: number;
  validCharRatio: number;
  reason?: string;
}

const CJK_IDEOGRAPH = '[\\u4e00-\\u9fff\\u3400-\\u4dbf]';
const CJK_PUNCT = '[：，。、；（）【】《》！？]';

const CJK_PAIR_SPACE_RE = new RegExp(`(${CJK_IDEOGRAPH}) (?=${CJK_IDEOGRAPH})`, 'g');
const CJK_BEFORE_PUNCT_SPACE_RE = new RegExp(`(${CJK_IDEOGRAPH}) (?=${CJK_PUNCT})`, 'g');
const CJK_AFTER_PUNCT_SPACE_RE = new RegExp(`(${CJK_PUNCT}) (?=${CJK_IDEOGRAPH})`, 'g');

const FOUR_DIGIT_YEAR_RE = /^(?:19|20)\d{2}$/;
const EN_WORD_SPACE_BEFORE_RE = /[A-Za-z][A-Za-z0-9._+#-]* $/;
const CJK_CHAR_RE = /[\u4e00-\u9fff\u3400-\u4dbf]/;

/**
 * Repairs single-space insertions inside CJK runs and broken numeric tokens
 * (dates, phone numbers, percentages) common in WPS / LaTeX / Canva exported PDFs,
 * while strictly preserving >=2 consecutive spaces, tabs, and normal English word spacing.
 */
export function compactCjkSpaces(text: string): string {
  if (!text) return '';

  // Split by multi-space (>=2) or tab delimiters so column/field gutters are never collapsed.
  const parts = text.split(/( {2,}|\t+)/);
  for (let i = 0; i < parts.length; i += 2) {
    let seg = parts[i];
    if (!seg) continue;

    // 1. Merge single spaces between CJK ideographs and adjacent CJK punctuation
    seg = seg
      .replace(CJK_PAIR_SPACE_RE, '$1')
      .replace(CJK_BEFORE_PUNCT_SPACE_RE, '$1')
      .replace(CJK_AFTER_PUNCT_SPACE_RE, '$1');

    // 2. Merge broken 1-2 digit numeric fragments ("202 3" -> "2023", "1 3 8" -> "138", "9 9" -> "99", "0 9" -> "09")
    // without concatenating decimal/version dates ("2023.09 2025.10"), standalone 4-digit years,
    // alphanumeric tokens ("Q1 2025", "React18 2024"), or word+number pairs ("React 18 2024").
    seg = seg.replace(/\d+(?: \d+)+/g, (chain, offset: number, full: string) => {
      const tokens = chain.split(' ');
      const before = full.slice(0, offset);
      const after = full.slice(offset + chain.length);

      const firstBlocked =
        before.endsWith('.') ||
        /[A-Za-z]$/.test(before) ||
        EN_WORD_SPACE_BEFORE_RE.test(before);

      const result: string[] = [];
      let cur = tokens[0];
      let curLocked = firstBlocked || FOUR_DIGIT_YEAR_RE.test(cur);

      for (let idx = 1; idx < tokens.length; idx++) {
        const next = tokens[idx];
        const isLast = idx === tokens.length - 1;
        const nextIsDecimalHead = isLast && /^\.\d/.test(after);
        const canMerge =
          !curLocked &&
          next.length <= 2 &&
          !FOUR_DIGIT_YEAR_RE.test(next) &&
          !(nextIsDecimalHead && next.length >= 2 && !FOUR_DIGIT_YEAR_RE.test(`${cur}${next}`));

        if (canMerge) {
          cur += next;
        } else {
          result.push(cur);
          cur = next;
          curLocked = FOUR_DIGIT_YEAR_RE.test(cur);
        }
      }
      result.push(cur);
      return result.join(' ');
    });

    // 3. Tighten broken decimal / date dots while preserving ordered list markers ("1. 2024年...", "2. 100万日活"):
    // (a) dot preceded by a space ("2023 . 09", "99 . 9")
    // (b) explicit 4-digit year + 2-digit month ("2023. 09")
    // (c) multi-digit integer glued to non-list prefix ("可用性99. 9%", "v12. 3")
    seg = seg
      .replace(/(\d) \. ?(\d)/g, '$1.$2')
      .replace(/\b((?:19|20)\d{2})\. (0[1-9]|1[0-2])(?!\d)/g, '$1.$2')
      .replace(/(?<=[^\s\d(（[【,，;；:：、])(\d{2,})\. (\d+)/g, (match, left: string, right: string) => {
        if (FOUR_DIGIT_YEAR_RE.test(right)) return match;
        return `${left}.${right}`;
      });

    // 4. Tighten percentage / per-mille sign ("99.9 %" -> "99.9%")
    seg = seg.replace(/(\d) ([%‰])/g, '$1$2');

    // 5. Tighten phone/landline hyphens ("138 - 1234 - 5678" -> "138-1234-5678") without touching date ranges ("2023.09 - 2025.10")
    seg = seg
      .replace(/\b(1[3-9]\d) ?- ?(\d{4}) ?- ?(\d{4})\b/g, '$1-$2-$3')
      .replace(/\b(0\d{2,3}) ?- ?(\d{7,8})\b/g, '$1-$2');

    parts[i] = seg;
  }

  return parts.join('');
}

const CN_RESUME_LABELS = [
  '手机号码',
  '手机号',
  '联系电话',
  '联系方式',
  '手机',
  '电话',
  '电子邮箱',
  '邮箱',
  '微信号',
  '微信',
  '求职意向',
  '期望岗位',
  '目标岗位',
  '意向岗位',
  '期望薪资',
  '期望城市',
  '到岗时间',
  '工作经验',
  '工作年限',
  '工作地点',
  '最高学历',
  '学历',
  '毕业院校',
  '主修专业',
  '专业',
  '出生年月',
  '出生日期',
  '政治面貌',
  '婚姻状况',
  '所在城市',
  '通讯地址',
  '现居地',
  '居住地',
  '所在地',
  '地址',
  '个人主页',
  '个人网站',
  '作品集',
  '博客',
  '姓名',
  '性别',
  '年龄',
  '籍贯',
  '民族',
];

// Common 2-char Chinese modifiers that form compound labels with a following CN label
// (e.g. "本科专业：", "公司邮箱：", "备用手机：", "户籍地址：", "个人邮箱：", "联系手机：").
const CN_COMPOUND_PREFIXES = new Set([
  '本科',
  '硕士',
  '博士',
  '大专',
  '专科',
  '所学',
  '主修',
  '辅修',
  '就读',
  '毕业',
  '公司',
  '企业',
  '个人',
  '工作',
  '办公',
  '常用',
  '备用',
  '联系',
  '紧急',
  '家庭',
  '户籍',
  '居住',
  '现居',
  '通讯',
  '详细',
  '期望',
  '意向',
  '目标',
  '第一',
  '最高',
  '技术',
  '所在',
]);

const EN_RESUME_LABELS = [
  'Target Role',
  'Telephone',
  'Portfolio',
  'LinkedIn',
  'Location',
  'Position',
  'Education',
  'Experience',
  'Website',
  'Address',
  'Mobile',
  'WeChat',
  'GitHub',
  'Gender',
  'E-mail',
  'Phone',
  'Email',
  'Name',
  'Blog',
  'City',
  'Tel',
  'Age',
];

const EN_LABEL_LOOKAHEAD = EN_RESUME_LABELS.join('|');
// Keep URL protocol & path intact (e.g. /portfolio:v2); only stop before whitespace, CJK, or a glued Title-Case label like ".../repoEmail:"
const PROTECTED_URL_RE = new RegExp(
  `[Hh][Tt][Tt][Pp][Ss]?:\\/\\/(?:(?!(?<!\\/)(?:${EN_LABEL_LOOKAHEAD})\\s*[:：])[^\\s|｜\\u4e00-\\u9fff])+`,
  'g'
);
// Stop email TLD before an attached capitalized English label like "a@b.comEmail:"
const PROTECTED_EMAIL_RE = new RegExp(
  `[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.(?:com|cn|net|org|io|edu|gov|me|co|ai|dev|app|tech|xyz|info|biz|cc|tv|top|vip|pro|hk|tw|uk|us|jp|de|fr|au|ca|[a-z]{2,6})(?!(?:[a-z])|(?=\\.(?:[a-z]{2,})))`,
  'g'
);

const INLINE_LABEL_RE = new RegExp(
  `(?:(?:${CN_RESUME_LABELS.join('|')})|(?:${EN_RESUME_LABELS.join('|')}))\\s*[:：]`,
  'gi'
);

/**
 * Splits glued inline resume key-value labels (e.g. "手机：138...邮箱：a@b.com") with " | "
 * while preserving URLs (http/https), email addresses, compound Chinese labels, and English words untouched.
 */
export function splitInlineResumeLabels(text: string): string {
  if (!text) return '';

  // Dynamic non-colliding sentinel ensures literal text like "\u0000M0\u0000" is never corrupted
  // and its trailing non-ASCII-letter char preserves glued label splits after masked emails/URLs.
  let sentinel = '\u001e\u001f';
  while (text.includes(sentinel)) {
    sentinel += '\u001f';
  }

  const masks: string[] = [];
  const maskToken = (index: number) => `${sentinel}${index}${sentinel}`;

  const maskValue = (match: string): string => {
    const idx = masks.length;
    masks.push(match);
    return maskToken(idx);
  };

  let masked = text.replace(PROTECTED_URL_RE, maskValue);
  masked = masked.replace(PROTECTED_EMAIL_RE, maskValue);

  const restoreRe = new RegExp(`${sentinel}(\\d+)${sentinel}`, 'g');
  const matches = Array.from(masked.matchAll(INLINE_LABEL_RE));
  if (matches.length === 0) {
    return masked.replace(restoreRe, (_, idxStr: string) => masks[Number(idxStr)] ?? '');
  }

  const insertPositions = new Set<number>();

  for (const m of matches) {
    const matchText = m[0];
    const matchStart = m.index ?? 0;
    if (matchStart === 0) continue;

    let labelStart = matchStart;
    const firstChar = matchText[0];
    const prevChar = masked[matchStart - 1];

    // Never split inside an English word (covers both "Username:" and ALL-CAPS "FULLNAME:")
    if (/[A-Za-z]/.test(firstChar) && /[A-Za-z]/.test(prevChar)) {
      continue;
    }

    // Preserve 2-char Chinese compound label prefixes by shifting the split boundary before the compound label
    if (CJK_CHAR_RE.test(firstChar) && matchStart >= 2) {
      const prefix2 = masked.slice(matchStart - 2, matchStart);
      if (CN_COMPOUND_PREFIXES.has(prefix2)) {
        const beforePrefix = masked.slice(0, matchStart - 2);
        // If prefix2 sits right after a previous label's colon (e.g. "学历：本科专业：计算机"), keep it as the prior value
        if (!/[:：]\s*$/.test(beforePrefix)) {
          labelStart = matchStart - 2;
        }
      }
    }

    if (labelStart === 0) continue;

    const before = masked.slice(0, labelStart);
    if (/^\s*$/.test(before)) continue;

    // Already separated by pipe, bullet, tab, or >=2 spaces
    if (/(?:[|｜•·\t]\s*| {2,})$/.test(before)) {
      continue;
    }

    insertPositions.add(labelStart);
  }

  let output = '';
  let cursor = 0;
  for (const pos of Array.from(insertPositions).sort((a, b) => a - b)) {
    const trimSingleSpace = pos > cursor && masked[pos - 1] === ' ';
    output += masked.slice(cursor, trimSingleSpace ? pos - 1 : pos);
    output += ' | ';
    cursor = pos;
  }
  output += masked.slice(cursor);

  return output.replace(restoreRe, (_, idxStr: string) => masks[Number(idxStr)] ?? '');
}

const CID_ARTIFACT_RE = /\(cid:\d+\)/gi;

/**
 * Evaluates whether extracted PDF text suffers from missing CMap / PUA / encrypted font garbling.
 * Triggers circuit-break when non-space chars < 30, garbledRatio > 15%, >= 3 (cid:N) artifacts,
 * or >= 40 non-space chars with < 35% valid CJK/ASCII alphanumeric density.
 */
export function detectCmapGarbleRisk(text: string): CmapGarbleRiskResult {
  const nonSpace = text.replace(/\s+/g, '');
  const totalNonSpace = nonSpace.length;

  if (totalNonSpace === 0) {
    return {
      isGarbled: true,
      garbledRatio: 1,
      cidArtifactCount: 0,
      validCharRatio: 0,
      reason: '未提取到有效文本内容（可能是纯图片或扫描件 PDF）',
    };
  }

  const cidMatches = nonSpace.match(CID_ARTIFACT_RE) || [];
  const cidArtifactCount = cidMatches.length;
  const withoutCid = nonSpace.replace(CID_ARTIFACT_RE, '');
  // Count each (cid:N) placeholder as one broken glyph rather than 7-9 ASCII characters
  const logicalTotal = withoutCid.length + cidArtifactCount;

  let badChars = cidArtifactCount;
  let validChars = 0;

  for (let i = 0; i < withoutCid.length; i++) {
    const code = withoutCid.charCodeAt(i);
    if (
      code === 0xfffd ||
      (code >= 0xe000 && code <= 0xf8ff) ||
      (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) ||
      code === 0x7f ||
      (code >= 0x80 && code <= 0x9f)
    ) {
      badChars += 1;
    } else if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x30 && code <= 0x39) ||
      (code >= 0x41 && code <= 0x5a) ||
      (code >= 0x61 && code <= 0x7a)
    ) {
      validChars += 1;
    }
  }

  const garbledRatio = logicalTotal > 0 ? badChars / logicalTotal : 1;
  const validCharRatio = logicalTotal > 0 ? validChars / logicalTotal : 0;

  if (cidArtifactCount >= 3) {
    return {
      isGarbled: true,
      garbledRatio,
      cidArtifactCount,
      validCharRatio,
      reason: `检测到 ${cidArtifactCount} 处 (cid:N) 字形编码残留，PDF 字体 CMap 映射缺失`,
    };
  }

  if (garbledRatio > 0.15) {
    return {
      isGarbled: true,
      garbledRatio,
      cidArtifactCount,
      validCharRatio,
      reason: `检测到 PDF 字体 CMap 映射异常或私用区乱码占比达 ${(garbledRatio * 100).toFixed(1)}%（超过 15% 阈值）`,
    };
  }

  if (logicalTotal < 30) {
    return {
      isGarbled: true,
      garbledRatio,
      cidArtifactCount,
      validCharRatio,
      reason: `可提取非空字符数仅 ${logicalTotal} 字（不足 30 字），疑似扫描件或截图拼接 PDF`,
    };
  }

  if (logicalTotal >= 40 && validCharRatio < 0.35) {
    return {
      isGarbled: true,
      garbledRatio,
      cidArtifactCount,
      validCharRatio,
      reason: `有效中英数字占比仅 ${(validCharRatio * 100).toFixed(1)}%（低于 35%），疑似加密字库映射错乱`,
    };
  }

  return {
    isGarbled: false,
    garbledRatio,
    cidArtifactCount,
    validCharRatio,
  };
}

/**
 * Full per-line cleanup pipeline for PDF-extracted resume text.
 */
export function cleanExtractedResumeLine(line: string): string {
  if (!line) return '';
  const sanitized = line
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/[ \t]+$/g, '');
  if (!sanitized.trim()) return '';
  return splitInlineResumeLabels(compactCjkSpaces(sanitized)).trim();
}
